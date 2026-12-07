package ai_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/ai"
	"ops-platform/server/internal/kernel/change"
	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/incident"
	"ops-platform/server/internal/kernel/sla"
	"ops-platform/server/internal/kernel/workflow"
)

func setupAITest(t *testing.T) (*ai.Engine, *change.Service, context.Context) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "ai_m5.db")
	db, err := dialect.OpenScopedDB(dialect.Config{Dialect: "sqlite", DSN: dbPath, Mode: "embedded-sqlite"})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{
		TenantID: 1001, ActorID: "admin", Locale: "zh-CN",
	})
	now := time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC)

	// Seed 2 CIs, 1 topology closure & 1 incident for RCA + MCP tests
	qCls, aCls, _ := db.Builder().
		Insert("cmdb_class_meta").
		Columns("id", "tenant_id", "class_key", "parent_path", "class_path", "display_name_json", "description_json", "is_abstract", "layer", "icon_key", "traits_json", "attributes_json", "created_at_utc").
		Values(3001, 1001, "ci_server", "", "/ci_server", `{"zh-CN":"服务器","en-US":"Server"}`, `{}`, 0, "INFRA", "server", `[]`, `[]`, now).
		ToSql()
	_ = db.ExecTenant(ctx, qCls, aCls...)
	for _, ci := range []struct {
		id   int64
		code string
		name string
	}{
		{3210, "VM-SH-DB-01", `{"zh-CN":"上海核心主库","en-US":"SH DB"}`},
		{3211, "APP-PAY-CORE", `{"zh-CN":"核心支付服务","en-US":"Core Pay"}`},
	} {
		qCI, aCI, _ := db.Builder().
			Insert("cmdb_ci_instance").
			Columns("id", "tenant_id", "ci_code", "class_id", "class_path", "name_json", "lifecycle_status", "env_tier", "owner_user_id", "org_path", "support_group_id", "site_region", "custom_fields_json", "created_at_utc", "updated_at_utc").
			Values(ci.id, 1001, ci.code, 3001, "/ci_server", ci.name, "ACTIVE", "PROD", 1501, "/hq/east", 1401, "CN-EAST", `{}`, now, now).
			ToSql()
		_ = db.ExecTenant(ctx, qCI, aCI...)
	}
	qClos, aClos, _ := db.Builder().
		Insert("cmdb_topology_closure").
		Columns("id", "tenant_id", "ancestor_ci_id", "descendant_ci_id", "depth", "path_str", "impact_score", "updated_at_utc").
		Values(3501, 1001, 3211, 3210, 1, "3211->3210", 0.9, now).
		ToSql()
	_ = db.ExecTenant(ctx, qClos, aClos...)

	cmdbEng := cmdb.NewEngine(db)
	slaEng := sla.NewEngine(db)
	incSvc := incident.NewService(db, slaEng, cmdbEng)
	wfEng := workflow.NewEngine(db, cmdbEng)
	chgSvc := change.NewService(db, cmdbEng, wfEng)

	// Create 1 incident on 3211
	_, _ = incSvc.Create(ctx, incident.CreateInput{
		Title: "支付核心响应抖动", Priority: "P1", PrimaryCIID: 3211, RequesterUserID: 1501,
	}, now)

	return ai.NewEngine(db, cmdbEng, incSvc, chgSvc), chgSvc, ctx
}

