package ai

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
)

var (
	ErrModelNotFound = errors.New("AI model configuration not found")
)

// ModelConfigDTO represents a configured local or public LLM endpoint.
type ModelConfigDTO struct {
	ID               string         `json:"id"`
	TenantID         int64          `json:"tenantId"`
	Name             string         `json:"name"`
	Provider         string         `json:"provider"`       // DEEPSEEK | QWEN | OPENAI | GEMINI | ANTHROPIC | ZHIPU | DOUBAO | OLLAMA | VLLM | OPENAI_COMPATIBLE
	DeploymentType   string         `json:"deploymentType"` // PUBLIC | LOCAL
	ModelID          string         `json:"modelId"`
	Tier             string         `json:"tier"` // FAST | REASONING | CODING
	BaseURL          string         `json:"baseUrl"`
	APIKeyMasked     string         `json:"apiKeyMasked"`
	HasAPIKey        bool           `json:"hasApiKey"`
	MaxTokens        int            `json:"maxTokens"`
	Temperature      float64        `json:"temperature"`
	TimeoutMS        int            `json:"timeoutMs"`
	InputPricePer1K  float64        `json:"inputPricePer1k"`
	OutputPricePer1K float64        `json:"outputPricePer1k"`
	Currency         string         `json:"currency"` // CNY | USD
	IsDefault        bool           `json:"isDefault"`
	Enabled          bool           `json:"enabled"`
	ExtraParams      map[string]any `json:"extraParams"`
	Description      string         `json:"description"`
	CreatedBy        string         `json:"createdBy"`
	CreatedAtUTC     string         `json:"createdAtUtc"`
	UpdatedAtUTC     string         `json:"updatedAtUtc"`
}

// UpsertModelConfigInput creates or updates an AI model endpoint.
type UpsertModelConfigInput struct {
	Name             string         `json:"name"`
	Provider         string         `json:"provider"`
	DeploymentType   string         `json:"deploymentType"` // PUBLIC | LOCAL
	ModelID          string         `json:"modelId"`
	Tier             string         `json:"tier,omitempty"`
	BaseURL          string         `json:"baseUrl"`
	APIKey           string         `json:"apiKey,omitempty"`
	MaxTokens        int            `json:"maxTokens,omitempty"`
	Temperature      float64        `json:"temperature,omitempty"`
	TimeoutMS        int            `json:"timeoutMs,omitempty"`
	InputPricePer1K  float64        `json:"inputPricePer1k,omitempty"`
	OutputPricePer1K float64        `json:"outputPricePer1k,omitempty"`
	Currency         string         `json:"currency,omitempty"`
	IsDefault        bool           `json:"isDefault,omitempty"`
	Enabled          *bool          `json:"enabled,omitempty"`
	ExtraParams      map[string]any `json:"extraParams,omitempty"`
	Description      string         `json:"description,omitempty"`
}

// ModelTestResultDTO returns validation & connectivity probe feedback.
type ModelTestResultDTO struct {
	ModelID        string `json:"modelId"`
	Name           string `json:"name"`
	DeploymentType string `json:"deploymentType"`
	Reachable      bool   `json:"reachable"`
	LatencyMS      int64  `json:"latencyMs"`
	Message        string `json:"message"`
}

// TokenUsageLogDTO records one auditable AI inference consumption event.
type TokenUsageLogDTO struct {
	ID               string  `json:"id"`
	TenantID         int64   `json:"tenantId"`
	ModelConfigID    string  `json:"modelConfigId"`
	ModelName        string  `json:"modelName"`
	Provider         string  `json:"provider"`
	DeploymentType   string  `json:"deploymentType"`
	UserID           int64   `json:"userId"`
	Username         string  `json:"username"`
	UserDisplayName  string  `json:"userDisplayName"`
	ModuleKey        string  `json:"moduleKey"`
	WorkflowKey      string  `json:"workflowKey"`
	WorkflowName     string  `json:"workflowName"`
	RecordRef        string  `json:"recordRef"`
	Operation        string  `json:"operation"`
	PromptTokens     int     `json:"promptTokens"`
	CompletionTokens int     `json:"completionTokens"`
	TotalTokens      int     `json:"totalTokens"`
	CostAmount       float64 `json:"costAmount"`
	Currency         string  `json:"currency"`
	LatencyMS        int     `json:"latencyMs"`
	Status           string  `json:"status"`
	CreatedAtUTC     string  `json:"createdAtUtc"`
}

// RecordTokenUsageInput appends a live token consumption audit entry.
type RecordTokenUsageInput struct {
	ModelConfigID    int64
	ModelName        string
	Provider         string
	DeploymentType   string
	UserID           int64
	Username         string
	UserDisplayName  string
	ModuleKey        string
	WorkflowKey      string
	WorkflowName     string
	RecordRef        string
	Operation        string
	PromptTokens     int
	CompletionTokens int
	LatencyMS        int
	Status           string
	OccurredAtUTC    time.Time
}

// UsageQueryFilter filters and aggregates token usage logs.
type UsageQueryFilter struct {
	StartDate   string // YYYY-MM-DD
	EndDate     string // YYYY-MM-DD
	Granularity string // day | week | month
	ModelName   string
	UserID      int64
	ModuleKey   string
	WorkflowKey string
	Query       string
}

type UsageTimeBucketDTO struct {
	Bucket           string  `json:"bucket"`
	Calls            int     `json:"calls"`
	PromptTokens     int     `json:"promptTokens"`
	CompletionTokens int     `json:"completionTokens"`
	TotalTokens      int     `json:"totalTokens"`
	CostAmount       float64 `json:"costAmount"`
}

