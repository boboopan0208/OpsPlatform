package dialect_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"ops-platform/server/internal/kernel/dialect"
)

func TestDialectMetadata(t *testing.T) {
	tests := []struct {
		name        string
		wantType    dialect.DialectType
		wantDriver  string
		wantPH1     string
		wantQuoteID string
	}{
		{"postgres", dialect.DialectPostgres, "pgx", "$1", `"tenant_id"`},
		{"kingbase", dialect.DialectPostgres, "pgx", "$1", `"tenant_id"`},
		{"opengauss", dialect.DialectPostgres, "pgx", "$1", `"tenant_id"`},
		{"mysql", dialect.DialectMySQL, "mysql", "?", "`tenant_id`"},
		{"sqlite", dialect.DialectSQLite, "sqlite", "?", `"tenant_id"`},
	}

	for _, tc := range tests {
		d, err := dialect.NewDialect(tc.name)
		if err != nil {
			t.Fatalf("NewDialect(%q) unexpected error: %v", tc.name, err)
		}
		if d.Name() != tc.wantType {
			t.Errorf("Name() = %q, want %q", d.Name(), tc.wantType)
		}
		if d.DriverName() != tc.wantDriver {
			t.Errorf("DriverName() = %q, want %q", d.DriverName(), tc.wantDriver)
		}
		if d.Placeholder(1) != tc.wantPH1 {
			t.Errorf("Placeholder(1) = %q, want %q", d.Placeholder(1), tc.wantPH1)
		}
		if d.QuoteIdent("tenant_id") != tc.wantQuoteID {
			t.Errorf("QuoteIdent() = %q, want %q", d.QuoteIdent("tenant_id"), tc.wantQuoteID)
		}
	}

	if _, err := dialect.NewDialect("unknown_db"); err == nil {
		t.Fatal("expected error for unsupported dialect")
	}
}

func TestResolveConfigAutoFallback(t *testing.T) {
	t.Setenv("OPS_DB_DIALECT", "")
	t.Setenv("OPS_DB_DSN", "")

	cfg := dialect.ResolveConfig("auto", "", "./tmpdata")
	if cfg.Dialect != string(dialect.DialectSQLite) {
		t.Fatalf("expected sqlite fallback, got %q", cfg.Dialect)
	}
	if cfg.Mode != "embedded-sqlite" {
		t.Fatalf("expected embedded-sqlite mode, got %q", cfg.Mode)
	}
}

func TestSQLiteMigrationsUpDownAndTenantIsolation(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "test_ops.db")
	runMigrationAndTenantSuite(t, dialect.Config{
		Dialect: string(dialect.DialectSQLite),
		DSN:     dbPath,
		Mode:    "embedded-sqlite",
	})
}

func TestOptionalExternalPostgresAndMySQL(t *testing.T) {
	if pgDSN := os.Getenv("OPS_TEST_PG_DSN"); pgDSN != "" {
		t.Run("postgres", func(t *testing.T) {
			runMigrationAndTenantSuite(t, dialect.Config{
				Dialect: string(dialect.DialectPostgres),
				DSN:     pgDSN,
				Mode:    "external",
			})
		})
	}
	if mysqlDSN := os.Getenv("OPS_TEST_MYSQL_DSN"); mysqlDSN != "" {
		t.Run("mysql", func(t *testing.T) {
			runMigrationAndTenantSuite(t, dialect.Config{
				Dialect: string(dialect.DialectMySQL),
				DSN:     mysqlDSN,
				Mode:    "external",
			})
		})
	}
}