func TestAIGatewayPIIRedactionMCPHitlAndTwoStageTopologyRCA(t *testing.T) {
	eng, chgSvc, ctx := setupAITest(t)
	now := time.Date(2026, 12, 6, 10, 0, 0, 0, time.UTC)

	// 1. PII Redaction & Restoration
	raw := "联系张三 13812345678 邮箱 ops@corp.cn 密钥 sk-live1234567890"
	pii := ai.RedactPII(raw)
	if pii.RedactionCount != 3 || strings.Contains(pii.RedactedText, "13812345678") || strings.Contains(pii.RedactedText, "sk-live1234567890") {
		t.Fatalf("PII redaction failed: %+v", pii)
	}
	if restored := ai.RestorePII(pii.RedactedText, pii); restored != raw {
		t.Fatalf("PII restore mismatch: %q vs %q", restored, raw)
	}

	// 2. 3-Tier AI Gateway config & completion routing
	cfg, err := eng.UpsertGatewayConfig(ctx, ai.UpsertGatewayConfigInput{
		ProviderMode:        ai.ProviderLocalGrounded,
		FastModel:           "ops-fast-v2",
		ReasoningModel:      "ops-reason-v2",
		CodingModel:         "ops-code-v2",
		APIKey:              "sk-demo12345678",
		PIIRedactionEnabled: true,
	}, "admin", now)
	if err != nil || cfg.FastModel != "ops-fast-v2" || !strings.Contains(cfg.APIKeyMasked, "****") {
		t.Fatalf("UpsertGatewayConfig failed: %+v err=%v", cfg, err)
	}
	comp, err := eng.RouteCompletion(ctx, ai.CompletionInput{
		Tier:   ai.TierReasoning,
		Prompt: "分析 13900001111 反馈的故障",
		Locale: "zh-CN",
	})
	if err != nil || comp.SelectedModel != "ops-reason-v2" || comp.PIIAudit.RedactionCount != 1 {
		t.Fatalf("RouteCompletion failed: %+v err=%v", comp, err)
	}

	// 3. Zero-Privilege MCP: Requester denied; Admin executes L0 & L1; L2 requires HITL approval!
	if len(ai.ListMCPTools()) < 5 {
		t.Fatal("expected >= 5 MCP tools")
	}
	reqEnv := ai.PermissionEnvelope{TenantID: 1001, UserID: 1505, Username: "employee_li", Roles: []string{"REQUESTER"}}
	if _, err := eng.InvokeMCPTool(ctx, reqEnv, "change.create_emergency_draft", nil, now); !errors.Is(err, ai.ErrMCPForbidden) {
		t.Fatalf("expected ErrMCPForbidden for REQUESTER, got %v", err)
	}

	adminEnv := ai.PermissionEnvelope{TenantID: 1001, UserID: 1501, Username: "admin", Roles: []string{"TENANT_ADMIN"}}
	l0Res, err := eng.InvokeMCPTool(ctx, adminEnv, "cmdb.get_topology_impact", map[string]any{"ciId": 3210}, now)
	if err != nil || l0Res.Status != "EXECUTED" {
		t.Fatalf("L0 MCP tool failed: %+v err=%v", l0Res, err)
	}
	l1Res, err := eng.InvokeMCPTool(ctx, adminEnv, "incident.add_public_note", map[string]any{"content": "MCP L1 note"}, now)
	if err != nil || l1Res.Status != "EXECUTED" {
		t.Fatalf("L1 MCP tool failed: %+v err=%v", l1Res, err)
	}
	// L2 HITL tool MUST return AWAITING_HITL_APPROVAL first!
	l2Res, err := eng.InvokeMCPTool(ctx, adminEnv, "change.create_emergency_draft", map[string]any{"title": "MCP 紧急止血变更", "ciId": 3210}, now)
	if err != nil || l2Res.Status != "AWAITING_HITL_APPROVAL" || l2Res.ApprovalRecord == nil {
		t.Fatalf("expected L2 HITL pending approval, got %+v err=%v", l2Res, err)
	}
	// Human approves L2 HITL -> actually creates the Emergency Change!
	decided, err := eng.DecideMCPApproval(ctx, l2Res.ApprovalRecord.ID, true, "admin", now.Add(time.Minute))
	if err != nil || decided.Status != ai.MCPApprovalExecuted {
		t.Fatalf("DecideMCPApproval(approve) failed: %+v err=%v", decided, err)
	}
	if list, err := eng.ListMCPApprovals(ctx, ""); err != nil || len(list) != 1 {
		t.Fatalf("ListMCPApprovals failed: %d err=%v", len(list), err)
	}

	// Also verify second L2 tool (cmdb.stage_ci_maintenance) + reject path
	l2Stage, err := eng.InvokeMCPTool(ctx, adminEnv, "cmdb.stage_ci_maintenance", map[string]any{"ciId": 3210}, now)
	if err != nil || l2Stage.ApprovalRecord == nil {
		t.Fatalf("L2 stage tool failed: %v", err)
	}
	if rej, err := eng.DecideMCPApproval(ctx, l2Stage.ApprovalRecord.ID, false, "admin", now.Add(2*time.Minute)); err != nil || rej.Status != ai.MCPApprovalRejected {
		t.Fatalf("DecideMCPApproval(reject) failed: %+v err=%v", rej, err)
	}

	// 4. Two-Stage Hybrid Topology RCA + Anti-Hallucination Hard Check
	// (Now CI 3210 has the Emergency Change created by L2 HITL above, correlated with APP-PAY-CORE 3211!)
	_ = chgSvc
	rca, err := eng.AnalyzeTopologyRCA(ctx, ai.TopologyRCAInput{CIID: 3211, Locale: "zh-CN"}, now.Add(3*time.Minute))
	if err != nil || rca.Stage1PrunedNodes < 2 || rca.Stage1CorrelatedChgs < 1 || !rca.AntiHallucination.Passed {
		t.Fatalf("AnalyzeTopologyRCA failed: %+v err=%v", rca, err)
	}
	if len(rca.Candidates) == 0 || rca.Candidates[0].CICode != "VM-SH-DB-01" {
		t.Fatalf("expected VM-SH-DB-01 (with correlated change) ranked #1 root cause, got %+v", rca.Candidates)
	}

	// Cover additional MCP L0/L2 tools, Gateway update & en-US completion, and default CI RCA
	if r, err := eng.InvokeMCPTool(ctx, adminEnv, "incident.list_recent", map[string]any{"limit": 3}, now); err != nil || r.Status != "EXECUTED" {
		t.Fatalf("incident.list_recent failed: %+v err=%v", r, err)
	}
	if r, err := eng.InvokeMCPTool(ctx, adminEnv, "change.list_staged_cis", nil, now); err != nil || r.Status != "EXECUTED" {
		t.Fatalf("change.list_staged_cis failed: %+v err=%v", r, err)
	}
	l2StageOk, err := eng.InvokeMCPTool(ctx, adminEnv, "cmdb.stage_ci_maintenance", map[string]any{"ciId": 3210, "title": "HITL 批准暂存"}, now)
	if err != nil || l2StageOk.ApprovalRecord == nil {
		t.Fatalf("cmdb.stage_ci_maintenance failed: %v", err)
	}
	if decOk, err := eng.DecideMCPApproval(ctx, l2StageOk.ApprovalRecord.ID, true, "admin", now.Add(4*time.Minute)); err != nil || decOk.Status != ai.MCPApprovalExecuted {
		t.Fatalf("DecideMCPApproval(cmdb.stage_ci_maintenance) failed: %+v err=%v", decOk, err)
	}
	if _, err := eng.InvokeMCPTool(ctx, adminEnv, "unknown.tool", nil, now); !errors.Is(err, ai.ErrMCPToolNotFound) {
		t.Fatalf("expected ErrMCPToolNotFound, got %v", err)
	}
	if _, err := eng.UpsertGatewayConfig(ctx, ai.UpsertGatewayConfigInput{
		ProviderMode: ai.ProviderLocalGrounded, FastModel: "fast-3", PIIRedactionEnabled: false,
	}, "admin", now.Add(5*time.Minute)); err != nil {
		t.Fatalf("UpsertGatewayConfig second update failed: %v", err)
	}
	if compEn, err := eng.RouteCompletion(ctx, ai.CompletionInput{Tier: ai.TierCoding, Prompt: "Generate bundle", Locale: "en-US"}); err != nil || compEn.Tier != ai.TierCoding {
		t.Fatalf("RouteCompletion en-US coding failed: %+v err=%v", compEn, err)
	}
	if rcaAuto, err := eng.AnalyzeTopologyRCA(ctx, ai.TopologyRCAInput{Locale: "en-US"}, now.Add(6*time.Minute)); err != nil || !rcaAuto.AntiHallucination.Passed {
		t.Fatalf("AnalyzeTopologyRCA default CI failed: %+v err=%v", rcaAuto, err)
	}
}