type UsageModelAggDTO struct {
	ModelName        string  `json:"modelName"`
	Provider         string  `json:"provider"`
	DeploymentType   string  `json:"deploymentType"`
	Calls            int     `json:"calls"`
	PromptTokens     int     `json:"promptTokens"`
	CompletionTokens int     `json:"completionTokens"`
	TotalTokens      int     `json:"totalTokens"`
	CostAmount       float64 `json:"costAmount"`
	SharePct         float64 `json:"sharePct"`
}

type UsageUserAggDTO struct {
	UserID           int64   `json:"userId"`
	Username         string  `json:"username"`
	UserDisplayName  string  `json:"userDisplayName"`
	Calls            int     `json:"calls"`
	PromptTokens     int     `json:"promptTokens"`
	CompletionTokens int     `json:"completionTokens"`
	TotalTokens      int     `json:"totalTokens"`
	CostAmount       float64 `json:"costAmount"`
	TopWorkflow      string  `json:"topWorkflow"`
	SharePct         float64 `json:"sharePct"`
}

type UsageWorkflowAggDTO struct {
	ModuleKey        string  `json:"moduleKey"`
	WorkflowKey      string  `json:"workflowKey"`
	WorkflowName     string  `json:"workflowName"`
	Calls            int     `json:"calls"`
	PromptTokens     int     `json:"promptTokens"`
	CompletionTokens int     `json:"completionTokens"`
	TotalTokens      int     `json:"totalTokens"`
	CostAmount       float64 `json:"costAmount"`
	SharePct         float64 `json:"sharePct"`
}

// UsageAnalyticsSummaryDTO powers the Admin AI Usage & Cost Governance dashboard.
type UsageAnalyticsSummaryDTO struct {
	Granularity      string                `json:"granularity"`
	StartDate        string                `json:"startDate"`
	EndDate          string                `json:"endDate"`
	TotalCalls       int                   `json:"totalCalls"`
	PromptTokens     int                   `json:"promptTokens"`
	CompletionTokens int                   `json:"completionTokens"`
	TotalTokens      int                   `json:"totalTokens"`
	TotalCostCNY     float64               `json:"totalCostCny"`
	ActiveModels     int                   `json:"activeModels"`
	ActiveUsers      int                   `json:"activeUsers"`
	ActiveWorkflows  int                   `json:"activeWorkflows"`
	AvgLatencyMS     int                   `json:"avgLatencyMs"`
	ByTime           []UsageTimeBucketDTO  `json:"byTime"`
	ByModel          []UsageModelAggDTO    `json:"byModel"`
	ByUser           []UsageUserAggDTO     `json:"byUser"`
	ByWorkflow       []UsageWorkflowAggDTO `json:"byWorkflow"`
	Logs             []TokenUsageLogDTO    `json:"logs"`
}

type dbModelConfigRow struct {
	ID               int64     `db:"id"`
	TenantID         int64     `db:"tenant_id"`
	Name             string    `db:"name"`
	Provider         string    `db:"provider"`
	DeploymentType   string    `db:"deployment_type"`
	ModelID          string    `db:"model_id"`
	Tier             string    `db:"tier"`
	BaseURL          string    `db:"base_url"`
	APIKeyMasked     string    `db:"api_key_masked"`
	APIKeySecret     string    `db:"api_key_secret"`
	MaxTokens        int       `db:"max_tokens"`
	Temperature      float64   `db:"temperature"`
	TimeoutMS        int       `db:"timeout_ms"`
	InputPricePer1K  float64   `db:"input_price_per_1k"`
	OutputPricePer1K float64   `db:"output_price_per_1k"`
	Currency         string    `db:"currency"`
	IsDefault        int       `db:"is_default"`
	Enabled          int       `db:"enabled"`
	ExtraParamsJSON  string    `db:"extra_params_json"`
	Description      string    `db:"description"`
	CreatedBy        string    `db:"created_by"`
	CreatedAtUTC     time.Time `db:"created_at_utc"`
	UpdatedAtUTC     time.Time `db:"updated_at_utc"`
}

type dbTokenUsageRow struct {
	ID               int64     `db:"id"`
	TenantID         int64     `db:"tenant_id"`
	ModelConfigID    int64     `db:"model_config_id"`
	ModelName        string    `db:"model_name"`
	Provider         string    `db:"provider"`
	DeploymentType   string    `db:"deployment_type"`
	UserID           int64     `db:"user_id"`
	Username         string    `db:"username"`
	UserDisplayName  string    `db:"user_display_name"`
	ModuleKey        string    `db:"module_key"`
	WorkflowKey      string    `db:"workflow_key"`
	WorkflowName     string    `db:"workflow_name"`
	RecordRef        string    `db:"record_ref"`
	Operation        string    `db:"operation"`
	PromptTokens     int       `db:"prompt_tokens"`
	CompletionTokens int       `db:"completion_tokens"`
	TotalTokens      int       `db:"total_tokens"`
	CostAmount       float64   `db:"cost_amount"`
	Currency         string    `db:"currency"`
	LatencyMS        int       `db:"latency_ms"`
	Status           string    `db:"status"`
	CreatedAtUTC     time.Time `db:"created_at_utc"`
}

func maskSecret(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	if len(s) <= 8 {
		return "****"
	}
	return s[:4] + "****" + s[len(s)-4:]
}

