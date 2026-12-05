package api_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"ops-platform/server/internal/api"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

func setupM1Server(t *testing.T) (*api.Server, func()) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "m1_api_test.db")
	scoped, err := dialect.OpenScopedDB(dialect.Config{
		Dialect: string(dialect.DialectSQLite),
		DSN:     dbPath,
		Mode:    "embedded-sqlite",
	})
	if err != nil {
		t.Fatalf("OpenScopedDB failed: %v", err)
	}
	migDir := filepath.Join("..", "..", "..", "db", "migrations")
	if _, err := dialect.NewMigrator(scoped, os.DirFS(migDir)).Up(context.Background()); err != nil {
		_ = scoped.Close()
		t.Fatalf("migrate up failed: %v", err)
	}
	if err := api.SeedM1DemoData(context.Background(), scoped); err != nil {
		_ = scoped.Close()
		t.Fatalf("SeedM1DemoData failed: %v", err)
	}
	// Verify seed idempotency
	if err := api.SeedM1DemoData(context.Background(), scoped); err != nil {
		_ = scoped.Close()
		t.Fatalf("second SeedM1DemoData failed: %v", err)
	}

	schemasDir := filepath.Join("..", "..", "..", "schemas", "v1")
	bundlesDir := filepath.Join("..", "..", "..", "bundles")
	linter, _ := metadata.NewLinter(os.DirFS(schemasDir))
	bundles, _ := linter.LoadAndLint(os.DirFS(bundlesDir))

	srv := api.NewServer("v0.2.0-alpha", scoped, bundles, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<html>OpsPlatform</html>")},
	})
	return srv, func() { _ = scoped.Close() }
}