func runMigrationAndTenantSuite(t *testing.T, cfg dialect.Config) {
	t.Helper()

	scoped, err := dialect.OpenScopedDB(cfg)
	if err != nil {
		t.Fatalf("OpenScopedDB(%s) failed: %v", cfg.Dialect, err)
	}
	defer func() { _ = scoped.Close() }()

	ctx := context.Background()
	if _, err := scoped.Ping(ctx); err != nil {
		t.Fatalf("Ping(%s) failed: %v", cfg.Dialect, err)
	}

	migrationsDir := filepath.Join("..", "..", "..", "..", "db", "migrations")
	migrator := dialect.NewMigrator(scoped, os.DirFS(migrationsDir))

	// Ensure clean slate for repeated external runs
	if _, err := migrator.Down(ctx, 0); err != nil {
		t.Fatalf("pre-clean Down failed: %v", err)
	}

	// 1. Migrate Up
	applied, err := migrator.Up(ctx)
	if err != nil {
		t.Fatalf("Up failed: %v", err)
	}
	if len(applied) == 0 {
		t.Fatal("expected at least one migration applied")
	}

	for _, tbl := range []string{
		"sys_bundle_registry", "sys_audit_log", "sys_health_probe",
		"core_tenant", "core_site", "core_org_unit", "core_work_schedule",
		"core_schedule_override", "core_support_group", "iam_user",
		"iam_role_binding", "iam_oidc_provider", "ticket_participant",
		"cmdb_class_meta", "cmdb_rel_class_meta", "cmdb_ci_instance",
		"cmdb_rel_instance", "cmdb_topology_closure",
		"itsm_incident", "itsm_incident_activity", "sla_policy",
		"sla_runtime_tracker", "sys_delay_trigger", "sys_license",
		"srv_catalog_item", "srv_request", "srv_request_activity", "wf_definition",
		"wf_instance", "wf_token", "wf_user_task", "wf_step_log",
	} {
		exists, err := scoped.TableExists(ctx, tbl)
		if err != nil || !exists {
			t.Fatalf("expected table %s to exist after Up (exists=%v, err=%v)", tbl, exists, err)
		}
	}

	// Verify L0 SQL guard rejects query missing tenant_id predicate
	ctxGuard := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "qa-bot"})
	var dummy int
	if err := scoped.GetTenant(ctxGuard, &dummy, "SELECT COUNT(1) FROM sys_bundle_registry"); !errors.Is(err, dialect.ErrMissingTenantPredicate) {
		t.Fatalf("expected ErrMissingTenantPredicate, got %v", err)
	}

	// 2. Verify idempotency of Up
	appliedAgain, err := migrator.Up(ctx)
	if err != nil {
		t.Fatalf("second Up failed: %v", err)
	}
	if len(appliedAgain) != 0 {
		t.Fatalf("expected 0 migrations on second Up, got %v", appliedAgain)
	}

	// 3. Enforce L0 TenantContext rejection when missing
	if err := scoped.UpsertBundleRecord(ctx, "cmdb.core", "0.1.0-alpha", `{"zh-CN":"CMDB","en-US":"CMDB"}`, "abc", "ACTIVE"); !errors.Is(err, dialect.ErrMissingTenantContext) {
		t.Fatalf("expected ErrMissingTenantContext without tenant context, got %v", err)
	}

	// 4. Tenant isolation check between tenant 1001 and tenant 2002
	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "qa-bot", Locale: "zh-CN"})
	ctx2002 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 2002, ActorID: "qa-bot", Locale: "en-US"})

	if err := scoped.UpsertBundleRecord(ctx1001, "cmdb.core", "0.1.0-alpha", `{"zh-CN":"CMDB","en-US":"CMDB"}`, "sum-1", "ACTIVE"); err != nil {
		t.Fatalf("UpsertBundleRecord(1001) failed: %v", err)
	}
	if err := scoped.UpsertBundleRecord(ctx1001, "cmdb.core", "0.1.0-alpha", `{"zh-CN":"CMDB","en-US":"CMDB"}`, "sum-2", "ACTIVE"); err != nil {
		t.Fatalf("UpsertBundleRecord(1001 update) failed: %v", err)
	}
	if err := scoped.RecordHealthProbe(ctx1001, "node-test", "ok", 2); err != nil {
		t.Fatalf("RecordHealthProbe failed: %v", err)
	}
	if err := scoped.AppendAuditLog(ctx1001, "bundle.sync", "cmdb.core", `{"ok":true}`); err != nil {
		t.Fatalf("AppendAuditLog failed: %v", err)
	}

	list1001, err := scoped.ListBundleRecords(ctx1001)
	if err != nil || len(list1001) != 1 || list1001[0].Checksum != "sum-2" {
		t.Fatalf("unexpected tenant 1001 records: len=%d err=%v", len(list1001), err)
	}
	list2002, err := scoped.ListBundleRecords(ctx2002)
	if err != nil || len(list2002) != 0 {
		t.Fatalf("tenant isolation violated! tenant 2002 saw %d records (err=%v)", len(list2002), err)
	}

	// 5. Migrate Down full rollback verification (M1 + M0)
	rolledBack, err := migrator.Down(ctx, 0)
	if err != nil {
		t.Fatalf("Down failed: %v", err)
	}
	if len(rolledBack) < 2 {
		t.Fatalf("expected at least 2 rolled back migrations, got %v", rolledBack)
	}
	for _, tbl := range []string{"sys_bundle_registry", "sys_audit_log", "sys_health_probe", "iam_role_binding", "core_work_schedule"} {
		exists, err := scoped.TableExists(ctx, tbl)
		if err != nil || exists {
			t.Fatalf("expected table %s dropped after Down (exists=%v, err=%v)", tbl, exists, err)
		}
	}

	// 6. Re-apply Up after Down
	reapplied, err := migrator.Up(ctx)
	if err != nil || len(reapplied) != len(rolledBack) {
		t.Fatalf("re-apply Up after Down failed: reapplied=%v err=%v", reapplied, err)
	}
}
