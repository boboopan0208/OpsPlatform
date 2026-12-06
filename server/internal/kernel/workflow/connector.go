package workflow

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// ConnectorTestInput allows testing a third-party HTTP/REST/Webhook call + 200ms Goja transform.
type ConnectorTestInput struct {
	ConnectorType  string            `json:"connectorType,omitempty"`
	HTTPMethod     string            `json:"httpMethod,omitempty"`
	WebhookURL     string            `json:"webhookUrl"`
	HTTPHeaders    map[string]string `json:"httpHeaders,omitempty"`
	AuthType       string            `json:"authType,omitempty"` // NONE | BEARER | API_KEY | BASIC
	AuthToken      string            `json:"authToken,omitempty"`
	BodyTemplate   string            `json:"bodyTemplate,omitempty"`
	LiveHTTP       bool              `json:"liveHttp"`
	TimeoutSeconds int               `json:"timeoutSeconds,omitempty"`
	RetryCount     int               `json:"retryCount,omitempty"`
	GojaScript     string            `json:"gojaScript,omitempty"`
	TimeoutMs      int               `json:"timeoutMs,omitempty"`
	Context        map[string]any    `json:"context,omitempty"`
}

// ConnectorExecResult captures outbound third-party HTTP execution & Goja payload transform details.
type ConnectorExecResult struct {
	LiveExecuted       bool   `json:"liveExecuted"`
	HTTPMethod         string `json:"httpMethod"`
	ResolvedURL        string `json:"resolvedUrl"`
	StatusCode         int    `json:"statusCode"`
	Attempts           int    `json:"attempts"`
	ElapsedMS          int64  `json:"elapsedMs"`
	RawResponse        any    `json:"rawResponse,omitempty"`
	TransformedPayload any    `json:"transformedPayload,omitempty"`
	SandboxMS          int64  `json:"sandboxMs"`
	TimedOut           bool   `json:"timedOut"`
	ErrorMsg           string `json:"errorMsg,omitempty"`
}

// InterpolateTemplate replaces {{key}} placeholders using values from wfCtx.
func InterpolateTemplate(tpl string, wfCtx map[string]any) string {
	if tpl == "" || len(wfCtx) == 0 {
		return tpl
	}
	out := tpl
	for k, v := range wfCtx {
		placeholder := "{{" + k + "}}"
		if strings.Contains(out, placeholder) {
			out = strings.ReplaceAll(out, placeholder, fmt.Sprintf("%v", v))
		}
	}
	return out
}

// ExecuteConnector invokes a real outbound HTTP/REST/Webhook endpoint (when LiveHTTP is true)
// or runs a deterministic dry-run, then transforms the payload through the 200ms Goja sandbox.
func ExecuteConnector(ctx context.Context, in ConnectorTestInput) *ConnectorExecResult {
	method := strings.ToUpper(strings.TrimSpace(in.HTTPMethod))
	if method == "" {
		method = http.MethodPost
	}
	wfCtx := in.Context
	if wfCtx == nil {
		wfCtx = map[string]any{}
	}
	resolvedURL := strings.TrimSpace(InterpolateTemplate(in.WebhookURL, wfCtx))
	res := &ConnectorExecResult{
		LiveExecuted: in.LiveHTTP,
		HTTPMethod:   method,
		ResolvedURL:  resolvedURL,
		Attempts:     1,
	}

	// Build request body
	var bodyBytes []byte
	if strings.TrimSpace(in.BodyTemplate) != "" {
		bodyBytes = []byte(InterpolateTemplate(in.BodyTemplate, wfCtx))
	} else {
		bodyBytes, _ = json.Marshal(wfCtx)
	}

	start := time.Now()
	var rawResp any

	if in.LiveHTTP && (strings.HasPrefix(resolvedURL, "http://") || strings.HasPrefix(resolvedURL, "https://")) {
		timeoutSec := in.TimeoutSeconds
		if timeoutSec <= 0 || timeoutSec > 15 {
			timeoutSec = 5
		}
		maxRetries := in.RetryCount
		if maxRetries < 0 {
			maxRetries = 0
		}
		if maxRetries > 3 {
			maxRetries = 3
		}
		client := &http.Client{Timeout: time.Duration(timeoutSec) * time.Second}
		var lastErr error
		for attempt := 1; attempt <= maxRetries+1; attempt++ {
			res.Attempts = attempt
			var bodyReader io.Reader
			if method != http.MethodGet && method != http.MethodHead {
				bodyReader = bytes.NewReader(bodyBytes)
			}
			req, reqErr := http.NewRequestWithContext(ctx, method, resolvedURL, bodyReader)
			if reqErr != nil {
				lastErr = reqErr
				break
			}
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("User-Agent", "OpsPlatform-Workflow-Connector/0.5")
			for hk, hv := range in.HTTPHeaders {
				if strings.TrimSpace(hk) != "" {
					req.Header.Set(strings.TrimSpace(hk), InterpolateTemplate(hv, wfCtx))
				}
			}
			switch strings.ToUpper(strings.TrimSpace(in.AuthType)) {
			case "BEARER":
				if strings.TrimSpace(in.AuthToken) != "" {
					req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(in.AuthToken))
				}
			case "API_KEY":
				if strings.TrimSpace(in.AuthToken) != "" {
					req.Header.Set("X-API-Key", strings.TrimSpace(in.AuthToken))
				}
			case "BASIC":
				if strings.TrimSpace(in.AuthToken) != "" {
					req.Header.Set("Authorization", "Basic "+strings.TrimSpace(in.AuthToken))
				}
			}

			resp, doErr := client.Do(req)
			if doErr != nil {
				lastErr = doErr
				continue
			}
			res.StatusCode = resp.StatusCode
			respBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
			_ = resp.Body.Close()

			var parsed any
			if json.Unmarshal(respBytes, &parsed) == nil {
				rawResp = parsed
			} else {
				rawResp = string(respBytes)
			}
			if resp.StatusCode >= 200 && resp.StatusCode < 300 {
				lastErr = nil
				break
			}
			lastErr = fmt.Errorf("third-party HTTP %d", resp.StatusCode)
		}
		if lastErr != nil {
			res.ErrorMsg = lastErr.Error()
		}
	} else {
		// Deterministic Dry-Run / Offline Mock execution
		res.StatusCode = 200
		rawResp = map[string]any{
			"mode":          "dry-run-simulated",
			"connectorType": in.ConnectorType,
			"method":        method,
			"url":           resolvedURL,
			"receivedInput": wfCtx,
		}
	}

	res.ElapsedMS = time.Since(start).Milliseconds()
	res.RawResponse = rawResp

	// Pass context + raw third-party response through 200ms Goja transform sandbox
	sbInput := map[string]any{}
	for k, v := range wfCtx {
		sbInput[k] = v
	}
	sbInput["response"] = rawResp
	sbInput["statusCode"] = res.StatusCode

	sbRes, sbErr := RunGojaTransform(in.GojaScript, sbInput, in.TimeoutMs)
	if sbRes != nil {
		res.SandboxMS = sbRes.ElapsedMS
		res.TransformedPayload = sbRes.Output
		res.TimedOut = sbRes.TimedOut
	}
	if sbErr != nil && res.ErrorMsg == "" {
		res.ErrorMsg = sbErr.Error()
	}
	return res
}
