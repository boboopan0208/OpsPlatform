package vibecoding_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/vibecoding"
	"ops-platform/server/internal/kernel/workflow"
)

func TestFiveGateVibecodingSelfHealRollbackSandboxAndHotPublish(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "vibe_m5.db")
	db, err := dialect.OpenScopedDB(dialect.Config{Dialect: "sqlite", DSN: dbPath, Mode: "embedded-sqlite"})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	defer func() { _ = db.Close() }()

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{
		TenantID: 1001, ActorID: "admin", Locale: "zh-CN",
	})
	now := time.Date(2026, 12, 6, 11, 0, 0, 0, time.UTC)

	cmdbEng := cmdb.NewEngine(db)
	wfEng := workflow.NewEngine(db, cmdbEng)
	reg := metadata.NewRegistry(nil, nil, []metadata.LoadedBundle{
		{Manifest: metadata.BundleManifest{ID: "cmdb.core"}, SchemaValid: true},
	})
	eng := vibecoding.NewEngine(db, reg, wfEng)

	// 1. Run 5-Gate synthesis with SimulateSelfHeal=true (verifies Gate 2/3 auto-heal loop & Gate 4 DB Rollback!)
	sess, err := eng.GenerateAndVerify(ctx, vibecoding.GenerateInput{
		Prompt:           "构建 SSL 证书到期自动巡检与续签审批应用",
		SimulateSelfHeal: true,
	}, "admin", now)
	if err != nil {
		t.Fatalf("GenerateAndVerify failed: %v", err)
	}
	if sess.Status != "READY_FOR_DIFF" || sess.HealingRounds != 1 || len(sess.Gates) != 5 {
		t.Fatalf("expected READY_FOR_DIFF with 1 healing round & 5 gates, got %+v", sess)
	}
	for _, g := range sess.Gates {
		if !g.Passed {
			t.Fatalf("expected Gate %d passed, got %+v", g.GateNumber, g)
		}
	}

	// Verify Gate 4 Rollback left ZERO dirty sandbox rows in wf_definition!
	var dirtyCnt int
	qDirty, aDirty, _ := db.Builder().Select("COUNT(1)").From("wf_definition").Where(sq.Eq{"tenant_id": 1001, "bundle_id": "vibe.sandbox"}).ToSql()
	if err := db.GetTenant(ctx, &dirtyCnt, qDirty, aDirty...); err != nil || dirtyCnt != 0 {
		t.Fatalf("Gate 4 DB Rollback leaked dirty rows: count=%d err=%v", dirtyCnt, err)
	}

	// 2. Gate 5 Hot-Switch Publish -> creates real immutable workflow definition!
	pub, err := eng.PublishSession(ctx, sess.ID, "admin", now.Add(time.Minute))
	if err != nil || pub.Status != "PUBLISHED" || pub.PublishedAtUTC == "" {
		t.Fatalf("PublishSession failed: %+v err=%v", pub, err)
	}
	defs, err := wfEng.ListDefinitions(ctx)
	if err != nil || len(defs) != 1 || defs[0].DefKey != "itsm.cert_ops.approval_flow" {
		t.Fatalf("expected published workflow definition itsm.cert_ops.approval_flow, got %+v err=%v", defs, err)
	}

	// Cover additional prompts (vulnerability, inspection, custom) & ListSessions
	for _, p := range []string{"高危漏洞闭环整改", "机房硬件巡检维保", "自定义业务工单"} {
		if _, err := eng.GenerateAndVerify(ctx, vibecoding.GenerateInput{Prompt: p}, "admin", now.Add(2*time.Minute)); err != nil {
			t.Fatalf("GenerateAndVerify(%s) failed: %v", p, err)
		}
	}
	if list, err := eng.ListSessions(ctx); err != nil || len(list) != 4 {
		t.Fatalf("ListSessions expected 4, got %d err=%v", len(list), err)
	}
}
