package workflow

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

func TestDeleteDefinitionAndModuleWorkflowBindings(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "wf_del_bind.db")
	db, err := dialect.OpenScopedDB(dialect.Config{Dialect: "sqlite", DSN: dbPath, Mode: "embedded-sqlite"})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	eng := NewEngine(db, cmdb.NewEngine(db))
	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 1001, ActorID: "admin"})
	now := time.Now().UTC()

	// Publish a simple workflow
	def, err := eng.PublishDefinition(ctx, PublishInput{
		DefKey:      "itsm.test_deletable",
		Name:        metadata.I18nText{ZhCN: "可删除测试流程", EnUS: "Deletable Test Flow"},
		Description: metadata.I18nText{ZhCN: "测试删除", EnUS: "Test"},
		BundleID:    "itsm.change",
		DAG: DAGDefinition{
			Nodes: []NodeSpec{
				{ID: "start", Type: NodeStart, Label: metadata.I18nText{ZhCN: "开始", EnUS: "Start"}},
				{ID: "apv", Type: NodeApproval, Label: metadata.I18nText{ZhCN: "审批", EnUS: "Approve"}, Config: NodeConfig{ApprovalMode: "OR", AssigneeUserIDs: []int64{1501}}},
				{ID: "end", Type: NodeEnd, Label: metadata.I18nText{ZhCN: "结束", EnUS: "End"}},
			},
			Edges: []EdgeSpec{
				{ID: "e1", Source: "start", Target: "apv"},
				{ID: "e2", Source: "apv", Target: "end"},
			},
		},
		UILayout:  UILayout{Direction: "LR"},
		CreatedBy: "admin",
	}, now)
	if err != nil {
		t.Fatalf("PublishDefinition failed: %v", err)
	}

	// Publish a second version (unused) and delete it cleanly
	def2, err := eng.PublishDefinition(ctx, PublishInput{
		DefKey:    "itsm.test_deletable",
		Name:      metadata.I18nText{ZhCN: "可删除测试流程 v2", EnUS: "Deletable Test Flow v2"},
		BundleID:  "itsm.change",
		DAG:       def.DAG,
		UILayout:  UILayout{Direction: "LR"},
		CreatedBy: "admin",
	}, now)
	if err != nil {
		t.Fatalf("PublishDefinition v2 failed: %v", err)
	}

	// Start an active instance on latest version (def2), then verify DeleteDefinition blocks active def2!
	if _, err := eng.StartInstance(ctx, StartInput{
		DefKey:          "itsm.test_deletable",
		Title:           "Active flow",
		InitiatorUserID: 1501,
		InitiatorName:   "admin",
	}, now); err != nil {
		t.Fatalf("StartInstance failed: %v", err)
	}
	if err := eng.DeleteDefinition(ctx, def2.ID); !errors.Is(err, ErrDefinitionInUse) {
		t.Fatalf("expected ErrDefinitionInUse for running version, got %v", err)
	}
	// Older unused version def1 can be deleted cleanly
	if err := eng.DeleteDefinition(ctx, def.ID); err != nil {
		t.Fatalf("expected unused def1 deletion to succeed, got %v", err)
	}
	if err := eng.DeleteDefinition(ctx, 999999); !errors.Is(err, ErrDefinitionNotFound) {
		t.Fatalf("expected ErrDefinitionNotFound, got %v", err)
	}

	// Universal Module Workflow Bindings (incident/P1)
	b1, err := eng.UpsertModuleBinding(ctx, "incident", "P1", "itsm.test_deletable", true, "admin")
	if err != nil || b1.WorkflowKey != "itsm.test_deletable" {
		t.Fatalf("UpsertModuleBinding failed: %v", err)
	}
	// Update existing binding
	b2, err := eng.UpsertModuleBinding(ctx, "incident", "P1", "itsm.emergency_fulfillment", false, "admin")
	if err != nil || b2.WorkflowKey != "itsm.emergency_fulfillment" {
		t.Fatalf("UpsertModuleBinding update failed: %v", err)
	}
	list, err := eng.ListModuleBindings(ctx, "incident")
	if err != nil || len(list) != 1 {
		t.Fatalf("ListModuleBindings expected 1, got %d (err=%v)", len(list), err)
	}
	if _, err := eng.UpsertModuleBinding(ctx, "bad_mod", "P1", "wf", false, "admin"); err == nil {
		t.Fatalf("expected invalid moduleKey error")
	}
}