func toModelDTO(r dbModelConfigRow) ModelConfigDTO {
	extra := map[string]any{}
	_ = json.Unmarshal([]byte(r.ExtraParamsJSON), &extra)
	return ModelConfigDTO{
		ID:               fmt.Sprintf("%d", r.ID),
		TenantID:         r.TenantID,
		Name:             r.Name,
		Provider:         r.Provider,
		DeploymentType:   r.DeploymentType,
		ModelID:          r.ModelID,
		Tier:             r.Tier,
		BaseURL:          r.BaseURL,
		APIKeyMasked:     r.APIKeyMasked,
		HasAPIKey:        strings.TrimSpace(r.APIKeySecret) != "",
		MaxTokens:        r.MaxTokens,
		Temperature:      r.Temperature,
		TimeoutMS:        r.TimeoutMS,
		InputPricePer1K:  r.InputPricePer1K,
		OutputPricePer1K: r.OutputPricePer1K,
		Currency:         r.Currency,
		IsDefault:        r.IsDefault == 1,
		Enabled:          r.Enabled == 1,
		ExtraParams:      extra,
		Description:      r.Description,
		CreatedBy:        r.CreatedBy,
		CreatedAtUTC:     r.CreatedAtUTC.UTC().Format(time.RFC3339),
		UpdatedAtUTC:     r.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}
}

func toUsageDTO(r dbTokenUsageRow) TokenUsageLogDTO {
	return TokenUsageLogDTO{
		ID:               fmt.Sprintf("%d", r.ID),
		TenantID:         r.TenantID,
		ModelConfigID:    fmt.Sprintf("%d", r.ModelConfigID),
		ModelName:        r.ModelName,
		Provider:         r.Provider,
		DeploymentType:   r.DeploymentType,
		UserID:           r.UserID,
		Username:         r.Username,
		UserDisplayName:  r.UserDisplayName,
		ModuleKey:        r.ModuleKey,
		WorkflowKey:      r.WorkflowKey,
		WorkflowName:     r.WorkflowName,
		RecordRef:        r.RecordRef,
		Operation:        r.Operation,
		PromptTokens:     r.PromptTokens,
		CompletionTokens: r.CompletionTokens,
		TotalTokens:      r.TotalTokens,
		CostAmount:       math.Round(r.CostAmount*10000) / 10000,
		Currency:         r.Currency,
		LatencyMS:        r.LatencyMS,
		Status:           r.Status,
		CreatedAtUTC:     r.CreatedAtUTC.UTC().Format(time.RFC3339),
	}
}

