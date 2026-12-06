package license_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/license"
)

func setupLicenseDB(t *testing.T) *dialect.ScopedDB {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "license_test.db")
	db, err := dialect.OpenScopedDB(dialect.Config{Dialect: "sqlite", DSN: dbPath, Mode: "embedded-sqlite"})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	return db
}

func TestLicenseGenerateVerifyExpireAndActivate(t *testing.T) {
	db := setupLicenseDB(t)
	svc := license.NewService(db, "unit-test-secret")
	ctx := context.Background()
	now := time.Date(2026, 12, 6, 10, 0, 0, 0, time.UTC)

	// 1. Unlicensed initially
	st0, err := svc.GetStatus(ctx, now)
	if err != nil {
		t.Fatalf("GetStatus empty: %v", err)
	}
	if st0.Status != "UNLICENSED" || !st0.Expired {
		t.Fatalf("expected UNLICENSED/expired, got %+v", st0)
	}

	// 2. Generate valid 1-year license for 50 engineers
	rec, err := svc.Generate(ctx, license.GenerateInput{
		CustomerOrg:  "微创金融科技集团",
		Edition:      "ENTERPRISE",
		MaxEngineers: 50,
		ValidDays:    365,
		IssuedBy:     "superadmin",
	}, now)
	if err != nil {
		t.Fatalf("Generate failed: %v", err)
	}

	// 3. Verify cryptographic signature & tamper detection
	payload, err := svc.VerifyKey(rec.LicenseKey)
	if err != nil {
		t.Fatalf("VerifyKey failed: %v", err)
	}
	if payload.MaxEngineers != 50 || payload.CustomerOrg != "微创金融科技集团" {
		t.Fatalf("unexpected payload: %+v", payload)
	}
	if _, err := svc.VerifyKey(rec.LicenseKey + "tampered"); err == nil {
		t.Fatal("expected tamper verification failure")
	}
	if _, err := svc.VerifyKey("INVALID-KEY"); err == nil {
		t.Fatal("expected malformed key failure")
	}

	// 4. Valid status & expiring soon status & expired status
	stValid, err := svc.GetStatus(ctx, now)
	if err != nil || stValid.Status != "VALID" || stValid.Expired || stValid.DaysRemaining != 365 {
		t.Fatalf("expected VALID 365d, got %+v (err=%v)", stValid, err)
	}

	stSoon, err := svc.GetStatus(ctx, now.Add(355*24*time.Hour))
	if err != nil || stSoon.Status != "EXPIRING_SOON" || stSoon.Expired {
		t.Fatalf("expected EXPIRING_SOON, got %+v (err=%v)", stSoon, err)
	}

	stExp, err := svc.GetStatus(ctx, now.Add(366*24*time.Hour))
	if err != nil || stExp.Status != "EXPIRED" || !stExp.Expired {
		t.Fatalf("expected EXPIRED, got %+v (err=%v)", stExp, err)
	}

	// 5. Invalid engineer count rejected
	if _, err := svc.Generate(ctx, license.GenerateInput{MaxEngineers: 0}, now); err == nil {
		t.Fatal("expected error for 0 maxEngineers")
	}

	// 6. ActivateKey + List + Revoke
	rec2, err := svc.ActivateKey(ctx, rec.LicenseKey, "superadmin", now)
	if err != nil {
		t.Fatalf("ActivateKey failed: %v", err)
	}
	list, err := svc.List(ctx)
	if err != nil || len(list) != 2 {
		t.Fatalf("expected 2 license history rows, got %d (err=%v)", len(list), err)
	}
	if err := svc.Revoke(ctx, rec2.ID); err != nil {
		t.Fatalf("Revoke failed: %v", err)
	}
	stAfterRevoke, err := svc.GetStatus(ctx, now)
	if err != nil || stAfterRevoke.Status != "UNLICENSED" {
		t.Fatalf("expected UNLICENSED after revoking active license, got %+v", stAfterRevoke)
	}

	// 7. Verify SEAT_EXCEEDED when active users exceed maxEngineers + explicit ExpiresAtUTC
	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "test"})
	for _, uid := range []int64{9001, 9002, 9003} {
		qU, aU, _ := db.Builder().
			Insert("iam_user").
			Columns("id", "tenant_id", "username", "email", "display_name_json", "password_hash", "org_unit_id", "site_id", "preferred_timezone", "preferred_locale", "oidc_subject", "status", "created_at_utc").
			Values(uid, 1001, "eng_"+string(rune('a'+uid%10)), "eng@test.local", `{"zh-CN":"Eng","en-US":"Eng"}`, "hash", 0, 0, "", "zh-CN", "", "ACTIVE", now).
			ToSql()
		if err := db.ExecTenant(ctx1001, qU, aU...); err != nil {
			t.Fatalf("insert test user: %v", err)
		}
	}
	if _, err := svc.Generate(ctx, license.GenerateInput{
		CustomerOrg:  "Small Quota Org",
		Edition:      "XINCHUANG",
		MaxEngineers: 2,
		ExpiresAtUTC: now.Add(60 * 24 * time.Hour),
		Notes:        "Seat overflow test",
	}, now); err != nil {
		t.Fatalf("Generate small quota failed: %v", err)
	}
	stSeat, err := svc.GetStatus(ctx, now)
	if err != nil || stSeat.Status != "SEAT_EXCEEDED" || !stSeat.SeatExceeded || stSeat.UsedEngineers != 3 {
		t.Fatalf("expected SEAT_EXCEEDED with 3 used vs 2 max, got %+v (err=%v)", stSeat, err)
	}
	// Invalid key activation must fail
	if _, err := svc.ActivateKey(ctx, "OPS-LIC-V1.bad.sig", "superadmin", now); err == nil {
		t.Fatal("expected error activating malformed key")
	}
}
