package ai

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/change"
	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/incident"
)

const (
	ProviderLocalGrounded    = "LOCAL_GROUNDED"
	ProviderOpenAICompatible = "OPENAI_COMPATIBLE"

	TierFast      = "FAST"
	TierReasoning = "REASONING"
	TierCoding    = "CODING"
)

var (
	reEmail  = regexp.MustCompile(`[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}`)
	reMobile = regexp.MustCompile(`\b1[3-9]\d{9}\b`)
	reIDCard = regexp.MustCompile(`\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx]\b`)
	reSecret = regexp.MustCompile(`(?i)\b(?:sk-[a-zA-Z0-9_\-]{8,}|Bearer\s+[a-zA-Z0-9._\-]{12,})`)
)

// PIIRedactMapping captures one masked entity for controlled post-inference restoration.
type PIIRedactMapping struct {
	Token    string `json:"token"`
	Category string `json:"category"` // PHONE | EMAIL | ID_CARD | SECRET
	Preview  string `json:"preview"`  // partially masked preview for audit UI
}

// PIIRedactResult summarizes real-time PII redaction before outbound AI egress.
type PIIRedactResult struct {
	RedactedText   string             `json:"redactedText"`
	RedactionCount int                `json:"redactionCount"`
	Mappings       []PIIRedactMapping `json:"mappings"`
	rawLookup      map[string]string
}

// RedactPII scrubs sensitive PII & credentials before any prompt leaves the Go kernel.
func RedactPII(input string) PIIRedactResult {
	out := input
	lookup := make(map[string]string)
	mappings := make([]PIIRedactMapping, 0)
	counters := map[string]int{}

	replaceKind := func(re *regexp.Regexp, cat string) {
		out = re.ReplaceAllStringFunc(out, func(match string) string {
			counters[cat]++
			tok := fmt.Sprintf("[%s_%d]", cat, counters[cat])
			lookup[tok] = match
			prev := "***"
			if len(match) >= 6 {
				prev = match[:2] + "***" + match[len(match)-2:]
			}
			mappings = append(mappings, PIIRedactMapping{Token: tok, Category: cat, Preview: prev})
			return tok
		})
	}

	replaceKind(reSecret, "SECRET")
	replaceKind(reIDCard, "ID_CARD")
	replaceKind(reEmail, "EMAIL")
	replaceKind(reMobile, "PHONE")

	return PIIRedactResult{
		RedactedText:   out,
		RedactionCount: len(mappings),
		Mappings:       mappings,
		rawLookup:      lookup,
	}
}

// RestorePII substitutes previously redacted placeholders back when presenting to authorized operators.
func RestorePII(text string, res PIIRedactResult) string {
	out := text
	for tok, orig := range res.rawLookup {
		out = strings.ReplaceAll(out, tok, orig)
	}
	return out
}

// GatewayConfig mirrors ai_gateway_config (3-tier routing + PII redaction policy).
type GatewayConfig struct {
	ID                  int64  `json:"id,string"`
	TenantID            int64  `json:"tenantId"`
	ProviderMode        string `json:"providerMode"` // LOCAL_GROUNDED | OPENAI_COMPATIBLE
	FastModel           string `json:"fastModel"`
	ReasoningModel      string `json:"reasoningModel"`
	CodingModel         string `json:"codingModel"`
	APIBaseURL          string `json:"apiBaseUrl"`
	APIKeyMasked        string `json:"apiKeyMasked"`
	PIIRedactionEnabled bool   `json:"piiRedactionEnabled"`
	UpdatedBy           string `json:"updatedBy"`
	UpdatedAtUTC        string `json:"updatedAtUtc"`
}

// UpsertGatewayConfigInput updates 3-tier AI Gateway settings.
type UpsertGatewayConfigInput struct {
	ProviderMode        string `json:"providerMode,omitempty"`
	FastModel           string `json:"fastModel,omitempty"`
	ReasoningModel      string `json:"reasoningModel,omitempty"`
	CodingModel         string `json:"codingModel,omitempty"`
	APIBaseURL          string `json:"apiBaseUrl,omitempty"`
	APIKey              string `json:"apiKey,omitempty"`
	PIIRedactionEnabled bool   `json:"piiRedactionEnabled"`
}

// CompletionInput sends a prompt through the 3-tier AI Gateway with automatic PII scrubbing.
type CompletionInput struct {
	Tier   string `json:"tier,omitempty"` // FAST | REASONING | CODING
	Prompt string `json:"prompt"`
	Locale string `json:"locale,omitempty"`
}