func TestAIModelConfigCRUDAndTokenUsageAnalytics(t *testing.T) {
	eng, _, ctx := setupAITest(t)
	now := time.Date(2026, 12, 6, 12, 0, 0, 0, time.UTC)

	// 1. Seeded starter models (Local + Public)
	models, err := eng.ListModelConfigs(ctx)
	if err != nil || len(models) < 3 {
		t.Fatalf("ListModelConfigs expected >=3 seeded models, got %d err=%v", len(models), err)
	}

	// 2. Create a new public model + a local model
	en := true
	pubM, err := eng.CreateModelConfig(ctx, ai.UpsertModelConfigInput{
		Name:             "OpenAI GPT-4o Prod",
		Provider:         "OPENAI",
		DeploymentType:   "PUBLIC",
		ModelID:          "gpt-4o",
		Tier:             ai.TierReasoning,
		BaseURL:          "https://api.openai.com/v1",
		APIKey:           "sk-live-abcdef1234567890",
		MaxTokens:        8192,
		Temperature:      0.3,
		TimeoutMS:        45000,
		InputPricePer1K:  0.018,
		OutputPricePer1K: 0.072,
		Currency:         "CNY",
		IsDefault:        true,
		Enabled:          &en,
		Description:      "Production GPT-4o endpoint",
	}, "admin", now)
	if err != nil || !pubM.HasAPIKey || !strings.Contains(pubM.APIKeyMasked, "****") || !pubM.IsDefault {
		t.Fatalf("CreateModelConfig public failed: %+v err=%v", pubM, err)
	}

	// Parse string ID
	var pubID int64
	for _, ch := range pubM.ID {
		pubID = pubID*10 + int64(ch-'0')
	}

	// Test connectivity check on valid public model
	probeOk, err := eng.TestModelConfig(ctx, pubID)
	if err != nil || !probeOk.Reachable {
		t.Fatalf("TestModelConfig expected reachable, got %+v err=%v", probeOk, err)
	}

	// 3. Edit model leaving apiKey empty -> must preserve stored API key!
	dis := false
	updM, err := eng.UpdateModelConfig(ctx, pubID, ai.UpsertModelConfigInput{
		Name:             "OpenAI GPT-4o Updated",
		Provider:         "OPENAI",
		DeploymentType:   "PUBLIC",
		ModelID:          "gpt-4o-mini",
		BaseURL:          "https://api.openai.com/v1",
		InputPricePer1K:  0.004,
		OutputPricePer1K: 0.016,
		Enabled:          &dis,
	}, now.Add(time.Minute))
	if err != nil || updM.Name != "OpenAI GPT-4o Updated" || !updM.HasAPIKey || updM.Enabled {
		t.Fatalf("UpdateModelConfig failed: %+v err=%v", updM, err)
	}

	// Error branches: bad URL / missing API key test / missing ID
	badM, err := eng.CreateModelConfig(ctx, ai.UpsertModelConfigInput{
		Name:     "NoKeyPublic",
		Provider: "DEEPSEEK",
		ModelID:  "deepseek-chat",
		BaseURL:  "invalid-url",
	}, "admin", now)
	if err != nil {
		t.Fatalf("create badM failed: %v", err)
	}
	var badID int64
	for _, ch := range badM.ID {
		badID = badID*10 + int64(ch-'0')
	}
	if pr, err := eng.TestModelConfig(ctx, badID); err != nil || pr.Reachable {
		t.Fatalf("expected unreachable for missing public API key: %+v err=%v", pr, err)
	}
	if _, err := eng.CreateModelConfig(ctx, ai.UpsertModelConfigInput{Name: "", ModelID: ""}, "admin", now); err == nil {
		t.Fatalf("expected validation error for empty model name/modelId")
	}
	if err := eng.DeleteModelConfig(ctx, 999999999); !errors.Is(err, ai.ErrModelNotFound) {
		t.Fatalf("expected ErrModelNotFound, got %v", err)
	}

	// 4. Record live token usage + aggregate across day/week/month & filters
	rec, err := eng.RecordTokenUsage(ctx, ai.RecordTokenUsageInput{
		ModelConfigID:    pubID,
		UserID:           1502,
		Username:         "ops_east",
		UserDisplayName:  "张明 (华东运维)",
		ModuleKey:        "incidents",
		WorkflowKey:      "itsm.incident_triage",
		WorkflowName:     "事件单 AI 摘要与润色",
		RecordRef:        "INC-202612-9999",
		Operation:        "INCIDENT_SUMMARIZE",
		PromptTokens:     2000,
		CompletionTokens: 500,
		LatencyMS:        420,
		OccurredAtUTC:    now,
	})
	if err != nil || rec.TotalTokens != 2500 || rec.CostAmount <= 0 {
		t.Fatalf("RecordTokenUsage failed: %+v err=%v", rec, err)
	}

	for _, gran := range []string{"day", "week", "month"} {
		sum, err := eng.GetUsageAnalytics(ctx, ai.UsageQueryFilter{
			StartDate:   "2026-11-01",
			EndDate:     "2026-12-31",
			Granularity: gran,
		})
		if err != nil || sum.TotalCalls < 10 || sum.TotalTokens <= 0 || len(sum.ByTime) == 0 || len(sum.ByModel) == 0 || len(sum.ByUser) == 0 || len(sum.ByWorkflow) == 0 {
			t.Fatalf("GetUsageAnalytics(%s) failed: %+v err=%v", gran, sum, err)
		}
	}

	// Filter down to exact user + workflow + keyword
	filtered, err := eng.GetUsageAnalytics(ctx, ai.UsageQueryFilter{
		UserID:      1502,
		ModuleKey:   "incidents",
		WorkflowKey: "itsm.incident_triage",
		Query:       "INC-202612-9999",
	})
	if err != nil || filtered.TotalCalls != 1 || filtered.TotalTokens != 2500 {
		t.Fatalf("filtered GetUsageAnalytics failed: %+v err=%v", filtered, err)
	}

	// 5. Delete created models cleanly
	if err := eng.DeleteModelConfig(ctx, pubID); err != nil {
		t.Fatalf("DeleteModelConfig pubID failed: %v", err)
	}
	if err := eng.DeleteModelConfig(ctx, badID); err != nil {
		t.Fatalf("DeleteModelConfig badID failed: %v", err)
	}
}