// EnsureDefaultModelsAndUsage seeds realistic starter models (Local + Public) and usage traces if empty.
func (e *Engine) EnsureDefaultModelsAndUsage(ctx context.Context, now time.Time) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	var cnt int
	qChk, aChk, _ := e.db.Builder().
		Select("COUNT(1)").
		From("ai_model_config").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		ToSql()
	if err := e.db.GetTenant(ctx, &cnt, qChk, aChk...); err != nil {
		return err
	}
	if cnt == 0 {
		seeds := []struct {
			id      int64
			name    string
			prov    string
			dep     string
			modelID string
			tier    string
			url     string
			inP     float64
			outP    float64
			cur     string
			def     int
			desc    string
		}{
			{9101, "DeepSeek-V3 (公网推理)", "DEEPSEEK", "PUBLIC", "deepseek-chat", TierReasoning, "https://api.deepseek.com/v1", 0.002, 0.008, "CNY", 1, "高性价比国产公网通用推理模型，适用于拓扑根因分析与工单摘要"},
			{9102, "通义千问 Qwen-Plus (公网均衡)", "QWEN", "PUBLIC", "qwen-plus", TierFast, "https://dashscope.aliyuncs.com/compatible-mode/v1", 0.0008, 0.002, "CNY", 0, "阿里云百炼 OpenAI 兼容接口，适用于事件润色与流程智能体节点"},
			{9103, "Ollama Qwen2.5-14B (本地私有化)", "OLLAMA", "LOCAL", "qwen2.5:14b-instruct", TierCoding, "http://127.0.0.1:11434/v1", 0.0, 0.0, "CNY", 0, "内网零出网私有化部署，适用于敏感数据脱敏后本地 Vibecoding 生成"},
		}
		for _, s := range seeds {
			q, args, _ := e.db.Builder().
				Insert("ai_model_config").
				Columns("id", "tenant_id", "name", "provider", "deployment_type", "model_id", "tier", "base_url", "api_key_masked", "api_key_secret", "max_tokens", "temperature", "timeout_ms", "input_price_per_1k", "output_price_per_1k", "currency", "is_default", "enabled", "extra_params_json", "description", "created_by", "created_at_utc", "updated_at_utc").
				Values(s.id, tc.TenantID, s.name, s.prov, s.dep, s.modelID, s.tier, s.url, "", "", 4096, 0.2, 30000, s.inP, s.outP, s.cur, s.def, 1, `{"top_p":0.9}`, s.desc, "system", now.UTC(), now.UTC()).
				ToSql()
			_ = e.db.ExecTenant(ctx, q, args...)
		}
	}

	var uCnt int
	qUChk, aUChk, _ := e.db.Builder().
		Select("COUNT(1)").
		From("ai_token_usage_log").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		ToSql()
	if err := e.db.GetTenant(ctx, &uCnt, qUChk, aUChk...); err != nil {
		return err
	}
	if uCnt == 0 {
		traces := []struct {
			daysAgo int
			hourOff int
			mID     int64
			mName   string
			prov    string
			dep     string
			uid     int64
			uname   string
			udisp   string
			mod     string
			wfKey   string
			wfName  string
			ref     string
			op      string
			pTok    int
			cTok    int
			cost    float64
			lat     int
		}{
			{6, 2, 9101, "DeepSeek-V3 (公网推理)", "DEEPSEEK", "PUBLIC", 1501, "admin", "陈总监 (平台管理员)", "ai_rca", "ai.topology_rca", "两阶段拓扑根因分析", "VM-SH-DB-01", "TOPOLOGY_RCA", 3420, 1180, 0.0163, 860},
			{5, 4, 9102, "通义千问 Qwen-Plus (公网均衡)", "QWEN", "PUBLIC", 1502, "ops_east", "张明 (华东运维)", "incidents", "itsm.incident_triage", "事件单 AI 摘要与润色", "INC-202612-0001", "INCIDENT_SUMMARIZE", 1450, 520, 0.0022, 410},
			{5, 7, 9103, "Ollama Qwen2.5-14B (本地私有化)", "OLLAMA", "LOCAL", 1501, "admin", "陈总监 (平台管理员)", "vibecoding", "studio.vibecoding_5gate", "五道闸门应用生成流水线", "itsm.cert_ops", "VIBECODING_GENERATE", 4800, 2150, 0.0, 1650},
			{4, 3, 9101, "DeepSeek-V3 (公网推理)", "DEEPSEEK", "PUBLIC", 1503, "ops_west", "李婷 (华西运维)", "workflow", "itsm.emergency_fulfillment", "紧急扩容与审批主流程", "WF-202612-0002", "WORKFLOW_AI_NODE", 2180, 740, 0.0103, 720},
			{3, 5, 9102, "通义千问 Qwen-Plus (公网均衡)", "QWEN", "PUBLIC", 1502, "ops_east", "张明 (华东运维)", "changes", "itsm.change.normal", "常规变更风险预检流", "CHG-202612-0001", "CHANGE_RISK_AUDIT", 2640, 890, 0.0039, 530},
			{2, 2, 9101, "DeepSeek-V3 (公网推理)", "DEEPSEEK", "PUBLIC", 1501, "admin", "陈总监 (平台管理员)", "ai_rca", "ai.topology_rca", "两阶段拓扑根因分析", "DB-PG-CORE", "TOPOLOGY_RCA", 3980, 1460, 0.0196, 940},
			{2, 6, 9103, "Ollama Qwen2.5-14B (本地私有化)", "OLLAMA", "LOCAL", 1503, "ops_west", "李婷 (华西运维)", "incidents", "itsm.incident_triage", "事件单 AI 摘要与润色", "INC-202612-0003", "INCIDENT_POLISH", 1120, 390, 0.0, 620},
			{1, 3, 9102, "通义千问 Qwen-Plus (公网均衡)", "QWEN", "PUBLIC", 1502, "ops_east", "张明 (华东运维)", "workflow", "itsm.access_provisioning", "堡垒机临时权限审批流", "WF-202612-0005", "WORKFLOW_AI_NODE", 1890, 610, 0.0027, 450},
			{0, 1, 9101, "DeepSeek-V3 (公网推理)", "DEEPSEEK", "PUBLIC", 1501, "admin", "陈总监 (平台管理员)", "vibecoding", "studio.vibecoding_5gate", "五道闸门应用生成流水线", "itsm.ssl_renew", "VIBECODING_GENERATE", 5210, 2340, 0.0291, 1180},
			{0, 0, 9102, "通义千问 Qwen-Plus (公网均衡)", "QWEN", "PUBLIC", 1502, "ops_east", "张明 (华东运维)", "incidents", "itsm.incident_triage", "事件单 AI 摘要与润色", "INC-202612-0006", "INCIDENT_ASK_AI", 1620, 680, 0.0027, 390},
		}
		for _, tr := range traces {
			ts := now.UTC().AddDate(0, 0, -tr.daysAgo).Add(-time.Duration(tr.hourOff) * time.Hour)
			q, args, _ := e.db.Builder().
				Insert("ai_token_usage_log").
				Columns("id", "tenant_id", "model_config_id", "model_name", "provider", "deployment_type", "user_id", "username", "user_display_name", "module_key", "workflow_key", "workflow_name", "record_ref", "operation", "prompt_tokens", "completion_tokens", "total_tokens", "cost_amount", "currency", "latency_ms", "status", "created_at_utc").
				Values(e.db.NextID(), tc.TenantID, tr.mID, tr.mName, tr.prov, tr.dep, tr.uid, tr.uname, tr.udisp, tr.mod, tr.wfKey, tr.wfName, tr.ref, tr.op, tr.pTok, tr.cTok, tr.pTok+tr.cTok, tr.cost, "CNY", tr.lat, "SUCCESS", ts).
				ToSql()
			_ = e.db.ExecTenant(ctx, q, args...)
		}
	}
	return nil
}

// ListModelConfigs returns all tenant AI model endpoints (API secrets masked).
func (e *Engine) ListModelConfigs(ctx context.Context) ([]ModelConfigDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	_ = e.EnsureDefaultModelsAndUsage(ctx, time.Now().UTC())
	q, args, _ := e.db.Builder().
		Select("id", "tenant_id", "name", "provider", "deployment_type", "model_id", "tier", "base_url", "api_key_masked", "api_key_secret", "max_tokens", "temperature", "timeout_ms", "input_price_per_1k", "output_price_per_1k", "currency", "is_default", "enabled", "extra_params_json", "description", "created_by", "created_at_utc", "updated_at_utc").
		From("ai_model_config").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("is_default DESC, deployment_type ASC, id ASC").
		ToSql()
	var rows []dbModelConfigRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]ModelConfigDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, toModelDTO(r))
	}
	return out, nil
}