func loginAs(t *testing.T, srv *api.Server, tenantCode, username, password string) string {
	t.Helper()
	body, _ := json.Marshal(map[string]string{
		"tenantCode": tenantCode,
		"username":   username,
		"password":   password,
	})
	req := httptest.NewRequest(http.MethodPost, "/api/v1/auth/login", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("login %s/%s failed: status=%d body=%s", tenantCode, username, rec.Code, rec.Body.String())
	}
	var resp struct {
		AccessToken string `json:"accessToken"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil || resp.AccessToken == "" {
		t.Fatalf("missing access token: %s", rec.Body.String())
	}
	return resp.AccessToken
}

func TestM1AuthOrgCalendarAndScopeWeaverEndToEnd(t *testing.T) {
	srv, cleanup := setupM1Server(t)
	defer cleanup()

	// 1. Login as 4 personas
	adminTok := loginAs(t, srv, "demo", "admin", "Admin@2026")
	opsTok := loginAs(t, srv, "demo", "ops_east", "Ops@2026")
	auditorTok := loginAs(t, srv, "demo", "auditor_bj", "Audit@2026")
	subTok := loginAs(t, srv, "subsidiary", "sub_admin", "Sub@2026")

	// 2. Verify /api/v1/auth/me 3-tier timezone fallback & preference update
	reqMe := httptest.NewRequest(http.MethodGet, "/api/v1/auth/me", nil)
	reqMe.Header.Set("Authorization", "Bearer "+opsTok)
	recMe := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recMe, reqMe)
	if recMe.Code != http.StatusOK || !strings.Contains(recMe.Body.String(), `"Asia/Tokyo"`) {
		t.Fatalf("expected ops_east preferred timezone Asia/Tokyo, got status=%d body=%s", recMe.Code, recMe.Body.String())
	}

	// Clear ops_east preferredTimezone -> should fall back to Site (Asia/Shanghai)
	patchBody := []byte(`{"preferredTimezone":"","preferredLocale":"en-US"}`)
	reqPatch := httptest.NewRequest(http.MethodPatch, "/api/v1/auth/me/preferences", bytes.NewReader(patchBody))
	reqPatch.Header.Set("Authorization", "Bearer "+opsTok)
	reqPatch.Header.Set("Content-Type", "application/json")
	recPatch := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recPatch, reqPatch)
	if recPatch.Code != http.StatusOK || !strings.Contains(recPatch.Body.String(), `"source":"SITE"`) {
		t.Fatalf("expected fallback to SITE timezone, got status=%d body=%s", recPatch.Code, recPatch.Body.String())
	}

	// 3. Verify Org overview & OIDC providers
	for _, ep := range []string{"/api/v1/org/overview", "/api/v1/auth/oidc/providers", "/api/v1/calendars"} {
		r := httptest.NewRequest(http.MethodGet, ep, nil)
		r.Header.Set("Authorization", "Bearer "+adminTok)
		w := httptest.NewRecorder()
		srv.Handler().ServeHTTP(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("GET %s failed: status=%d body=%s", ep, w.Code, w.Body.String())
		}
	}

	// 4. Verify China Work Calendar Simulation across National Day Holiday + Saturday MAKEUP_WORKDAY (2026-10-10)
	// Start 2026-09-30 16:00+08:00 (08:00Z), add 18 hours (1080 min):
	//   - Sep 30 (Wed): 2h (16:00-18:00) -> 16h left
	//   - Oct 01..07: Holiday / Weekend skipped -> 0h
	//   - Oct 08 (Thu): 7.5h -> 8.5h left
	//   - Oct 09 (Fri): 7.5h -> 1h left
	//   - Oct 10 (Sat MAKEUP_WORKDAY): 09:00-10:00 -> Target 2026-10-10 10:00+08:00 == 2026-10-10T02:00:00Z!
	simBody := []byte(`{"scheduleId":1301,"startUtc":"2026-09-30T08:00:00Z","workMinutes":1080,"displayTimezone":"Asia/Shanghai"}`)
	reqSim := httptest.NewRequest(http.MethodPost, "/api/v1/calendars/simulate", bytes.NewReader(simBody))
	reqSim.Header.Set("Authorization", "Bearer "+adminTok)
	reqSim.Header.Set("Content-Type", "application/json")
	recSim := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recSim, reqSim)
	if recSim.Code != http.StatusOK || !strings.Contains(recSim.Body.String(), `"2026-10-10T02:00:00Z"`) {
		t.Fatalf("expected China holiday + MAKEUP_WORKDAY target 2026-10-10T02:00:00Z, got status=%d body=%s", recSim.Code, recSim.Body.String())
	}

	// 5. Verify ScopeWeaver 5-Layer Funnel across all 4 personas
	runPreview := func(tok, action string) (bool, int, string) {
		b, _ := json.Marshal(map[string]any{"action": action, "limit": 20})
		r := httptest.NewRequest(http.MethodPost, "/api/v1/iam/scope-preview", bytes.NewReader(b))
		r.Header.Set("Authorization", "Bearer "+tok)
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		srv.Handler().ServeHTTP(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("scope-preview failed: status=%d body=%s", w.Code, w.Body.String())
		}
		var out struct {
			Allowed bool `json:"allowed"`
			Records []struct {
				RecordNo     string `json:"recordNo"`
				OwnerPhone   string `json:"ownerPhone"`
				InternalCost string `json:"internalCost"`
			} `json:"records"`
		}
		_ = json.Unmarshal(w.Body.Bytes(), &out)
		return out.Allowed, len(out.Records), w.Body.String()
	}

	// admin sees all 4 tenant #1001 records (NOT tenant #2002!)
	if ok, cnt, raw := runPreview(adminTok, "read"); !ok || cnt != 4 || strings.Contains(raw, "SUB-SG-001") {
		t.Fatalf("admin preview unexpected: ok=%v cnt=%d raw=%s", ok, cnt, raw)
	}
	// ops_east sees 2 records: OPS-SH-001 (ORG_SUBTREE + SG) + OPS-SG-003 (L3 ticket_participant WATCHLIST)
	if ok, cnt, raw := runPreview(opsTok, "read"); !ok || cnt != 2 || !strings.Contains(raw, "OPS-SG-003") {
		t.Fatalf("ops_east preview unexpected: ok=%v cnt=%d raw=%s", ok, cnt, raw)
	}
	// auditor_bj sees 2 CN-NORTH records (OPS-BJ-002, OPS-BJ-004) with masked phones, and is DENIED on write!
	if ok, cnt, raw := runPreview(auditorTok, "read"); !ok || cnt != 2 || !strings.Contains(raw, "139****4321") {
		t.Fatalf("auditor_bj read preview unexpected: ok=%v cnt=%d raw=%s", ok, cnt, raw)
	}
	if ok, _, _ := runPreview(auditorTok, "write"); ok {
		t.Fatal("expected auditor_bj write to be denied by Casbin L1")
	}
	// sub_admin (tenant #2002) sees ONLY SUB-SG-001 (L0 hard isolation!)
	if ok, cnt, raw := runPreview(subTok, "read"); !ok || cnt != 1 || !strings.Contains(raw, "SUB-SG-001") {
		t.Fatalf("sub_admin L0 isolation unexpected: ok=%v cnt=%d raw=%s", ok, cnt, raw)
	}
}
