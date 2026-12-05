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

func setupM2Server(t *testing.T) (*api.Server, func()) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "m2_api_test.db")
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
	if err := api.SeedM2CMDBData(context.Background(), scoped); err != nil {
		_ = scoped.Close()
		t.Fatalf("SeedM2CMDBData failed: %v", err)
	}
	// Verify M2 seed idempotency
	if err := api.SeedM2CMDBData(context.Background(), scoped); err != nil {
		_ = scoped.Close()
		t.Fatalf("second SeedM2CMDBData failed: %v", err)
	}

	schemasDir := filepath.Join("..", "..", "..", "schemas", "v1")
	bundlesDir := filepath.Join("..", "..", "..", "bundles")
	linter, _ := metadata.NewLinter(os.DirFS(schemasDir))
	bundles, _ := linter.LoadAndLint(os.DirFS(bundlesDir))

	srv := api.NewServer("v0.3.0-beta", scoped, bundles, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<html>OpsPlatform</html>")},
	})
	return srv, func() { _ = scoped.Close() }
}

func TestM2CMDBTopologyImpactAndConstraintsEndToEnd(t *testing.T) {
	srv, cleanup := setupM2Server(t)
	defer cleanup()

	adminTok := loginAs(t, srv, "demo", "admin", "Admin@2026")
	auditorTok := loginAs(t, srv, "demo", "auditor_bj", "Audit@2026")
	subTok := loginAs(t, srv, "subsidiary", "sub_admin", "Sub@2026")

	// 1. Verify classes, rel-classes, CIs, and topology graph
	for _, ep := range []string{"/api/v1/cmdb/classes", "/api/v1/cmdb/rel-classes", "/api/v1/cmdb/cis", "/api/v1/cmdb/topology"} {
		r := httptest.NewRequest(http.MethodGet, ep, nil)
		r.Header.Set("Authorization", "Bearer "+adminTok)
		w := httptest.NewRecorder()
		srv.Handler().ServeHTTP(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("GET %s failed: status=%d body=%s", ep, w.Code, w.Body.String())
		}
	}

	// 2. Verify impact analysis on VM-SH-DB-01 (3210): MUST impact DB-PG-CORE, MQ-KAFKA-01, APP-PAY-GW, APP-ORDER-API, SVC-PAYMENT, SVC-ORDER (6 nodes!)
	reqImp := httptest.NewRequest(http.MethodGet, "/api/v1/cmdb/impact/3210?maxHops=5", nil)
	reqImp.Header.Set("Authorization", "Bearer "+adminTok)
	recImp := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recImp, reqImp)
	if recImp.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/cmdb/impact/3210 failed: status=%d body=%s", recImp.Code, recImp.Body.String())
	}
	if !strings.Contains(recImp.Body.String(), "SVC-PAYMENT") || !strings.Contains(recImp.Body.String(), "SVC-ORDER") {
		t.Fatalf("expected VM-SH-DB-01 impact to reach SVC-PAYMENT and SVC-ORDER, got: %s", recImp.Body.String())
	}

	// 3. Verify cycle rejection via POST /api/v1/cmdb/relations (VM-SH-DB-01 3210 DEPENDS_ON SVC-PAYMENT 3201)
	cycleBody := []byte(`{"relKey":"DEPENDS_ON","sourceCiId":3210,"targetCiId":3201}`)
	reqCycle := httptest.NewRequest(http.MethodPost, "/api/v1/cmdb/relations", bytes.NewReader(cycleBody))
	reqCycle.Header.Set("Authorization", "Bearer "+adminTok)
	reqCycle.Header.Set("Content-Type", "application/json")
	recCycle := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recCycle, reqCycle)
	if recCycle.Code != http.StatusConflict {
		t.Fatalf("expected 409 Conflict for cycle creation, got status=%d body=%s", recCycle.Code, recCycle.Body.String())
	}

	// 4. Verify Casbin L1 denies auditor_bj from creating CI
	ciBody := []byte(`{"ciCode":"VM-TEST-99","classKey":"VirtualMachine","name":{"zh-CN":"测试机","en-US":"Test VM"},"customFields":{"cpu_cores":8}}`)
	reqDeny := httptest.NewRequest(http.MethodPost, "/api/v1/cmdb/cis", bytes.NewReader(ciBody))
	reqDeny.Header.Set("Authorization", "Bearer "+auditorTok)
	reqDeny.Header.Set("Content-Type", "application/json")
	recDeny := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recDeny, reqDeny)
	if recDeny.Code != http.StatusForbidden {
		t.Fatalf("expected 403 Forbidden for auditor creating CI, got %d", recDeny.Code)
	}

	// 5. Verify admin creates hybrid CI cleanly
	reqCreate := httptest.NewRequest(http.MethodPost, "/api/v1/cmdb/cis", bytes.NewReader(ciBody))
	reqCreate.Header.Set("Authorization", "Bearer "+adminTok)
	reqCreate.Header.Set("Content-Type", "application/json")
	recCreate := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recCreate, reqCreate)
	if recCreate.Code != http.StatusOK || !strings.Contains(recCreate.Body.String(), "VM-TEST-99") {
		t.Fatalf("expected 200 creating VM-TEST-99, got status=%d body=%s", recCreate.Code, recCreate.Body.String())
	}

	// 6. Verify L0 tenant isolation on CMDB topology (subsidiary #2002 sees ONLY 2 nodes!)
	reqSub := httptest.NewRequest(http.MethodGet, "/api/v1/cmdb/topology", nil)
	reqSub.Header.Set("Authorization", "Bearer "+subTok)
	recSub := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recSub, reqSub)
	var subOut struct {
		Graph struct {
			Nodes []struct {
				CICode string `json:"ciCode"`
			} `json:"nodes"`
		} `json:"graph"`
	}
	_ = json.Unmarshal(recSub.Body.Bytes(), &subOut)
	if recSub.Code != http.StatusOK || len(subOut.Graph.Nodes) != 2 {
		t.Fatalf("expected tenant 2002 to see only 2 CIs, got status=%d len=%d", recSub.Code, len(subOut.Graph.Nodes))
	}

	// 7. Verify PATCH /api/v1/cmdb/classes/{classId}/icon updates iconKey in topology response
	patchIcon := []byte(`{"iconKey":"cloud_service"}`)
	reqIcon := httptest.NewRequest(http.MethodPatch, "/api/v1/cmdb/classes/3007/icon", bytes.NewReader(patchIcon))
	reqIcon.Header.Set("Authorization", "Bearer "+adminTok)
	reqIcon.Header.Set("Content-Type", "application/json")
	recIcon := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recIcon, reqIcon)
	if recIcon.Code != http.StatusOK || !strings.Contains(recIcon.Body.String(), `"iconKey":"cloud_service"`) {
		t.Fatalf("PATCH class icon failed: status=%d body=%s", recIcon.Code, recIcon.Body.String())
	}
}