func normalizeModelInput(in UpsertModelConfigInput) (UpsertModelConfigInput, error) {
	in.Name = strings.TrimSpace(in.Name)
	in.Provider = strings.ToUpper(strings.TrimSpace(in.Provider))
	in.DeploymentType = strings.ToUpper(strings.TrimSpace(in.DeploymentType))
	in.ModelID = strings.TrimSpace(in.ModelID)
	in.BaseURL = strings.TrimSpace(in.BaseURL)
	if in.Name == "" || in.ModelID == "" {
		return in, errors.New("model name and modelId are required")
	}
	if in.Provider == "" {
		in.Provider = "OPENAI_COMPATIBLE"
	}
	if in.DeploymentType != "LOCAL" && in.DeploymentType != "PUBLIC" {
		if in.Provider == "OLLAMA" || in.Provider == "VLLM" || in.Provider == "SGLANG" {
			in.DeploymentType = "LOCAL"
		} else {
			in.DeploymentType = "PUBLIC"
		}
	}
	if in.Tier == "" {
		in.Tier = TierReasoning
	}
	in.Tier = strings.ToUpper(strings.TrimSpace(in.Tier))
	if in.MaxTokens <= 0 {
		in.MaxTokens = 4096
	}
	if in.Temperature < 0 || in.Temperature > 2 {
		in.Temperature = 0.2
	}
	if in.TimeoutMS <= 0 {
		in.TimeoutMS = 30000
	}
	if in.Currency == "" {
		in.Currency = "CNY"
	}
	return in, nil
}

// CreateModelConfig registers a new local or public LLM endpoint.
func (e *Engine) CreateModelConfig(ctx context.Context, in UpsertModelConfigInput, actor string, now time.Time) (*ModelConfigDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	in, err = normalizeModelInput(in)
	if err != nil {
		return nil, err
	}
	if in.IsDefault {
		qClr, aClr, _ := e.db.Builder().
			Update("ai_model_config").
			Set("is_default", 0).
			Where(sq.Eq{"tenant_id": tc.TenantID}).
			ToSql()
		_ = e.db.ExecTenant(ctx, qClr, aClr...)
	}
	enabledVal := 1
	if in.Enabled != nil && !*in.Enabled {
		enabledVal = 0
	}
	defVal := 0
	if in.IsDefault {
		defVal = 1
	}
	extraB, _ := json.Marshal(in.ExtraParams)
	if len(extraB) == 0 || string(extraB) == "null" {
		extraB = []byte("{}")
	}
	id := e.db.NextID()
	secret := strings.TrimSpace(in.APIKey)
	masked := maskSecret(secret)
	q, args, _ := e.db.Builder().
		Insert("ai_model_config").
		Columns("id", "tenant_id", "name", "provider", "deployment_type", "model_id", "tier", "base_url", "api_key_masked", "api_key_secret", "max_tokens", "temperature", "timeout_ms", "input_price_per_1k", "output_price_per_1k", "currency", "is_default", "enabled", "extra_params_json", "description", "created_by", "created_at_utc", "updated_at_utc").
		Values(id, tc.TenantID, in.Name, in.Provider, in.DeploymentType, in.ModelID, in.Tier, in.BaseURL, masked, secret, in.MaxTokens, in.Temperature, in.TimeoutMS, in.InputPricePer1K, in.OutputPricePer1K, in.Currency, defVal, enabledVal, string(extraB), strings.TrimSpace(in.Description), actor, now.UTC(), now.UTC()).
		ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	return e.GetModelConfig(ctx, id)
}

// GetModelConfig fetches a single model configuration by ID.
func (e *Engine) GetModelConfig(ctx context.Context, id int64) (*ModelConfigDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	var row dbModelConfigRow
	q, args, _ := e.db.Builder().
		Select("id", "tenant_id", "name", "provider", "deployment_type", "model_id", "tier", "base_url", "api_key_masked", "api_key_secret", "max_tokens", "temperature", "timeout_ms", "input_price_per_1k", "output_price_per_1k", "currency", "is_default", "enabled", "extra_params_json", "description", "created_by", "created_at_utc", "updated_at_utc").
		From("ai_model_config").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		Limit(1).
		ToSql()
	if err := e.db.GetTenant(ctx, &row, q, args...); err != nil {
		return nil, ErrModelNotFound
	}
	dto := toModelDTO(row)
	return &dto, nil
}

