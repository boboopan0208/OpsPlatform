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

func setupM3Server(t *testing.T) (*api.Server, func()) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "m3_api_test.db")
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
	if err := api.SeedM3IncidentAndSLAData(context.Background(), scoped); err != nil {
		_ = scoped.Close()
		t.Fatalf("SeedM3IncidentAndSLAData failed: %v", err)
	}
	// Idempotency check
	if err := api.SeedM3IncidentAndSLAData(context.Background(), scoped); err != nil {
		_ = scoped.Close()
		t.Fatalf("second SeedM3IncidentAndSLAData failed: %v", err)
	}

	schemasDir := filepath.Join("..", "..", "..", "schemas", "v1")
	bundlesDir := filepath.Join("..", "..", "..", "bundles")
	linter, _ := metadata.NewLinter(os.DirFS(schemasDir))
	bundles, _ := linter.LoadAndLint(os.DirFS(bundlesDir))
	reg := metadata.NewRegistry(linter, os.DirFS(bundlesDir), bundles)

	srv := api.NewServerWithRegistry("v0.4.0-beta", scoped, reg, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<html>OpsPlatform</html>")},
	})
	return srv, func() { _ = scoped.Close() }
}

func TestM3IncidentWorkbenchSLATimerVersionAndReloadEndToEnd(t *testing.T) {
	srv, cleanup := setupM3Server(t)
	defer cleanup()

	adminTok := loginAs(t, srv, "demo", "admin", "Admin@2026")
	subTok := loginAs(t, srv, "subsidiary", "sub_admin", "Sub@2026")

	// 1. Dynamic Bundle Hot-Reload
	reqReload := httptest.NewRequest(http.MethodPost, "/api/v1/system/bundles/reload", nil)
	reqReload.Header.Set("Authorization", "Bearer "+adminTok)
	recReload := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recReload, reqReload)
	if recReload.Code != http.StatusOK || !strings.Contains(recReload.Body.String(), `"totalBundles":3`) {
		t.Fatalf("bundle reload failed: status=%d body=%s", recReload.Code, recReload.Body.String())
	}

	// 2. List Incidents (Tenant #1001 sees 3, Tenant #2002 sees 1 — L0 isolation!)
	reqList := httptest.NewRequest(http.MethodGet, "/api/v1/incidents", nil)
	reqList.Header.Set("Authorization", "Bearer "+adminTok)
	recList := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recList, reqList)
	var listOut struct {
		Total int `json:"total"`
		Items []struct {
			ID       int64  `json:"id"`
			TicketNo string `json:"ticketNo"`
			State    string `json:"state"`
		} `json:"items"`
	}
	_ = json.Unmarshal(recList.Body.Bytes(), &listOut)
	if recList.Code != http.StatusOK || listOut.Total != 3 {
		t.Fatalf("expected 3 seeded incidents in tenant 1001, got status=%d total=%d", recList.Code, listOut.Total)
	}

	reqSubList := httptest.NewRequest(http.MethodGet, "/api/v1/incidents", nil)
	reqSubList.Header.Set("Authorization", "Bearer "+subTok)
	recSubList := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recSubList, reqSubList)
	if recSubList.Code != http.StatusOK || !strings.Contains(recSubList.Body.String(), `"total":1`) {
		t.Fatalf("expected 1 isolated incident in tenant 2002, got status=%d body=%s", recSubList.Code, recSubList.Body.String())
	}

	// 3. Create Incident linked to DB-PG-CORE (3206) -> Inline escalate Priority -> Pause -> Resume -> Dispatch Triggers
	createBody := []byte(`{"title":"Payment Gateway 502 Spike","description":"Upstream DB slow","priority":"P2","primaryCiId":3206}`)
	reqCreate := httptest.NewRequest(http.MethodPost, "/api/v1/incidents", bytes.NewReader(createBody))
	reqCreate.Header.Set("Authorization", "Bearer "+adminTok)
	reqCreate.Header.Set("Content-Type", "application/json")
	recCreate := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recCreate, reqCreate)
	if recCreate.Code != http.StatusOK {
		t.Fatalf("create incident failed: status=%d body=%s", recCreate.Code, recCreate.Body.String())
	}
	var created struct {
		Detail struct {
			Incident struct {
				ID int64 `json:"id"`
			} `json:"incident"`
			LinkedCI struct {
				CICode              string `json:"ciCode"`
				UpstreamImpactedCnt int    `json:"upstreamImpactedCount"`
			} `json:"linkedCi"`
		} `json:"detail"`
	}
	_ = json.Unmarshal(recCreate.Body.Bytes(), &created)
	if created.Detail.LinkedCI.CICode != "DB-PG-CORE" || created.Detail.LinkedCI.UpstreamImpactedCnt < 4 {
		t.Fatalf("expected linked CMDB CI impact on DB-PG-CORE, got %+v", created.Detail.LinkedCI)
	}

	// Inline edit priority P2 -> P1
	idStr := strconvFormatInt(created.Detail.Incident.ID)
	reqPatch := httptest.NewRequest(http.MethodPatch, "/api/v1/incidents/"+idStr, bytes.NewReader([]byte(`{"priority":"P1"}`)))
	reqPatch.Header.Set("Authorization", "Bearer "+adminTok)
	reqPatch.Header.Set("Content-Type", "application/json")
	recPatch := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recPatch, reqPatch)
	if recPatch.Code != http.StatusOK || !strings.Contains(recPatch.Body.String(), `"timerVersion":2`) {
		t.Fatalf("expected inline P1 escalation timerVersion=2, got status=%d body=%s", recPatch.Code, recPatch.Body.String())
	}

	// Transition to PENDING (SLA PAUSED, timerVersion=3)
	reqTrans := httptest.NewRequest(http.MethodPost, "/api/v1/incidents/"+idStr+"/transition", bytes.NewReader([]byte(`{"targetState":"PENDING","note":"Waiting DBA"}`)))
	reqTrans.Header.Set("Authorization", "Bearer "+adminTok)
	reqTrans.Header.Set("Content-Type", "application/json")
	recTrans := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recTrans, reqTrans)
	if recTrans.Code != http.StatusOK || !strings.Contains(recTrans.Body.String(), `"status":"PAUSED"`) {
		t.Fatalf("expected SLA PAUSED on PENDING transition, got status=%d body=%s", recTrans.Code, recTrans.Body.String())
	}

	// Add internal work note
	reqAct := httptest.NewRequest(http.MethodPost, "/api/v1/incidents/"+idStr+"/activities", bytes.NewReader([]byte(`{"visibility":"INTERNAL","content":"Checking lock waits"}`)))
	reqAct.Header.Set("Authorization", "Bearer "+adminTok)
	reqAct.Header.Set("Content-Type", "application/json")
	recAct := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recAct, reqAct)
	if recAct.Code != http.StatusOK {
		t.Fatalf("add activity failed: status=%d body=%s", recAct.Code, recAct.Body.String())
	}

	// Dispatch due triggers with simulated advance -> obsolete triggers discarded in O(1)
	reqDisp := httptest.NewRequest(http.MethodPost, "/api/v1/sla/dispatch", bytes.NewReader([]byte(`{"simulateAdvanceMinutes":10000}`)))
	reqDisp.Header.Set("Authorization", "Bearer "+adminTok)
	reqDisp.Header.Set("Content-Type", "application/json")
	recDisp := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recDisp, reqDisp)
	if recDisp.Code != http.StatusOK || !strings.Contains(recDisp.Body.String(), `"obsoleteCount"`) {
		t.Fatalf("dispatch SLA triggers failed: status=%d body=%s", recDisp.Code, recDisp.Body.String())
	}
}

func strconvFormatInt(v int64) string {
	b, _ := json.Marshal(v)
	return string(b)
}
