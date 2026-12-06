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

	// 1. List seeded DWPC Service Catalog items (End User vs Admin)
	endUserTok := loginAs(t, srv, "demo", "employee_li", "User@2026")
	reqCat := httptest.NewRequest(http.MethodGet, "/api/v1/catalog/items", nil)
	reqCat.Header.Set("Authorization", "Bearer "+endUserTok)
	recCat := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recCat, reqCat)
	if recCat.Code != http.StatusOK || !strings.Contains(recCat.Body.String(), "DWP_VPN_ACCESS") {
		t.Fatalf("list catalog items failed: status=%d body=%s", recCat.Code, recCat.Body.String())
	}

	// End User MUST be blocked (403) from Admin Catalog Configurator
	reqEUAdmin := httptest.NewRequest(http.MethodGet, "/api/v1/admin/catalog/items", nil)
	reqEUAdmin.Header.Set("Authorization", "Bearer "+endUserTok)
	recEUAdmin := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recEUAdmin, reqEUAdmin)
	if recEUAdmin.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for End User accessing admin catalog items, got %d", recEUAdmin.Code)
	}

	// Admin creates a new Catalog Item with richtext field & IT_ONLY visibility
	reqNewItem := httptest.NewRequest(http.MethodPost, "/api/v1/admin/catalog/items", bytes.NewReader([]byte(`{
		"name":{"zh-CN":"内部变更演练目录","en-US":"Internal Drill Catalog"},
		"category":"IT_SUPPORT","sectionGroup":"TRENDING","iconKey":"wrench",
		"workflowKey":"itsm.access_provisioning","visibilityScope":"IT_ONLY","enabled":true,
		"questions":[{"key":"detail_html","type":"richtext","label":{"zh-CN":"富文本详情","en-US":"Rich Detail"},"required":true}]
	}`)))
	reqNewItem.Header.Set("Authorization", "Bearer "+adminTok)
	reqNewItem.Header.Set("Content-Type", "application/json")
	recNewItem := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recNewItem, reqNewItem)
	if recNewItem.Code != http.StatusOK || !strings.Contains(recNewItem.Body.String(), `"richtext"`) {
		t.Fatalf("admin create catalog item failed: status=%d body=%s", recNewItem.Code, recNewItem.Body.String())
	}

	// 2. End User submits Dynamic Questionnaire (DWP_PASSWORD_RESET -> 7202)
	subBody := []byte(`{"catalogItemId":"7202","answers":{"account_type":"SSO","summary":"employee_li"}}`)
	reqSub := httptest.NewRequest(http.MethodPost, "/api/v1/catalog/requests", bytes.NewReader(subBody))
	reqSub.Header.Set("Authorization", "Bearer "+endUserTok)
	reqSub.Header.Set("Content-Type", "application/json")
	recSub := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recSub, reqSub)
	if recSub.Code != http.StatusOK || !strings.Contains(recSub.Body.String(), `"requesterEmail":"ming.li@apexglobal.cn"`) {
		t.Fatalf("submit catalog request auto-enrich failed: status=%d body=%s", recSub.Code, recSub.Body.String())
	}
	var subOut struct {
		Result struct {
			Request struct {
				ID                 string `json:"id"`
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

	// IT Engineer fetches auto-enriched request detail & posts public reply
	reqITDet := httptest.NewRequest(http.MethodGet, "/api/v1/catalog/requests/"+subOut.Result.Request.ID, nil)
	reqITDet.Header.Set("Authorization", "Bearer "+adminTok)
	recITDet := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recITDet, reqITDet)
	if recITDet.Code != http.StatusOK || !strings.Contains(recITDet.Body.String(), `"autoRoutingRule"`) {
		t.Fatalf("IT engineer get enriched request detail failed: status=%d body=%s", recITDet.Code, recITDet.Body.String())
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

	// 6. Test Third-Party Connector dry-run API endpoint
	reqConn := httptest.NewRequest(http.MethodPost, "/api/v1/workflows/connector/test", bytes.NewReader([]byte(`{
		"connectorType":"REST_HTTP",
		"httpMethod":"POST",
		"webhookUrl":"https://api.example.local/tickets/{{env}}",
		"authType":"BEARER",
		"authToken":"demo-token",
		"bodyTemplate":"{\"req\":\"{{requestNo}}\"}",
		"liveHttp":false,
		"gojaScript":"return { routed: true, url: input.resolvedUrl };",
		"context":{"env":"prod","requestNo":"REQ-2026-009"}
	}`)))
	reqConn.Header.Set("Authorization", "Bearer "+adminTok)
	reqConn.Header.Set("Content-Type", "application/json")
	recConn := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recConn, reqConn)
	if recConn.Code != http.StatusOK || !strings.Contains(recConn.Body.String(), `"routed":true`) {
		t.Fatalf("workflow connector test API failed: status=%d body=%s", recConn.Code, recConn.Body.String())
	}

	// 7. Test Catalog AI Polish API endpoint (accessible by REQUESTER End User)
	reqPolish := httptest.NewRequest(http.MethodPost, "/api/v1/catalog/ai-polish", bytes.NewReader([]byte(`{
		"catalogName":"新员工入职流程",
		"fieldLabel":"详细需求说明（富文本）",
		"fieldType":"richtext",
		"text":"<p>下周一入职，需要开通OA邮箱和VPN，电脑要MacBook</p>",
		"locale":"zh-CN"
	}`)))
	reqPolish.Header.Set("Authorization", "Bearer "+endUserTok)
	reqPolish.Header.Set("Content-Type", "application/json")
	recPolish := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recPolish, reqPolish)
	if recPolish.Code != http.StatusOK || !strings.Contains(recPolish.Body.String(), `"polishedText"`) || !strings.Contains(recPolish.Body.String(), "<ul>") {
		t.Fatalf("catalog AI polish API failed: status=%d body=%s", recPolish.Code, recPolish.Body.String())
	}

	// 8. Test End-User Portal Theme/Banner Config & Date-Windowed Announcements
	// End User fetches /api/v1/portal/config: must see seeded active announcement (7301), must NOT see future announcement (7302)!
	reqPortal := httptest.NewRequest(http.MethodGet, "/api/v1/portal/config", nil)
	reqPortal.Header.Set("Authorization", "Bearer "+endUserTok)
	recPortal := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recPortal, reqPortal)
	if recPortal.Code != http.StatusOK || !strings.Contains(recPortal.Body.String(), "7301") || strings.Contains(recPortal.Body.String(), "7302") {
		t.Fatalf("portal config date-windowed announcements failed: status=%d body=%s", recPortal.Code, recPortal.Body.String())
	}

	// End User MUST be blocked (403) from customizing portal config
	reqEUPortalPut := httptest.NewRequest(http.MethodPut, "/api/v1/admin/portal/config", bytes.NewReader([]byte(`{"themePreset":"EMERALD_TECH","brandTitle":{"zh-CN":"Test","en-US":"Test"}}`)))
	reqEUPortalPut.Header.Set("Authorization", "Bearer "+endUserTok)
	reqEUPortalPut.Header.Set("Content-Type", "application/json")
	recEUPortalPut := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recEUPortalPut, reqEUPortalPut)
	if recEUPortalPut.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for End User updating portal config, got %d", recEUPortalPut.Code)
	}

	// Admin updates portal theme, brand title & custom banner image
	reqAdminPortalPut := httptest.NewRequest(http.MethodPut, "/api/v1/admin/portal/config", bytes.NewReader([]byte(`{
		"themePreset":"ROYAL_INDIGO",
		"headerBgColor":"#1e1b4b",
		"accentColor":"#6366f1",
		"pageBgColor":"#eef2ff",
		"brandTitle":{"zh-CN":"企业数字员工门户","en-US":"Enterprise Digital Portal"},
		"brandSubtitle":{"zh-CN":"定制化 IT 服务入口","en-US":"Custom IT Entry"},
		"searchPlaceholder":{"zh-CN":"搜索 IT 支持","en-US":"Search IT"},
		"bannerSlides":[{"id":"custom-1","title":{"zh-CN":"全新横幅","en-US":"New Banner"},"subtitle":{"zh-CN":"自定义横幅图","en-US":"Custom Image"},"imageUrl":"data:image/png;base64,iVBORw0KGgo=","overlayOpacity":40}]
	}`)))
	reqAdminPortalPut.Header.Set("Authorization", "Bearer "+adminTok)
	reqAdminPortalPut.Header.Set("Content-Type", "application/json")
	recAdminPortalPut := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recAdminPortalPut, reqAdminPortalPut)
	if recAdminPortalPut.Code != http.StatusOK || !strings.Contains(recAdminPortalPut.Body.String(), "ROYAL_INDIGO") {
		t.Fatalf("admin update portal config failed: status=%d body=%s", recAdminPortalPut.Code, recAdminPortalPut.Body.String())
	}

	// Admin lists ALL announcements (sees both 7301 ACTIVE and 7302 SCHEDULED) & creates a new one
	reqAnnList := httptest.NewRequest(http.MethodGet, "/api/v1/admin/portal/announcements", nil)
	reqAnnList.Header.Set("Authorization", "Bearer "+adminTok)
	recAnnList := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recAnnList, reqAnnList)
	if recAnnList.Code != http.StatusOK || !strings.Contains(recAnnList.Body.String(), "7302") {
		t.Fatalf("admin list announcements failed: status=%d body=%s", recAnnList.Code, recAnnList.Body.String())
	}
	reqAnnCreate := httptest.NewRequest(http.MethodPost, "/api/v1/admin/portal/announcements", bytes.NewReader([]byte(`{
		"title":{"zh-CN":"紧急系统升级通知","en-US":"Urgent Upgrade Notice"},
		"content":{"zh-CN":"今晚 23:00 进行例行维护","en-US":"Routine maintenance tonight"},
		"level":"URGENT","pinned":true,"startDateUtc":"2026-01-01","endDateUtc":"2027-12-31","enabled":true
	}`)))
	reqAnnCreate.Header.Set("Authorization", "Bearer "+adminTok)
	reqAnnCreate.Header.Set("Content-Type", "application/json")
	recAnnCreate := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recAnnCreate, reqAnnCreate)
	if recAnnCreate.Code != http.StatusOK || !strings.Contains(recAnnCreate.Body.String(), `"runtimeStatus":"ACTIVE"`) {
		t.Fatalf("admin create announcement failed: status=%d body=%s", recAnnCreate.Code, recAnnCreate.Body.String())
	}
}