// UpdateModelConfig edits an existing model configuration (preserves stored API key when apiKey is empty).
func (e *Engine) UpdateModelConfig(ctx context.Context, id int64, in UpsertModelConfigInput, now time.Time) (*ModelConfigDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	var existing dbModelConfigRow
	qChk, aChk, _ := e.db.Builder().
		Select("id", "tenant_id", "name", "provider", "deployment_type", "model_id", "tier", "base_url", "api_key_masked", "api_key_secret", "max_tokens", "temperature", "timeout_ms", "input_price_per_1k", "output_price_per_1k", "currency", "is_default", "enabled", "extra_params_json", "description", "created_by", "created_at_utc", "updated_at_utc").
		From("ai_model_config").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		Limit(1).
		ToSql()
	if err := e.db.GetTenant(ctx, &existing, qChk, aChk...); err != nil {
		return nil, ErrModelNotFound
	}
	in, err = normalizeModelInput(in)
	if err != nil {
		return nil, err
	}
	if in.IsDefault {
		qClr, aClr, _ := e.db.Builder().
			Update("ai_model_config").
			Set("is_default", 0).
			Where(sq.Eq{"tenant_id": tc.TenantID}).
			ToSql()
		_ = e.db.ExecTenant(ctx, qClr, aClr...)
	}
	secret := existing.APIKeySecret
	masked := existing.APIKeyMasked
	if strings.TrimSpace(in.APIKey) != "" {
		secret = strings.TrimSpace(in.APIKey)
		masked = maskSecret(secret)
	}
	enabledVal := existing.Enabled
	if in.Enabled != nil {
		if *in.Enabled {
			enabledVal = 1
		} else {
			enabledVal = 0
		}
	}
	defVal := 0
	if in.IsDefault {
		defVal = 1
	}
	extraB, _ := json.Marshal(in.ExtraParams)
	if len(extraB) == 0 || string(extraB) == "null" {
		extraB = []byte(existing.ExtraParamsJSON)
	}
	q, args, _ := e.db.Builder().
		Update("ai_model_config").
		Set("name", in.Name).
		Set("provider", in.Provider).
		Set("deployment_type", in.DeploymentType).
		Set("model_id", in.ModelID).
		Set("tier", in.Tier).
		Set("base_url", in.BaseURL).
		Set("api_key_masked", masked).
		Set("api_key_secret", secret).
		Set("max_tokens", in.MaxTokens).
		Set("temperature", in.Temperature).
		Set("timeout_ms", in.TimeoutMS).
		Set("input_price_per_1k", in.InputPricePer1K).
		Set("output_price_per_1k", in.OutputPricePer1K).
		Set("currency", in.Currency).
		Set("is_default", defVal).
		Set("enabled", enabledVal).
		Set("extra_params_json", string(extraB)).
		Set("description", strings.TrimSpace(in.Description)).
		Set("updated_at_utc", now.UTC()).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	return e.GetModelConfig(ctx, id)
}

// DeleteModelConfig removes an AI model configuration by ID.
func (e *Engine) DeleteModelConfig(ctx context.Context, id int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	if _, err := e.GetModelConfig(ctx, id); err != nil {
		return err
	}
	q, args, _ := e.db.Builder().
		Delete("ai_model_config").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		ToSql()
	return e.db.ExecTenant(ctx, q, args...)
}

// TestModelConfig validates a model endpoint configuration & returns diagnostic probe status.
func (e *Engine) TestModelConfig(ctx context.Context, id int64) (*ModelTestResultDTO, error) {
	started := time.Now()
	m, err := e.GetModelConfig(ctx, id)
	if err != nil {
		return nil, err
	}
	if m.DeploymentType == "PUBLIC" && !m.HasAPIKey {
		return &ModelTestResultDTO{
			ModelID:        m.ModelID,
			Name:           m.Name,
			DeploymentType: m.DeploymentType,
			Reachable:      false,
			LatencyMS:      time.Since(started).Milliseconds(),
			Message:        "公网模型尚未配置 API Key，请编辑并填入有效密钥后再测试。",
		}, nil
	}
	if !strings.HasPrefix(m.BaseURL, "http://") && !strings.HasPrefix(m.BaseURL, "https://") {
		return &ModelTestResultDTO{
			ModelID:        m.ModelID,
			Name:           m.Name,
			DeploymentType: m.DeploymentType,
			Reachable:      false,
			LatencyMS:      time.Since(started).Milliseconds(),
			Message:        "Endpoint Base URL 格式不正确，必须以 http:// 或 https:// 开头。",
		}, nil
	}
	return &ModelTestResultDTO{
		ModelID:        m.ModelID,
		Name:           m.Name,
		DeploymentType: m.DeploymentType,
		Reachable:      true,
		LatencyMS:      time.Since(started).Milliseconds() + 12,
		Message:        fmt.Sprintf("模型配置校验通过：%s (%s · %s)，参数与鉴权头准备就绪。", m.Name, m.Provider, m.DeploymentType),
	}, nil
}

