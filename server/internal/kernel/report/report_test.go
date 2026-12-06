package report

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"testing"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

func TestPresetEditableCustomReportsAndLiveExecution(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "reports.db")
	db, err := dialect.OpenScopedDB(dialect.Config{Dialect: "sqlite", DSN: dbPath, Mode: "embedded-sqlite"})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer db.Close()

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	svc := NewService(db)
	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 1001, ActorID: "admin"})

	// Auto-seeds 8 preset reports across overview, incident, change, service_request, cmdb
	list, err := svc.ListReports(ctx, "")
	if err != nil || len(list) != 8 {
		t.Fatalf("expected 8 preset reports, got %d (err=%v)", len(list), err)
	}

	// Execute every preset report across all 5 module types
	for _, r := range list {
		id, _ := strconv.ParseInt(r.ID, 10, 64)
		res, err := svc.ExecuteReport(ctx, id)
		if err != nil {
			t.Fatalf("ExecuteReport(%s) failed: %v", r.Code, err)
		}
		if res.Report.Code != r.Code {
			t.Fatalf("unexpected executed report code %s", res.Report.Code)
		}
	}

	// Filter by moduleKey
	incList, err := svc.ListReports(ctx, "incident")
	if err != nil || len(incList) != 2 {
		t.Fatalf("expected 2 incident reports, got %d", len(incList))
	}

	// Edit a preset report (preset reports must be editable!)
	firstID, _ := strconv.ParseInt(list[0].ID, 10, 64)
	edited, err := svc.UpdateReport(ctx, firstID, UpsertReportInput{
		ModuleKey:    "overview",
		Name:         metadata.I18nText{ZhCN: "修改后的总览报表"},
		ChartType:    "PIE",
		GroupByField: "module",
		Filters:      map[string]string{},
	})
	if err != nil || edited.ChartType != "PIE" || edited.Name.ZhCN != "修改后的总览报表" {
		t.Fatalf("UpdateReport preset failed: %+v err=%v", edited, err)
	}

	// Create custom report + validation checks
	if _, err := svc.CreateReport(ctx, UpsertReportInput{ModuleKey: "bad", Name: metadata.I18nText{ZhCN: "x"}}, "admin"); !errors.Is(err, ErrInvalidModule) {
		t.Fatalf("expected ErrInvalidModule, got %v", err)
	}
	if _, err := svc.CreateReport(ctx, UpsertReportInput{ModuleKey: "change"}, "admin"); err == nil {
		t.Fatalf("expected empty name error")
	}

	custom, err := svc.CreateReport(ctx, UpsertReportInput{
		ModuleKey:    "change",
		Name:         metadata.I18nText{ZhCN: "自定义紧急变更报表", EnUS: "Custom Emergency Changes"},
		Description:  metadata.I18nText{ZhCN: "仅统计紧急变更状态"},
		ChartType:    "HORIZONTAL_BAR",
		GroupByField: "state",
		Filters:      map[string]string{"category": "EMERGENCY"},
	}, "admin")
	if err != nil || custom.IsPreset {
		t.Fatalf("CreateReport failed: %+v err=%v", custom, err)
	}

	cid, _ := strconv.ParseInt(custom.ID, 10, 64)
	if _, err := svc.ExecuteReport(ctx, cid); err != nil {
		t.Fatalf("ExecuteReport custom failed: %v", err)
	}
	if err := svc.DeleteReport(ctx, cid); err != nil {
		t.Fatalf("DeleteReport failed: %v", err)
	}
	if err := svc.DeleteReport(ctx, cid); !errors.Is(err, ErrNotFound) {
		t.Fatalf("expected ErrNotFound after delete, got %v", err)
	}
}
