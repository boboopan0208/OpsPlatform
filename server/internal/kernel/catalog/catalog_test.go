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
	catSvc := catalog.NewService(db, wfEng, incSvc, slaEng)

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

	reqs, err := catSvc.ListRequests(ctx, 0)
	if err != nil || len(reqs) != 1 || reqs[0].WorkflowState != workflow.InstanceRunning {
		t.Fatalf("ListRequests failed: %+v err=%v", reqs, err)
	}

	// Verify Admin CRUD (Create / Update / Visibility / Delete) + IT Fulfillment Update + Activities
	created, err := catSvc.CreateItem(ctx, catalog.UpsertItemInput{
		Category:        "SOFTWARE",
		SectionGroup:    "FAVORITE",
		IconKey:         "laptop",
		Name:            metadata.I18nText{ZhCN: "测试软件目录", EnUS: "Test Software"},
		Questions:       []catalog.QuestionSpec{{Key: "notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "富文本", EnUS: "Rich Text"}}},
		WorkflowKey:     "wf.cat_demo",
		VisibilityScope: "IT_ONLY",
		Enabled:         true,
	}, now)
	if err != nil {
		t.Fatalf("CreateItem failed: %v", err)
	}
	if catalog.IsVisibleToRoles(*created, []string{"REQUESTER"}) {
		t.Fatal("IT_ONLY item must NOT be visible to REQUESTER")
	}
	if !catalog.IsVisibleToRoles(*created, []string{"OPS_ENGINEER"}) {
		t.Fatal("IT_ONLY item must be visible to OPS_ENGINEER")
	}
	if _, err := catSvc.UpdateItem(ctx, created.ID, catalog.UpsertItemInput{
		Name:            metadata.I18nText{ZhCN: "测试软件目录-改", EnUS: "Test Software v2"},
		VisibilityScope: "ALL_USERS",
		Enabled:         true,
	}); err != nil {
		t.Fatalf("UpdateItem failed: %v", err)
	}
	if allAdmin, err := catSvc.ListAllItemsAdmin(ctx); err != nil || len(allAdmin) != 2 {
		t.Fatalf("ListAllItemsAdmin expected 2, got %d err=%v", len(allAdmin), err)
	}
	if err := catSvc.DeleteItem(ctx, created.ID); err != nil {
		t.Fatalf("DeleteItem failed: %v", err)
	}

	// Verify GetRequestDetail (public vs internal) & UpdateRequestIT
	detPublic, err := catSvc.GetRequestDetail(ctx, res.Request.ID, false)
	if err != nil || len(detPublic.Activities) == 0 {
		t.Fatalf("GetRequestDetail(public) failed: %+v err=%v", detPublic, err)
	}
	for _, a := range detPublic.Activities {
		if a.Visibility == "INTERNAL" {
			t.Fatal("End-User public detail must NEVER expose INTERNAL notes")
		}
	}
	stPending := "PENDING"
	note := "Waiting hardware stock"
	detUpd, err := catSvc.UpdateRequestIT(ctx, res.Request.ID, catalog.UpdateRequestITInput{
		State: &stPending, ResolutionNote: &note, ActorName: "Admin",
	}, now.Add(5*time.Minute))
	if err != nil || detUpd.Request.State != "PENDING" || detUpd.Request.ResolutionNote != note {
		t.Fatalf("UpdateRequestIT failed: %+v err=%v", detUpd, err)
	}
	stProg := "IN_PROGRESS"
	p1 := "P1"
	if _, err := catSvc.UpdateRequestIT(ctx, res.Request.ID, catalog.UpdateRequestITInput{
		State: &stProg, Priority: &p1, ActorName: "Admin",
	}, now.Add(10*time.Minute)); err != nil {
		t.Fatalf("UpdateRequestIT IN_PROGRESS failed: %v", err)
	}
	stFul := "FULFILLED"
	if _, err := catSvc.UpdateRequestIT(ctx, res.Request.ID, catalog.UpdateRequestITInput{
		State: &stFul, ActorName: "Admin",
	}, now.Add(15*time.Minute)); err != nil {
		t.Fatalf("UpdateRequestIT FULFILLED failed: %v", err)
	}
	// Verify visibility edge cases
	if !catalog.IsVisibleToRoles(catalog.CatalogItem{Enabled: true, VisibilityScope: "END_USERS_ONLY"}, []string{"REQUESTER"}) {
		t.Fatal("END_USERS_ONLY should be visible to REQUESTER")
	}
	if !catalog.IsVisibleToRoles(catalog.CatalogItem{Enabled: true, VisibilityScope: "SPECIFIC_ROLES", VisibleRoles: []string{"SITE_AUDITOR"}}, []string{"SITE_AUDITOR"}) {
		t.Fatal("SPECIFIC_ROLES should match SITE_AUDITOR")
	}
	if catalog.IsVisibleToRoles(catalog.CatalogItem{Enabled: false, VisibilityScope: "ALL_USERS"}, []string{"REQUESTER"}) {
		t.Fatal("disabled item must not be visible")
	}
	if catalog.IsVisibleToRoles(catalog.CatalogItem{Enabled: true, VisibilityScope: "SPECIFIC_ROLES", VisibleRoles: []string{"SUPER_ADMIN"}}, []string{"REQUESTER"}) {
		t.Fatal("SPECIFIC_ROLES must reject non-matching role")
	}
	if _, err := catSvc.AddRequestActivity(ctx, res.Request.ID, "Admin", "PUBLIC", "   ", now); err == nil {
		t.Fatal("expected error for empty activity content")
	}
	if _, err := catSvc.CreateItem(ctx, catalog.UpsertItemInput{Enabled: true}, now); err == nil {
		t.Fatal("expected error for missing zh-CN name")
	}

	// Verify AI Polish for richtext & plain text in both zh-CN and en-US
	for _, tc := range []catalog.AIPolishInput{
		{CatalogName: "新员工入职流程", FieldType: "richtext", Text: "<p>需要开通邮箱和VPN</p>", Locale: "zh-CN"},
		{CatalogName: "新员工入职流程", FieldType: "richtext", Text: "", Locale: "zh-CN"},
		{CatalogName: "Onboarding", FieldType: "richtext", Text: "Need laptop and VPN", Locale: "en-US"},
		{CatalogName: "Onboarding", FieldType: "richtext", Text: "", Locale: "en-US"},
		{CatalogName: "VPN 申请", FieldType: "textarea", Text: "出差用", Locale: "zh-CN"},
		{CatalogName: "VPN Request", FieldType: "text", Text: "", Locale: "en-US"},
	} {
		pr := catalog.PolishFieldContent(tc, now)
		if pr.PolishedText == "" || pr.ChangesSummary == "" {
			t.Fatalf("PolishFieldContent returned empty for %+v", tc)
		}
	}
}