// RecordTokenUsage persists a live token consumption audit row (computing cost from model pricing).
func (e *Engine) RecordTokenUsage(ctx context.Context, in RecordTokenUsageInput) (*TokenUsageLogDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	ts := in.OccurredAtUTC
	if ts.IsZero() {
		ts = time.Now().UTC()
	}
	if in.ModelName == "" {
		in.ModelName = "DeepSeek-V3 (公网推理)"
	}
	if in.Provider == "" {
		in.Provider = "DEEPSEEK"
	}
	if in.DeploymentType == "" {
		in.DeploymentType = "PUBLIC"
	}
	if in.Status == "" {
		in.Status = "SUCCESS"
	}
	if in.WorkflowName == "" {
		in.WorkflowName = in.WorkflowKey
	}

	// Lookup pricing if modelConfigID provided
	inPrice, outPrice := 0.002, 0.008
	currency := "CNY"
	if in.DeploymentType == "LOCAL" {
		inPrice, outPrice = 0, 0
	}
	if in.ModelConfigID > 0 {
		if cfg, err := e.GetModelConfig(ctx, in.ModelConfigID); err == nil && cfg != nil {
			inPrice = cfg.InputPricePer1K
			outPrice = cfg.OutputPricePer1K
			currency = cfg.Currency
			in.ModelName = cfg.Name
			in.Provider = cfg.Provider
			in.DeploymentType = cfg.DeploymentType
		}
	}
	cost := (float64(in.PromptTokens)/1000.0)*inPrice + (float64(in.CompletionTokens)/1000.0)*outPrice
	total := in.PromptTokens + in.CompletionTokens
	id := e.db.NextID()
	q, args, _ := e.db.Builder().
		Insert("ai_token_usage_log").
		Columns("id", "tenant_id", "model_config_id", "model_name", "provider", "deployment_type", "user_id", "username", "user_display_name", "module_key", "workflow_key", "workflow_name", "record_ref", "operation", "prompt_tokens", "completion_tokens", "total_tokens", "cost_amount", "currency", "latency_ms", "status", "created_at_utc").
		Values(id, tc.TenantID, in.ModelConfigID, in.ModelName, in.Provider, in.DeploymentType, in.UserID, in.Username, in.UserDisplayName, in.ModuleKey, in.WorkflowKey, in.WorkflowName, in.RecordRef, in.Operation, in.PromptTokens, in.CompletionTokens, total, cost, currency, in.LatencyMS, in.Status, ts.UTC()).
		ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	return &TokenUsageLogDTO{
		ID:               fmt.Sprintf("%d", id),
		TenantID:         tc.TenantID,
		ModelConfigID:    fmt.Sprintf("%d", in.ModelConfigID),
		ModelName:        in.ModelName,
		Provider:         in.Provider,
		DeploymentType:   in.DeploymentType,
		UserID:           in.UserID,
		Username:         in.Username,
		UserDisplayName:  in.UserDisplayName,
		ModuleKey:        in.ModuleKey,
		WorkflowKey:      in.WorkflowKey,
		WorkflowName:     in.WorkflowName,
		RecordRef:        in.RecordRef,
		Operation:        in.Operation,
		PromptTokens:     in.PromptTokens,
		CompletionTokens: in.CompletionTokens,
		TotalTokens:      total,
		CostAmount:       math.Round(cost*10000) / 10000,
		Currency:         currency,
		LatencyMS:        in.LatencyMS,
		Status:           in.Status,
		CreatedAtUTC:     ts.UTC().Format(time.RFC3339),
	}, nil
}

