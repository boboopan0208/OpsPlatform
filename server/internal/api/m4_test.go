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

func setupM4Server(t *testing.T) (*api.Server, func()) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "m4_api_test.db")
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
		api.SeedM4CatalogAndWorkflowData, // idempotency verification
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

	srv := api.NewServerWithRegistry("v0.5.0-beta", scoped, reg, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<html>OpsPlatform M4</html>")},
	})
	return srv, func() { _ = scoped.Close() }
}

func TestM4CatalogDynamicQuestionnaireWorkflowDesignerAndGojaSandboxEndToEnd(t *testing.T) {
	srv, cleanup := setupM4Server(t)
	defer cleanup()

	adminTok := loginAs(t, srv, "demo", "admin", "Admin@2026")

	// 1. List 4 seeded DWPC Service Catalog items
	reqCat := httptest.NewRequest(http.MethodGet, "/api/v1/catalog/items", nil)
	reqCat.Header.Set("Authorization", "Bearer "+adminTok)
	recCat := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recCat, reqCat)
	if recCat.Code != http.StatusOK || !strings.Contains(recCat.Body.String(), "CAT_DB_SCALE") {
		t.Fatalf("list catalog items failed: status=%d body=%s", recCat.Code, recCat.Body.String())
	}

	// 2. Submit Dynamic Questionnaire for Bastion Access (CAT_ACCESS_BASTION -> 7104)
	subBody := []byte(`{"catalogItemId":"7104","answers":{"summary":"排查华东支付日志","duration_hours":"4"}}`)
	reqSub := httptest.NewRequest(http.MethodPost, "/api/v1/catalog/requests", bytes.NewReader(subBody))
	reqSub.Header.Set("Authorization", "Bearer "+adminTok)
	reqSub.Header.Set("Content-Type", "application/json")
	recSub := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recSub, reqSub)
	if recSub.Code != http.StatusOK {
		t.Fatalf("submit catalog request failed: status=%d body=%s", recSub.Code, recSub.Body.String())
	}
	var subOut struct {
		Result struct {
			Request struct {
				WorkflowInstanceID string `json:"workflowInstanceId"`
			} `json:"request"`
			WorkflowInstance struct {
				Tasks []struct {
					ID     string `json:"id"`
					Status string `json:"status"`
				} `json:"tasks"`
			} `json:"workflowInstance"`
		} `json:"result"`
	}
	_ = json.Unmarshal(recSub.Body.Bytes(), &subOut)
	if subOut.Result.Request.WorkflowInstanceID == "" || len(subOut.Result.WorkflowInstance.Tasks) == 0 {
		t.Fatalf("expected running workflow instance with pending tasks, got %s", recSub.Body.String())
	}

	// 3. Approve OR-sign task -> Goja Webhook runs synchronously -> Instance reaches COMPLETED!
	taskID := subOut.Result.WorkflowInstance.Tasks[0].ID
	reqAct := httptest.NewRequest(http.MethodPost, "/api/v1/workflows/tasks/"+taskID+"/action", bytes.NewReader([]byte(`{"action":"APPROVE","comment":"同意临时只读授权"}`)))
	reqAct.Header.Set("Authorization", "Bearer "+adminTok)
	reqAct.Header.Set("Content-Type", "application/json")
	recAct := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recAct, reqAct)
	if recAct.Code != http.StatusOK || !strings.Contains(recAct.Body.String(), `"state":"COMPLETED"`) {
		t.Fatalf("expected COMPLETED after OR-sign approval + sync goja connector, got status=%d body=%s", recAct.Code, recAct.Body.String())
	}

	// 4. Test Goja 200ms Sandbox endpoint: normal transform + infinite loop circuit breaker!
	reqSbOK := httptest.NewRequest(http.MethodPost, "/api/v1/workflows/sandbox/test", bytes.NewReader([]byte(`{"script":"return { ok: true, msg: input.a };","input":{"a":"hello"},"timeoutMs":100}`)))
	reqSbOK.Header.Set("Authorization", "Bearer "+adminTok)
	reqSbOK.Header.Set("Content-Type", "application/json")
	recSbOK := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recSbOK, reqSbOK)
	if recSbOK.Code != http.StatusOK || !strings.Contains(recSbOK.Body.String(), `"timedOut":false`) {
		t.Fatalf("goja sandbox normal test failed: status=%d body=%s", recSbOK.Code, recSbOK.Body.String())
	}

	reqSbLoop := httptest.NewRequest(http.MethodPost, "/api/v1/workflows/sandbox/test", bytes.NewReader([]byte(`{"script":"while(true){}","timeoutMs":50}`)))
	reqSbLoop.Header.Set("Authorization", "Bearer "+adminTok)
	reqSbLoop.Header.Set("Content-Type", "application/json")
	recSbLoop := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recSbLoop, reqSbLoop)
	if recSbLoop.Code != http.StatusOK || !strings.Contains(recSbLoop.Body.String(), `"timedOut":true`) {
		t.Fatalf("expected goja 200ms circuit breaker timedOut=true, got status=%d body=%s", recSbLoop.Code, recSbLoop.Body.String())
	}

	// 5. Publish new immutable workflow definition version via Designer API
	pubBody := []byte(`{
		"defKey":"itsm.access_provisioning",
		"name":{"zh-CN":"堡垒机极速流 v2","en-US":"Bastion Flow v2"},
		"dag":{
			"nodes":[
				{"id":"start","type":"START","label":{"zh-CN":"开始","en-US":"Start"}},
				{"id":"end","type":"END","label":{"zh-CN":"结束","en-US":"End"}}
			],
			"edges":[{"id":"e1","source":"start","target":"end"}]
		},
		"uiLayout":{"direction":"LR","positions":{"start":{"x":0,"y":0},"end":{"x":250,"y":0}}}
	}`)
	reqPub := httptest.NewRequest(http.MethodPost, "/api/v1/workflows/definitions", bytes.NewReader(pubBody))
	reqPub.Header.Set("Authorization", "Bearer "+adminTok)
	reqPub.Header.Set("Content-Type", "application/json")
	recPub := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recPub, reqPub)
	if recPub.Code != http.StatusOK || !strings.Contains(recPub.Body.String(), `"version":2`) {
		t.Fatalf("publish immutable workflow v2 failed: status=%d body=%s", recPub.Code, recPub.Body.String())
	}
}
