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

func setupM5Server(t *testing.T) (*api.Server, func()) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "m5_api_test.db")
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
	ctx := context.Background()
	for _, fn := range []func(context.Context, *dialect.ScopedDB) error{
		api.SeedM1DemoData,
		api.SeedM2CMDBData,
		api.SeedM3IncidentAndSLAData,
		api.SeedM4CatalogAndWorkflowData,
		api.SeedM5ChangeAndAIData,
		api.SeedM5ChangeAndAIData, // verify idempotency
	} {
		if err := fn(ctx, scoped); err != nil {
			_ = scoped.Close()
			t.Fatalf("seed failed: %v", err)
		}
	}

	schemasDir := filepath.Join("..", "..", "..", "schemas", "v1")
	bundlesDir := filepath.Join("..", "..", "..", "bundles")
	linter, _ := metadata.NewLinter(os.DirFS(schemasDir))
	bundles, _ := linter.LoadAndLint(os.DirFS(bundlesDir))
	reg := metadata.NewRegistry(linter, os.DirFS(bundlesDir), bundles)

	srv := api.NewServerWithRegistry("v0.8.0-rc", scoped, reg, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<html>OpsPlatform M5</html>")},
	})
	return srv, func() { _ = scoped.Close() }
}

func TestM5ChangeStagingCommitAIGatewayMCPTopologyRCAAndFiveGateVibecoding(t *testing.T) {
	srv, cleanup := setupM5Server(t)
	defer cleanup()

	adminTok := loginAs(t, srv, "demo", "admin", "Admin@2026")
	endUserTok := loginAs(t, srv, "demo", "employee_li", "User@2026")

	// 1. Configurable Change Category Policies (STANDARD / NORMAL / EMERGENCY)
	reqPol := httptest.NewRequest(http.MethodGet, "/api/v1/changes/policies", nil)
	reqPol.Header.Set("Authorization", "Bearer "+adminTok)
	recPol := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recPol, reqPol)
	if recPol.Code != http.StatusOK || !strings.Contains(recPol.Body.String(), "EMERGENCY") {
		t.Fatalf("list change policies failed: %d %s", recPol.Code, recPol.Body.String())
	}

	// End User MUST be denied (403) from Change Management & Vibecoding
	reqEUC := httptest.NewRequest(http.MethodGet, "/api/v1/changes", nil)
	reqEUC.Header.Set("Authorization", "Bearer "+endUserTok)
	recEUC := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recEUC, reqEUC)
	if recEUC.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for End User accessing /api/v1/changes, got %d", recEUC.Code)
	}

	// 2. Create STANDARD Change, stage CI 3210 attribute edit, verify CMDB NOT mutated until CLOSED!
	reqNewChg := httptest.NewRequest(http.MethodPost, "/api/v1/changes", bytes.NewReader([]byte(`{
		"title":"标准变更：更新主机标签",
		"category":"STANDARD",
		"implementationPlan":"更新扩展字段",
		"rollbackPlan":"恢复原标签"
	}`)))
	reqNewChg.Header.Set("Authorization", "Bearer "+adminTok)
	reqNewChg.Header.Set("Content-Type", "application/json")
	recNewChg := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recNewChg, reqNewChg)
	if recNewChg.Code != http.StatusOK {
		t.Fatalf("create change failed: %d %s", recNewChg.Code, recNewChg.Body.String())
	}
	var chgOut struct {
		Detail struct {
			Change struct {
				ID string `json:"id"`
			} `json:"change"`
		} `json:"detail"`
	}
	_ = json.Unmarshal(recNewChg.Body.Bytes(), &chgOut)
	chgID := chgOut.Detail.Change.ID

	// Stage CI 3210 attribute edit into chg_ci_attr_staging
	reqStage := httptest.NewRequest(http.MethodPost, "/api/v1/changes/"+chgID+"/stage-ci", bytes.NewReader([]byte(`{
		"ciId":3210,
		"patch":{"customFields":{"staged_marker":"COMMITTED_BY_M5_TEST"}}
	}`)))
	reqStage.Header.Set("Authorization", "Bearer "+adminTok)
	reqStage.Header.Set("Content-Type", "application/json")
	recStage := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recStage, reqStage)
	if recStage.Code != http.StatusOK || !strings.Contains(recStage.Body.String(), `"status":"STAGED"`) {
		t.Fatalf("stage CI attributes failed: %d %s", recStage.Code, recStage.Body.String())
	}

	// Regression check: GET /api/v1/changes/{id} MUST serialize empty slices as [] (never JSON null!)
	reqDet := httptest.NewRequest(http.MethodGet, "/api/v1/changes/"+chgID, nil)
	reqDet.Header.Set("Authorization", "Bearer "+adminTok)
	recDet := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recDet, reqDet)
	if recDet.Code != http.StatusOK || strings.Contains(recDet.Body.String(), `"conflicts":null`) || strings.Contains(recDet.Body.String(), `"stagedCis":null`) || strings.Contains(recDet.Body.String(), `"impactedServices":null`) {
		t.Fatalf("change detail must never emit null slices: %d %s", recDet.Code, recDet.Body.String())
	}

	// 2b. Batch associate multiple CIs, add Work Note, and Save Existing Change as Personal & Public Templates!
	reqBatch := httptest.NewRequest(http.MethodPost, "/api/v1/changes/"+chgID+"/stage-cis", bytes.NewReader([]byte(`{"ciIds":[3206,3209]}`)))
	reqBatch.Header.Set("Authorization", "Bearer "+adminTok)
	reqBatch.Header.Set("Content-Type", "application/json")
	recBatch := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recBatch, reqBatch)
	if recBatch.Code != http.StatusOK || !strings.Contains(recBatch.Body.String(), "DB-PG-CORE") || !strings.Contains(recBatch.Body.String(), "K8S-SH-PROD-01") {
		t.Fatalf("batch stage CIs failed: %d %s", recBatch.Code, recBatch.Body.String())
	}

	reqSaveTpl := httptest.NewRequest(http.MethodPost, "/api/v1/changes/"+chgID+"/save-template", bytes.NewReader([]byte(`{"name":"API 个人保存模板","scope":"PERSONAL"}`)))
	reqSaveTpl.Header.Set("Authorization", "Bearer "+adminTok)
	reqSaveTpl.Header.Set("Content-Type", "application/json")
	recSaveTpl := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recSaveTpl, reqSaveTpl)
	if recSaveTpl.Code != http.StatusOK || !strings.Contains(recSaveTpl.Body.String(), `"scope":"PERSONAL"`) {
		t.Fatalf("save change as template failed: %d %s", recSaveTpl.Code, recSaveTpl.Body.String())
	}

	reqListTpl := httptest.NewRequest(http.MethodGet, "/api/v1/changes/templates", nil)
	reqListTpl.Header.Set("Authorization", "Bearer "+adminTok)
	recListTpl := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recListTpl, reqListTpl)
	if recListTpl.Code != http.StatusOK || !strings.Contains(recListTpl.Body.String(), "API 个人保存模板") {
		t.Fatalf("list change templates failed: %d %s", recListTpl.Code, recListTpl.Body.String())
	}

	// Check production CMDB topology BEFORE closing change -> MUST NOT contain COMMITTED_BY_M5_TEST!
	reqTopoBefore := httptest.NewRequest(http.MethodGet, "/api/v1/cmdb/topology", nil)
	reqTopoBefore.Header.Set("Authorization", "Bearer "+adminTok)
	recTopoBefore := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recTopoBefore, reqTopoBefore)
	if strings.Contains(recTopoBefore.Body.String(), "COMMITTED_BY_M5_TEST") {
		t.Fatal("PRODUCTION CMDB MUTATED BEFORE CHANGE COMPLETED!")
	}

	// Submit workflow -> SCHEDULED -> IMPLEMENTING -> CLOSED (commits staged CI to CMDB!)
	for _, step := range []struct {
		path string
		body string
	}{
		{"/api/v1/changes/" + chgID + "/submit-workflow", `{}`},
		{"/api/v1/changes/" + chgID + "/transition", `{"targetState":"IMPLEMENTING"}`},
		{"/api/v1/changes/" + chgID + "/transition", `{"targetState":"CLOSED","note":"验证通过"}`},
	} {
		req := httptest.NewRequest(http.MethodPost, step.path, bytes.NewReader([]byte(step.body)))
		req.Header.Set("Authorization", "Bearer "+adminTok)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusOK {
			t.Fatalf("step %s failed: %d %s", step.path, rec.Code, rec.Body.String())
		}
	}

	// Check production CMDB topology AFTER closing change -> MUST NOW contain COMMITTED_BY_M5_TEST!
	reqTopoAfter := httptest.NewRequest(http.MethodGet, "/api/v1/cmdb/topology", nil)
	reqTopoAfter.Header.Set("Authorization", "Bearer "+adminTok)
	recTopoAfter := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recTopoAfter, reqTopoAfter)
	if !strings.Contains(recTopoAfter.Body.String(), "COMMITTED_BY_M5_TEST") {
		t.Fatalf("expected production CMDB updated after change CLOSED, got %s", recTopoAfter.Body.String())
	}

	// 3. AI Gateway PII Redaction + MCP L2 HITL + Two-Stage Topology RCA
	reqComp := httptest.NewRequest(http.MethodPost, "/api/v1/ai/gateway/complete", bytes.NewReader([]byte(`{
		"tier":"REASONING","prompt":"用户手机 13800138000 反馈支付超时","locale":"zh-CN"
	}`)))
	reqComp.Header.Set("Authorization", "Bearer "+adminTok)
	reqComp.Header.Set("Content-Type", "application/json")
	recComp := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recComp, reqComp)
	if recComp.Code != http.StatusOK || !strings.Contains(recComp.Body.String(), "[PHONE_1]") {
		t.Fatalf("AI gateway PII completion failed: %d %s", recComp.Code, recComp.Body.String())
	}

	reqMCP := httptest.NewRequest(http.MethodPost, "/api/v1/ai/mcp/invoke", bytes.NewReader([]byte(`{
		"toolName":"change.create_emergency_draft","args":{"title":"MCP HITL Test","ciId":3210}
	}`)))
	reqMCP.Header.Set("Authorization", "Bearer "+adminTok)
	reqMCP.Header.Set("Content-Type", "application/json")
	recMCP := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recMCP, reqMCP)
	if recMCP.Code != http.StatusOK || !strings.Contains(recMCP.Body.String(), "AWAITING_HITL_APPROVAL") {
		t.Fatalf("MCP L2 HITL gate failed: %d %s", recMCP.Code, recMCP.Body.String())
	}

	reqRCA := httptest.NewRequest(http.MethodPost, "/api/v1/ai/rca/topology", bytes.NewReader([]byte(`{"ciId":3201,"locale":"zh-CN"}`)))
	reqRCA.Header.Set("Authorization", "Bearer "+adminTok)
	reqRCA.Header.Set("Content-Type", "application/json")
	recRCA := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recRCA, reqRCA)
	if recRCA.Code != http.StatusOK || !strings.Contains(recRCA.Body.String(), `"passed":true`) {
		t.Fatalf("Topology RCA failed: %d %s", recRCA.Code, recRCA.Body.String())
	}

	// 4. Five-Gate Vibecoding Generate (with self-heal) + Hot-Switch Publish
	reqVibe := httptest.NewRequest(http.MethodPost, "/api/v1/vibecoding/generate", bytes.NewReader([]byte(`{
		"prompt":"SSL 证书到期自动巡检与续签","simulateSelfHeal":true
	}`)))
	reqVibe.Header.Set("Authorization", "Bearer "+adminTok)
	reqVibe.Header.Set("Content-Type", "application/json")
	recVibe := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recVibe, reqVibe)
	if recVibe.Code != http.StatusOK || !strings.Contains(recVibe.Body.String(), `"healingRounds":1`) {
		t.Fatalf("Vibecoding 5-gate generate failed: %d %s", recVibe.Code, recVibe.Body.String())
	}
	var vibeOut struct {
		Session struct {
			ID string `json:"id"`
		} `json:"session"`
	}
	_ = json.Unmarshal(recVibe.Body.Bytes(), &vibeOut)

	reqPubVibe := httptest.NewRequest(http.MethodPost, "/api/v1/vibecoding/sessions/"+vibeOut.Session.ID+"/publish", nil)
	reqPubVibe.Header.Set("Authorization", "Bearer "+adminTok)
	recPubVibe := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recPubVibe, reqPubVibe)
	if recPubVibe.Code != http.StatusOK || !strings.Contains(recPubVibe.Body.String(), `"status":"PUBLISHED"`) {
		t.Fatalf("Vibecoding Gate 5 publish failed: %d %s", recPubVibe.Code, recPubVibe.Body.String())
	}
}