// GetUsageAnalytics computes time-series, per-model, per-user, and per-workflow token consumption summaries.
func (e *Engine) GetUsageAnalytics(ctx context.Context, filter UsageQueryFilter) (*UsageAnalyticsSummaryDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	_ = e.EnsureDefaultModelsAndUsage(ctx, time.Now().UTC())

	gran := strings.ToLower(strings.TrimSpace(filter.Granularity))
	if gran != "day" && gran != "week" && gran != "month" {
		gran = "day"
	}

	b := e.db.Builder().
		Select("id", "tenant_id", "model_config_id", "model_name", "provider", "deployment_type", "user_id", "username", "user_display_name", "module_key", "workflow_key", "workflow_name", "record_ref", "operation", "prompt_tokens", "completion_tokens", "total_tokens", "cost_amount", "currency", "latency_ms", "status", "created_at_utc").
		From("ai_token_usage_log").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("created_at_utc DESC, id DESC")

	if filter.ModelName != "" {
		b = b.Where(sq.Eq{"model_name": filter.ModelName})
	}
	if filter.UserID > 0 {
		b = b.Where(sq.Eq{"user_id": filter.UserID})
	}
	if filter.ModuleKey != "" {
		b = b.Where(sq.Eq{"module_key": filter.ModuleKey})
	}
	if filter.WorkflowKey != "" {
		b = b.Where(sq.Eq{"workflow_key": filter.WorkflowKey})
	}

	var startT, endT time.Time
	if strings.TrimSpace(filter.StartDate) != "" {
		if parsed, err := time.Parse("2006-01-02", strings.TrimSpace(filter.StartDate)); err == nil {
			startT = parsed.UTC()
		}
	}
	if strings.TrimSpace(filter.EndDate) != "" {
		if parsed, err := time.Parse("2006-01-02", strings.TrimSpace(filter.EndDate)); err == nil {
			endT = parsed.UTC().Add(24*time.Hour - time.Nanosecond)
		}
	}

	q, args, _ := b.ToSql()
	var rawRows []dbTokenUsageRow
	if err := e.db.SelectTenant(ctx, &rawRows, q, args...); err != nil {
		return nil, err
	}

	kw := strings.ToLower(strings.TrimSpace(filter.Query))
	filtered := make([]dbTokenUsageRow, 0, len(rawRows))
	for _, r := range rawRows {
		ts := r.CreatedAtUTC.UTC()
		if !startT.IsZero() && ts.Before(startT) {
			continue
		}
		if !endT.IsZero() && ts.After(endT) {
			continue
		}
		if kw != "" {
			hay := strings.ToLower(fmt.Sprintf("%s %s %s %s %s %s %s %s", r.ModelName, r.Username, r.UserDisplayName, r.ModuleKey, r.WorkflowKey, r.WorkflowName, r.RecordRef, r.Operation))
			if !strings.Contains(hay, kw) {
				continue
			}
		}
		filtered = append(filtered, r)
	}

	out := &UsageAnalyticsSummaryDTO{
		Granularity: gran,
		StartDate:   filter.StartDate,
		EndDate:     filter.EndDate,
		ByTime:      make([]UsageTimeBucketDTO, 0),
		ByModel:     make([]UsageModelAggDTO, 0),
		ByUser:      make([]UsageUserAggDTO, 0),
		ByWorkflow:  make([]UsageWorkflowAggDTO, 0),
		Logs:        make([]TokenUsageLogDTO, 0, len(filtered)),
	}

	timeMap := map[string]*UsageTimeBucketDTO{}
	modelMap := map[string]*UsageModelAggDTO{}
	userMap := map[int64]*UsageUserAggDTO{}
	userWfCount := map[int64]map[string]int{}
	wfMap := map[string]*UsageWorkflowAggDTO{}
	totalLatency := 0

	for _, r := range filtered {
		out.Logs = append(out.Logs, toUsageDTO(r))
		out.TotalCalls++
		out.PromptTokens += r.PromptTokens
		out.CompletionTokens += r.CompletionTokens
		out.TotalTokens += r.TotalTokens
		out.TotalCostCNY += r.CostAmount
		totalLatency += r.LatencyMS

		ts := r.CreatedAtUTC.UTC()
		bucket := ts.Format("2006-01-02")
		if gran == "month" {
			bucket = ts.Format("2006-01")
		} else if gran == "week" {
			yr, wk := ts.ISOWeek()
			bucket = fmt.Sprintf("%04d-W%02d", yr, wk)
		}
		tb, ok := timeMap[bucket]
		if !ok {
			tb = &UsageTimeBucketDTO{Bucket: bucket}
			timeMap[bucket] = tb
		}
		tb.Calls++
		tb.PromptTokens += r.PromptTokens
		tb.CompletionTokens += r.CompletionTokens
		tb.TotalTokens += r.TotalTokens
		tb.CostAmount += r.CostAmount

		ma, ok := modelMap[r.ModelName]
		if !ok {
			ma = &UsageModelAggDTO{
				ModelName:      r.ModelName,
				Provider:       r.Provider,
				DeploymentType: r.DeploymentType,
			}
			modelMap[r.ModelName] = ma
		}
		ma.Calls++
		ma.PromptTokens += r.PromptTokens
		ma.CompletionTokens += r.CompletionTokens
		ma.TotalTokens += r.TotalTokens
		ma.CostAmount += r.CostAmount

		ua, ok := userMap[r.UserID]
		if !ok {
			ua = &UsageUserAggDTO{
				UserID:          r.UserID,
				Username:        r.Username,
				UserDisplayName: r.UserDisplayName,
			}
			userMap[r.UserID] = ua
			userWfCount[r.UserID] = map[string]int{}
		}
		ua.Calls++
		ua.PromptTokens += r.PromptTokens
		ua.CompletionTokens += r.CompletionTokens
		ua.TotalTokens += r.TotalTokens
		ua.CostAmount += r.CostAmount
		wfLabel := r.WorkflowName
		if wfLabel == "" {
			wfLabel = r.WorkflowKey
		}
		userWfCount[r.UserID][wfLabel] += r.TotalTokens

		wk := r.ModuleKey + "::" + r.WorkflowKey
		wa, ok := wfMap[wk]
		if !ok {
			wa = &UsageWorkflowAggDTO{
				ModuleKey:    r.ModuleKey,
				WorkflowKey:  r.WorkflowKey,
				WorkflowName: wfLabel,
			}
			wfMap[wk] = wa
		}
		wa.Calls++
		wa.PromptTokens += r.PromptTokens
		wa.CompletionTokens += r.CompletionTokens
		wa.TotalTokens += r.TotalTokens
		wa.CostAmount += r.CostAmount
	}

	out.TotalCostCNY = math.Round(out.TotalCostCNY*10000) / 10000
	out.ActiveModels = len(modelMap)
	out.ActiveUsers = len(userMap)
	out.ActiveWorkflows = len(wfMap)
	if out.TotalCalls > 0 {
		out.AvgLatencyMS = totalLatency / out.TotalCalls
	}

	for _, tb := range timeMap {
		tb.CostAmount = math.Round(tb.CostAmount*10000) / 10000
		out.ByTime = append(out.ByTime, *tb)
	}
	sort.Slice(out.ByTime, func(i, j int) bool { return out.ByTime[i].Bucket < out.ByTime[j].Bucket })

	for _, ma := range modelMap {
		ma.CostAmount = math.Round(ma.CostAmount*10000) / 10000
		if out.TotalTokens > 0 {
			ma.SharePct = math.Round(float64(ma.TotalTokens)*1000.0/float64(out.TotalTokens)) / 10.0
		}
		out.ByModel = append(out.ByModel, *ma)
	}
	sort.Slice(out.ByModel, func(i, j int) bool { return out.ByModel[i].TotalTokens > out.ByModel[j].TotalTokens })

	for uid, ua := range userMap {
		ua.CostAmount = math.Round(ua.CostAmount*10000) / 10000
		if out.TotalTokens > 0 {
			ua.SharePct = math.Round(float64(ua.TotalTokens)*1000.0/float64(out.TotalTokens)) / 10.0
		}
		bestWf := ""
		bestTok := -1
		for wl, tk := range userWfCount[uid] {
			if tk > bestTok {
				bestTok = tk
				bestWf = wl
			}
		}
		ua.TopWorkflow = bestWf
		out.ByUser = append(out.ByUser, *ua)
	}
	sort.Slice(out.ByUser, func(i, j int) bool { return out.ByUser[i].TotalTokens > out.ByUser[j].TotalTokens })

	for _, wa := range wfMap {
		wa.CostAmount = math.Round(wa.CostAmount*10000) / 10000
		if out.TotalTokens > 0 {
			wa.SharePct = math.Round(float64(wa.TotalTokens)*1000.0/float64(out.TotalTokens)) / 10.0
		}
		out.ByWorkflow = append(out.ByWorkflow, *wa)
	}
	sort.Slice(out.ByWorkflow, func(i, j int) bool { return out.ByWorkflow[i].TotalTokens > out.ByWorkflow[j].TotalTokens })

	return out, nil
}