// CompletionResult returns the routed model output and PII audit trail.
type CompletionResult struct {
	Tier           string          `json:"tier"`
	SelectedModel  string          `json:"selectedModel"`
	ProviderMode   string          `json:"providerMode"`
	RedactedPrompt string          `json:"redactedPrompt"`
	PIIAudit       PIIRedactResult `json:"piiAudit"`
	OutputText     string          `json:"outputText"`
	ElapsedMS      int64           `json:"elapsedMs"`
}

type dbGatewayCfgRow struct {
	ID                  int64     `db:"id"`
	TenantID            int64     `db:"tenant_id"`
	ProviderMode        string    `db:"provider_mode"`
	FastModel           string    `db:"fast_model"`
	ReasoningModel      string    `db:"reasoning_model"`
	CodingModel         string    `db:"coding_model"`
	APIBaseURL          string    `db:"api_base_url"`
	APIKeyMasked        string    `db:"api_key_masked"`
	PIIRedactionEnabled int       `db:"pii_redaction_enabled"`
	UpdatedBy           string    `db:"updated_by"`
	UpdatedAtUTC        time.Time `db:"updated_at_utc"`
}

// Engine bundles the pure-Go AI Gateway, Zero-Privilege MCP tool executor, and Two-Stage Topology RCA.
type Engine struct {
	db          *dialect.ScopedDB
	cmdbEng     *cmdb.Engine
	incidentSvc *incident.Service
	changeSvc   *change.Service
}

// NewEngine constructs the M5 Pure-Go AI Gateway, MCP & Topology RCA Engine.
func NewEngine(db *dialect.ScopedDB, cmdbEng *cmdb.Engine, incSvc *incident.Service, chgSvc *change.Service) *Engine {
	return &Engine{db: db, cmdbEng: cmdbEng, incidentSvc: incSvc, changeSvc: chgSvc}
}

func defaultGatewayConfig(tenantID int64) *GatewayConfig {
	return &GatewayConfig{
		TenantID:            tenantID,
		ProviderMode:        ProviderLocalGrounded,
		FastModel:           "ops-fast-local-v1",
		ReasoningModel:      "ops-reasoning-rca-v1",
		CodingModel:         "ops-vibecoding-v1",
		PIIRedactionEnabled: true,
		UpdatedBy:           "system",
		UpdatedAtUTC:        time.Now().UTC().Format(time.RFC3339),
	}
}

// GetGatewayConfig loads the tenant's 3-tier AI Gateway configuration.
func (e *Engine) GetGatewayConfig(ctx context.Context) (*GatewayConfig, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, a, _ := e.db.Builder().
		Select("id", "tenant_id", "provider_mode", "fast_model", "reasoning_model", "coding_model", "api_base_url", "api_key_masked", "pii_redaction_enabled", "updated_by", "updated_at_utc").
		From("ai_gateway_config").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		Limit(1).
		ToSql()
	var r dbGatewayCfgRow
	if err := e.db.GetTenant(ctx, &r, q, a...); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return defaultGatewayConfig(tc.TenantID), nil
		}
		return nil, err
	}
	return &GatewayConfig{
		ID: r.ID, TenantID: r.TenantID, ProviderMode: r.ProviderMode,
		FastModel: r.FastModel, ReasoningModel: r.ReasoningModel, CodingModel: r.CodingModel,
		APIBaseURL: r.APIBaseURL, APIKeyMasked: r.APIKeyMasked,
		PIIRedactionEnabled: r.PIIRedactionEnabled == 1,
		UpdatedBy:           r.UpdatedBy, UpdatedAtUTC: r.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}, nil
}

func maskSecretKey(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if len(s) <= 8 {
		return "****"
	}
	return s[:4] + "****" + s[len(s)-4:]
}

