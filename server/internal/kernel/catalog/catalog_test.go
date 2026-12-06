package catalog_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/catalog"
	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/incident"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/sla"
	"ops-platform/server/internal/kernel/workflow"
)

func TestCatalogDynamicQuestionnaireAndWorkflowLaunch(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "cat_m4.db")
	db, err := dialect.OpenScopedDB(dialect.Config{Dialect: "sqlite", DSN: dbPath, Mode: "embedded-sqlite"})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer func() { _ = db.Close() }()

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 1001, ActorID: "ops_east"})
	now := time.Date(2026, 12, 6, 4, 0, 0, 0, time.UTC)

	cmdbEng := cmdb.NewEngine(db)
	slaEng := sla.NewEngine(db)
	incSvc := incident.NewService(db, slaEng, cmdbEng)
	wfEng := workflow.NewEngine(db, cmdbEng)
	catSvc := catalog.NewService(db, wfEng, incSvc)

	// Publish a simple workflow for catalog binding
	_, err = wfEng.PublishDefinition(ctx, workflow.PublishInput{
		DefKey: "wf.cat_demo",
		Name:   metadata.I18nText{ZhCN: "目录审批流", EnUS: "Catalog Flow"},
		DAG: workflow.DAGDefinition{
			Nodes: []workflow.NodeSpec{
				{ID: "start", Type: workflow.NodeStart, Label: metadata.I18nText{ZhCN: "开始", EnUS: "Start"}},
				{ID: "appr", Type: workflow.NodeApproval, Label: metadata.I18nText{ZhCN: "审批", EnUS: "Approve"}, Config: workflow.NodeConfig{ApprovalMode: workflow.ApprovalAnyOne, AssigneeUserIDs: []int64{1501}}},
				{ID: "end", Type: workflow.NodeEnd, Label: metadata.I18nText{ZhCN: "结束", EnUS: "End"}},
			},
			Edges: []workflow.EdgeSpec{
				{ID: "e1", Source: "start", Target: "appr"},
				{ID: "e2", Source: "appr", Target: "end"},
			},
		},
	}, now)
	if err != nil {
		t.Fatalf("publish workflow: %v", err)
	}

	// Insert catalog item with conditional required question (showWhen)
	qs := []catalog.QuestionSpec{
		{Key: "env", Type: "select", Label: metadata.I18nText{ZhCN: "环境", EnUS: "Env"}, Required: true},
		{Key: "change_window", Type: "text", Label: metadata.I18nText{ZhCN: "变更窗口", EnUS: "Window"}, Required: true, ShowWhen: &catalog.ShowWhenRule{Field: "env", Equals: "PROD"}},
	}
	qsJSON, _ := json.Marshal(qs)
	qIns, aIns, _ := db.Builder().
		Insert("srv_catalog_item").
		Columns("id", "tenant_id", "code", "bundle_id", "category", "icon_key", "name_json", "description_json", "questionnaire_json", "workflow_key", "default_priority", "sla_hint_json", "spawn_incident", "enabled", "created_at_utc").
		Values(7001, 1001, "CAT_DB_SCALE", "itsm.incident", "DATABASE", "database", `{"zh-CN":"数据库扩容","en-US":"DB Scale"}`, `{"zh-CN":"扩容申请","en-US":"Scale request"}`, string(qsJSON), "wf.cat_demo", "P2", `{"zh-CN":"4小时","en-US":"4h"}`, 1, 1, now).
		ToSql()
	if err := db.ExecTenant(ctx, qIns, aIns...); err != nil {
		t.Fatalf("insert catalog item: %v", err)
	}

	items, err := catSvc.ListItems(ctx, "DATABASE")
	if err != nil || len(items) != 1 {
		t.Fatalf("ListItems failed: len=%d err=%v", len(items), err)
	}

	// Missing conditional required field when env == PROD must fail!
	if _, err := catSvc.SubmitRequest(ctx, catalog.SubmitInput{
		CatalogItemID: 7001, Answers: map[string]any{"env": "PROD"}, RequesterUserID: 1502,
	}, now); err == nil {
		t.Fatal("expected missing conditional required field error when env=PROD")
	}

	// Submitting when env == UAT skips hidden PROD field cleanly and spawns Incident + Workflow!
	res, err := catSvc.SubmitRequest(ctx, catalog.SubmitInput{
		CatalogItemID:   7001,
		Answers:         map[string]any{"env": "UAT", "summary": "测试库扩容 200GB"},
		RequesterUserID: 1502,
		RequesterName:   "张明",
		SiteRegion:      "CN-EAST",
	}, now)
	if err != nil || res.Request.IncidentID == 0 || res.WorkflowInstance == nil {
		t.Fatalf("SubmitRequest failed: res=%+v err=%v", res, err)
	}

	reqs, err := catSvc.ListRequests(ctx)
	if err != nil || len(reqs) != 1 || reqs[0].WorkflowState != workflow.InstanceRunning {
		t.Fatalf("ListRequests failed: %+v err=%v", reqs, err)
	}
}