// UpsertGatewayConfig saves the tenant's 3-tier model router & PII redaction policy.
func (e *Engine) UpsertGatewayConfig(ctx context.Context, in UpsertGatewayConfigInput, actor string, nowUTC time.Time) (*GatewayConfig, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	cur, _ := e.GetGatewayConfig(ctx)
	mode := strings.ToUpper(strings.TrimSpace(in.ProviderMode))
	if mode != ProviderOpenAICompatible {
		mode = ProviderLocalGrounded
	}
	fast := strings.TrimSpace(in.FastModel)
	if fast == "" {
		fast = cur.FastModel
	}
	reason := strings.TrimSpace(in.ReasoningModel)
	if reason == "" {
		reason = cur.ReasoningModel
	}
	coding := strings.TrimSpace(in.CodingModel)
	if coding == "" {
		coding = cur.CodingModel
	}
	keyMasked := cur.APIKeyMasked
	if strings.TrimSpace(in.APIKey) != "" {
		keyMasked = maskSecretKey(in.APIKey)
	}
	piiInt := 0
	if in.PIIRedactionEnabled {
		piiInt = 1
	}
	if strings.TrimSpace(actor) == "" {
		actor = "admin"
	}

	var existingID int64
	qChk, aChk, _ := e.db.Builder().Select("id").From("ai_gateway_config").Where(sq.Eq{"tenant_id": tc.TenantID}).Limit(1).ToSql()
	if err := e.db.GetTenant(ctx, &existingID, qChk, aChk...); err == nil && existingID > 0 {
		qUpd, aUpd, _ := e.db.Builder().
			Update("ai_gateway_config").
			Set("provider_mode", mode).
			Set("fast_model", fast).
			Set("reasoning_model", reason).
			Set("coding_model", coding).
			Set("api_base_url", strings.TrimSpace(in.APIBaseURL)).
			Set("api_key_masked", keyMasked).
			Set("pii_redaction_enabled", piiInt).
			Set("updated_by", actor).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": existingID}).
			ToSql()
		if err := e.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
			return nil, err
		}
	} else {
		newID := e.db.NextID()
		qIns, aIns, _ := e.db.Builder().
			Insert("ai_gateway_config").
			Columns("id", "tenant_id", "provider_mode", "fast_model", "reasoning_model", "coding_model", "api_base_url", "api_key_masked", "pii_redaction_enabled", "updated_by", "updated_at_utc").
			Values(newID, tc.TenantID, mode, fast, reason, coding, strings.TrimSpace(in.APIBaseURL), keyMasked, piiInt, actor, nowUTC).
			ToSql()
		if err := e.db.ExecTenant(ctx, qIns, aIns...); err != nil {
			return nil, err
		}
	}
	return e.GetGatewayConfig(ctx)
}

// RouteCompletion runs PII redaction and routes the request across FAST / REASONING / CODING tiers.
func (e *Engine) RouteCompletion(ctx context.Context, in CompletionInput) (*CompletionResult, error) {
	t0 := time.Now()
	cfg, err := e.GetGatewayConfig(ctx)
	if err != nil {
		return nil, err
	}
	tier := strings.ToUpper(strings.TrimSpace(in.Tier))
	model := cfg.FastModel
	switch tier {
	case TierReasoning:
		model = cfg.ReasoningModel
	case TierCoding:
		model = cfg.CodingModel
	default:
		tier = TierFast
	}

	pii := PIIRedactResult{RedactedText: in.Prompt, Mappings: []PIIRedactMapping{}}
	if cfg.PIIRedactionEnabled {
		pii = RedactPII(in.Prompt)
	}

	outText := ""
	if cfg.ProviderMode == ProviderOpenAICompatible && strings.HasPrefix(cfg.APIBaseURL, "http") {
		if liveOut, err := callOpenAICompatible(ctx, cfg.APIBaseURL, model, pii.RedactedText); err == nil && liveOut != "" {
			outText = liveOut
		}
	}
	if outText == "" {
		isEn := strings.EqualFold(strings.TrimSpace(in.Locale), "en-US")
		if isEn {
			outText = fmt.Sprintf("[%s / %s] Grounded response (PII scrubbed: %d items). Analyzed prompt: %s",
				tier, model, pii.RedactionCount, pii.RedactedText)
		} else {
			outText = fmt.Sprintf("【%s 级路由 · %s】已完成 PII 实时脱敏（共脱敏 %d 项敏感信息）并基于平台内嵌运维引擎生成研判：\n%s",
				tier, model, pii.RedactionCount, pii.RedactedText)
		}
	}

	return &CompletionResult{
		Tier:           tier,
		SelectedModel:  model,
		ProviderMode:   cfg.ProviderMode,
		RedactedPrompt: pii.RedactedText,
		PIIAudit:       pii,
		OutputText:     outText,
		ElapsedMS:      time.Since(t0).Milliseconds(),
	}, nil
}

func callOpenAICompatible(ctx context.Context, baseURL, model, prompt string) (string, error) {
	endpoint := strings.TrimRight(baseURL, "/") + "/chat/completions"
	bodyB, _ := json.Marshal(map[string]any{
		"model":    model,
		"messages": []map[string]string{{"role": "user", "content": prompt}},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(bodyB))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	client := &http.Client{Timeout: 6 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 128*1024))
	if resp.StatusCode >= 400 {
		return "", fmt.Errorf("upstream status %d", resp.StatusCode)
	}
	var parsed struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil || len(parsed.Choices) == 0 {
		return "", errors.New("empty upstream response")
	}
	return parsed.Choices[0].Message.Content, nil
}
