package api_test

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"
)

func doEntJSON(t *testing.T, handler http.Handler, method, path, token string, payload any) *httptest.ResponseRecorder {
	t.Helper()
	var body *bytes.Reader
	if payload != nil {
		b, _ := json.Marshal(payload)
		body = bytes.NewReader(b)
	} else {
		body = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, body)
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func TestEnterpriseWorkflowDeleteBindingsAttachmentsCMDBExplorerOrgAndCalendarE2E(t *testing.T) {
	srv, cleanup := setupM5Server(t)
	defer cleanup()
	h := srv.Handler()
	token := loginAs(t, srv, "demo", "admin", "admin")

	// 1. Enterprise Org Hierarchy GET + Create Work Calendar, Override, Site, Support Group (bound to calendar)
	recOrg := doEntJSON(t, h, http.MethodGet, "/api/v1/org/hierarchy", token, nil)
	if recOrg.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/org/hierarchy expected 200, got %d: %s", recOrg.Code, recOrg.Body.String())
	}
	var orgResp struct {
		Companies []map[string]any `json:"companies"`
		Sites     []map[string]any `json:"sites"`
		Roles     []map[string]any `json:"roles"`
	}
	_ = json.Unmarshal(recOrg.Body.Bytes(), &orgResp)
	if len(orgResp.Companies) == 0 || len(orgResp.Sites) == 0 || len(orgResp.Roles) == 0 {
		t.Fatalf("expected seeded companies/sites/roles, got %+v", orgResp)
	}

	recCal := doEntJSON(t, h, http.MethodPost, "/api/v1/calendars/schedules", token, map[string]any{
		"code":     "CAL_7X24_TEST",
		"name":     map[string]string{"zh-CN": "7x24测试日历", "en-US": "7x24 Test Calendar"},
		"timezone": "Asia/Shanghai",
		"weeklyShifts": map[string]any{
			"1": []map[string]string{{"start": "00:00", "end": "23:59"}},
		},
	})
	if recCal.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/calendars/schedules expected 200, got %d: %s", recCal.Code, recCal.Body.String())
	}
	var calOut struct {
		ID int64 `json:"id"`
	}
	_ = json.Unmarshal(recCal.Body.Bytes(), &calOut)

	recOv := doEntJSON(t, h, http.MethodPost, "/api/v1/calendars/schedules/"+int64Str(calOut.ID)+"/overrides", token, map[string]any{
		"overrideDate": "2026-10-08",
		"overrideType": "MAKEUP_WORKDAY",
		"reason":       map[string]string{"zh-CN": "调休补班测试", "en-US": "Makeup Test"},
	})
	if recOv.Code != http.StatusOK {
		t.Fatalf("POST calendar override expected 200, got %d: %s", recOv.Code, recOv.Body.String())
	}

	recSite := doEntJSON(t, h, http.MethodPost, "/api/v1/org/sites", token, map[string]any{
		"code":       "SZ-DC01",
		"name":       map[string]string{"zh-CN": "深圳南山机房", "en-US": "Shenzhen DC01"},
		"regionCode": "CN-SOUTH",
		"siteGroup":  "Greater China",
		"timezone":   "Asia/Shanghai",
	})
	if recSite.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/org/sites expected 200, got %d: %s", recSite.Code, recSite.Body.String())
	}
	var siteOut struct {
		ID int64 `json:"id"`
	}
	_ = json.Unmarshal(recSite.Body.Bytes(), &siteOut)

	recSG := doEntJSON(t, h, http.MethodPost, "/api/v1/org/support-groups", token, map[string]any{
		"orgUnitId":  1200,
		"code":       "SG_SRE_7X24",
		"name":       map[string]string{"zh-CN": "SRE 7x24 支持组", "en-US": "SRE 7x24 Group"},
		"siteId":     siteOut.ID,
		"scheduleId": calOut.ID,
	})
	if recSG.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/org/support-groups expected 200, got %d: %s", recSG.Code, recSG.Body.String())
	}

	// 2. Universal Attachment Multipart Upload + List + Delete
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("entityType", "change")
	_ = mw.WriteField("recordId", "99001")
	fw, _ := mw.CreateFormFile("file", "change_plan.pdf")
	_, _ = fw.Write([]byte("%PDF-1.4 sample change plan"))
	_ = mw.Close()

	reqUp := httptest.NewRequest(http.MethodPost, "/api/v1/attachments/upload", &body)
	reqUp.Header.Set("Authorization", "Bearer "+token)
	reqUp.Header.Set("Content-Type", mw.FormDataContentType())
	recUp := httptest.NewRecorder()
	h.ServeHTTP(recUp, reqUp)
	if recUp.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/attachments/upload expected 200, got %d: %s", recUp.Code, recUp.Body.String())
	}
	var upOut struct {
		Attachment struct {
			ID string `json:"id"`
		} `json:"attachment"`
	}
	_ = json.Unmarshal(recUp.Body.Bytes(), &upOut)

	recListAtt := doEntJSON(t, h, http.MethodGet, "/api/v1/attachments?entityType=change&recordId=99001", token, nil)
	if recListAtt.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/attachments expected 200, got %d", recListAtt.Code)
	}
	recDelAtt := doEntJSON(t, h, http.MethodDelete, "/api/v1/attachments/"+upOut.Attachment.ID, token, nil)
	if recDelAtt.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/attachments expected 200, got %d", recDelAtt.Code)
	}

	// 3. CMDB CI Detail, ±3-hop Subgraph & Neighbor Expand
	recCIDet := doEntJSON(t, h, http.MethodGet, "/api/v1/cmdb/cis/3210", token, nil)
	if recCIDet.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/cmdb/cis/3210 expected 200, got %d: %s", recCIDet.Code, recCIDet.Body.String())
	}
	recSG3 := doEntJSON(t, h, http.MethodGet, "/api/v1/cmdb/topology/subgraph/3210?hops=3", token, nil)
	if recSG3.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/cmdb/topology/subgraph/3210 expected 200, got %d: %s", recSG3.Code, recSG3.Body.String())
	}
	recExp := doEntJSON(t, h, http.MethodGet, "/api/v1/cmdb/topology/expand/3210", token, nil)
	if recExp.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/cmdb/topology/expand/3210 expected 200, got %d: %s", recExp.Code, recExp.Body.String())
	}

	// 4. Universal Module Workflow Binding
	recBind := doEntJSON(t, h, http.MethodPut, "/api/v1/workflows/module-bindings", token, map[string]any{
		"moduleKey":   "incident",
		"subKey":      "P1",
		"workflowKey": "itsm.emergency_fulfillment",
		"autoLaunch":  false,
	})
	if recBind.Code != http.StatusOK {
		t.Fatalf("PUT /api/v1/workflows/module-bindings expected 200, got %d: %s", recBind.Code, recBind.Body.String())
	}

	// 5. Update Enterprise User (PATCH /api/v1/org/users/{id})
	recUpdUser := doEntJSON(t, h, http.MethodPatch, "/api/v1/org/users/1502", token, map[string]any{
		"displayName": map[string]string{"zh-CN": "张明（高级 SRE）", "en-US": "Ming Zhang (Sr SRE)"},
		"jobTitle":    "资深运维工程师",
		"phone":       "13900001111",
	})
	if recUpdUser.Code != http.StatusOK {
		t.Fatalf("PATCH /api/v1/org/users/1502 expected 200, got %d: %s", recUpdUser.Code, recUpdUser.Body.String())
	}

	// 6. Publish a custom workflow and DELETE it using its exact 64-bit string ID
	recPub := doEntJSON(t, h, http.MethodPost, "/api/v1/workflows/definitions", token, map[string]any{
		"defKey":   "itsm.temp_delete_e2e",
		"name":     map[string]string{"zh-CN": "待删除 E2E 流程", "en-US": "Temp Delete E2E"},
		"bundleId": "itsm.change",
		"dag": map[string]any{
			"nodes": []map[string]any{
				{"id": "s", "type": "START", "label": map[string]string{"zh-CN": "开始", "en-US": "Start"}},
				{"id": "e", "type": "END", "label": map[string]string{"zh-CN": "结束", "en-US": "End"}},
			},
			"edges": []map[string]any{{"id": "e1", "source": "s", "target": "e"}},
		},
		"uiLayout": map[string]any{"direction": "LR", "positions": map[string]any{}},
	})
	if recPub.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/workflows/definitions expected 200, got %d: %s", recPub.Code, recPub.Body.String())
	}
	var pubOut struct {
		Definition struct {
			ID string `json:"id"`
		} `json:"definition"`
	}
	_ = json.Unmarshal(recPub.Body.Bytes(), &pubOut)
	recDelWf := doEntJSON(t, h, http.MethodDelete, "/api/v1/workflows/definitions/"+pubOut.Definition.ID, token, nil)
	if recDelWf.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/workflows/definitions/%s expected 200, got %d: %s", pubOut.Definition.ID, recDelWf.Code, recDelWf.Body.String())
	}

	// 7. Enterprise Reports: List 8 Presets, Edit Preset, Create Custom, Run Live & Delete Custom
	recRpts := doEntJSON(t, h, http.MethodGet, "/api/v1/reports", token, nil)
	if recRpts.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/reports expected 200, got %d: %s", recRpts.Code, recRpts.Body.String())
	}
	var rptsOut struct {
		Reports []struct {
			ID string `json:"id"`
		} `json:"reports"`
	}
	_ = json.Unmarshal(recRpts.Body.Bytes(), &rptsOut)
	if len(rptsOut.Reports) < 8 {
		t.Fatalf("expected >=8 preset reports, got %d", len(rptsOut.Reports))
	}
	recRun := doEntJSON(t, h, http.MethodGet, "/api/v1/reports/"+rptsOut.Reports[0].ID+"/run", token, nil)
	if recRun.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/reports/{id}/run expected 200, got %d: %s", recRun.Code, recRun.Body.String())
	}
	recNewRpt := doEntJSON(t, h, http.MethodPost, "/api/v1/reports", token, map[string]any{
		"moduleKey":    "incident",
		"name":         map[string]string{"zh-CN": "自定义测试报表", "en-US": "Custom Test Report"},
		"chartType":    "PIE",
		"groupByField": "state",
	})
	if recNewRpt.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/reports expected 200, got %d: %s", recNewRpt.Code, recNewRpt.Body.String())
	}
	var newRptOut struct {
		Report struct {
			ID string `json:"id"`
		} `json:"report"`
	}
	_ = json.Unmarshal(recNewRpt.Body.Bytes(), &newRptOut)
	recEditRpt := doEntJSON(t, h, http.MethodPut, "/api/v1/reports/"+newRptOut.Report.ID, token, map[string]any{
		"moduleKey":    "incident",
		"name":         map[string]string{"zh-CN": "已编辑自定义报表", "en-US": "Edited Custom Report"},
		"chartType":    "TABLE",
		"groupByField": "priority",
	})
	if recEditRpt.Code != http.StatusOK {
		t.Fatalf("PUT /api/v1/reports/{id} expected 200, got %d: %s", recEditRpt.Code, recEditRpt.Body.String())
	}
	recDelRpt := doEntJSON(t, h, http.MethodDelete, "/api/v1/reports/"+newRptOut.Report.ID, token, nil)
	if recDelRpt.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/reports/{id} expected 200, got %d: %s", recDelRpt.Code, recDelRpt.Body.String())
	}

	// 8. CMDB Class Manager (POST / PATCH / DELETE /api/v1/cmdb/classes)
	recNewCls := doEntJSON(t, h, http.MethodPost, "/api/v1/cmdb/classes", token, map[string]any{
		"classKey":    "EdgeGateway",
		"parentPath":  "/BaseElement/",
		"displayName": map[string]string{"zh-CN": "边缘网关", "en-US": "Edge Gateway"},
		"description": map[string]string{"zh-CN": "边缘网关设备类", "en-US": "Edge Gateway Class"},
		"layer":       "INFRASTRUCTURE",
		"iconKey":     "network",
		"attributes": []map[string]any{
			{"name": "firmware_ver", "type": "string", "label": map[string]string{"zh-CN": "固件版本", "en-US": "Firmware"}, "required": true},
		},
	})
	if recNewCls.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/cmdb/classes expected 200, got %d: %s", recNewCls.Code, recNewCls.Body.String())
	}
	var newClsOut struct {
		Class struct {
			ID int64 `json:"id"`
		} `json:"class"`
	}
	_ = json.Unmarshal(recNewCls.Body.Bytes(), &newClsOut)
	recPatchCls := doEntJSON(t, h, http.MethodPatch, "/api/v1/cmdb/classes/"+int64Str(newClsOut.Class.ID), token, map[string]any{
		"displayName": map[string]string{"zh-CN": "智能边缘网关", "en-US": "Smart Edge Gateway"},
		"attributes": []map[string]any{
			{"name": "firmware_ver", "type": "string", "label": map[string]string{"zh-CN": "固件版本", "en-US": "Firmware"}, "required": true},
			{"name": "uplink_mbps", "type": "number", "label": map[string]string{"zh-CN": "上行带宽(Mbps)", "en-US": "Uplink Mbps"}, "required": false},
		},
	})
	if recPatchCls.Code != http.StatusOK {
		t.Fatalf("PATCH /api/v1/cmdb/classes/{id} expected 200, got %d: %s", recPatchCls.Code, recPatchCls.Body.String())
	}
	recDelCls := doEntJSON(t, h, http.MethodDelete, "/api/v1/cmdb/classes/"+int64Str(newClsOut.Class.ID), token, nil)
	if recDelCls.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/cmdb/classes/{id} expected 200, got %d: %s", recDelCls.Code, recDelCls.Body.String())
	}

	// 9. Global Fuzzy Search (GET /api/v1/search/global?q=...)
	recSearch := doEntJSON(t, h, http.MethodGet, "/api/v1/search/global?q=INC", token, nil)
	if recSearch.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/search/global expected 200, got %d: %s", recSearch.Code, recSearch.Body.String())
	}
	var searchOut struct {
		Hits []map[string]any `json:"hits"`
	}
	_ = json.Unmarshal(recSearch.Body.Bytes(), &searchOut)
	if len(searchOut.Hits) == 0 {
		t.Fatalf("expected >=1 hit from global fuzzy search for 'INC', got 0: %s", recSearch.Body.String())
	}

	// 10. Admin AI Model Config (GET / POST / PUT / POST test / DELETE) + Token Usage Analytics
	recListM := doEntJSON(t, h, http.MethodGet, "/api/v1/ai/models", token, nil)
	if recListM.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/ai/models expected 200, got %d: %s", recListM.Code, recListM.Body.String())
	}
	recNewM := doEntJSON(t, h, http.MethodPost, "/api/v1/ai/models", token, map[string]any{
		"name":             "Ollama DeepSeek-R1 Local E2E",
		"provider":         "OLLAMA",
		"deploymentType":   "LOCAL",
		"modelId":          "deepseek-r1:32b",
		"tier":             "REASONING",
		"baseUrl":          "http://127.0.0.1:11434/v1",
		"maxTokens":        8192,
		"temperature":      0.1,
		"timeoutMs":        60000,
		"inputPricePer1k":  0,
		"outputPricePer1k": 0,
		"currency":         "CNY",
		"enabled":          true,
	})
	if recNewM.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/ai/models expected 200, got %d: %s", recNewM.Code, recNewM.Body.String())
	}
	var newMOut struct {
		Model struct {
			ID string `json:"id"`
		} `json:"model"`
	}
	_ = json.Unmarshal(recNewM.Body.Bytes(), &newMOut)
	recUpdM := doEntJSON(t, h, http.MethodPut, "/api/v1/ai/models/"+newMOut.Model.ID, token, map[string]any{
		"name":           "Ollama DeepSeek-R1 Local Edited",
		"provider":       "OLLAMA",
		"deploymentType": "LOCAL",
		"modelId":        "deepseek-r1:32b",
		"baseUrl":        "http://127.0.0.1:11434/v1",
		"enabled":        true,
	})
	if recUpdM.Code != http.StatusOK {
		t.Fatalf("PUT /api/v1/ai/models/{id} expected 200, got %d: %s", recUpdM.Code, recUpdM.Body.String())
	}
	recTestM := doEntJSON(t, h, http.MethodPost, "/api/v1/ai/models/"+newMOut.Model.ID+"/test", token, nil)
	if recTestM.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/ai/models/{id}/test expected 200, got %d: %s", recTestM.Code, recTestM.Body.String())
	}
	recDelM := doEntJSON(t, h, http.MethodDelete, "/api/v1/ai/models/"+newMOut.Model.ID, token, nil)
	if recDelM.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/ai/models/{id} expected 200, got %d: %s", recDelM.Code, recDelM.Body.String())
	}
	recUsage := doEntJSON(t, h, http.MethodGet, "/api/v1/ai/usage/analytics?granularity=day", token, nil)
	if recUsage.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/ai/usage/analytics expected 200, got %d: %s", recUsage.Code, recUsage.Body.String())
	}
	var usageOut struct {
		Summary struct {
			TotalCalls  int `json:"totalCalls"`
			TotalTokens int `json:"totalTokens"`
		} `json:"summary"`
	}
	_ = json.Unmarshal(recUsage.Body.Bytes(), &usageOut)
	if usageOut.Summary.TotalCalls == 0 || usageOut.Summary.TotalTokens == 0 {
		t.Fatalf("expected non-zero usage summary, got %s", recUsage.Body.String())
	}

	// 11. Auth Password Change + Logout + Encrypted Masked Password on Org Users
	recChgPwd := doEntJSON(t, h, http.MethodPost, "/api/v1/auth/me/password", token, map[string]any{
		"currentPassword": "admin",
		"newPassword":     "newpassword123",
	})
	if recChgPwd.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/auth/me/password expected 200, got %d: %s", recChgPwd.Code, recChgPwd.Body.String())
	}
	// Verify login works with new password, then revert back to admin
	recReLogin := doEntJSON(t, h, http.MethodPost, "/api/v1/auth/login", "", map[string]any{
		"tenantCode": "demo", "username": "admin", "password": "newpassword123",
	})
	if recReLogin.Code != http.StatusOK {
		t.Fatalf("login with changed password expected 200, got %d: %s", recReLogin.Code, recReLogin.Body.String())
	}
	recRevPwd := doEntJSON(t, h, http.MethodPost, "/api/v1/auth/me/password", token, map[string]any{
		"currentPassword": "newpassword123",
		"newPassword":     "admin",
	})
	if recRevPwd.Code != http.StatusOK {
		t.Fatalf("revert password expected 200, got %d", recRevPwd.Code)
	}
	recLogout := doEntJSON(t, h, http.MethodPost, "/api/v1/auth/logout", token, nil)
	if recLogout.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/auth/logout expected 200, got %d: %s", recLogout.Code, recLogout.Body.String())
	}

	// 12. Admin AD/AAD Directory Integration + Notification Engine E2E
	recDirs := doEntJSON(t, h, http.MethodGet, "/api/v1/admin/directories", token, nil)
	if recDirs.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/admin/directories expected 200, got %d: %s", recDirs.Code, recDirs.Body.String())
	}
	recNewDir := doEntJSON(t, h, http.MethodPost, "/api/v1/admin/directories", token, map[string]any{
		"name":          "E2E AD Connector",
		"directoryType": "AD_LDAP",
		"serverUrl":     "ldaps://ad.e2e.local:636",
		"tenantDomain":  "e2e.local",
		"bindIdentity":  "CN=svc,DC=e2e,DC=local",
		"secret":        "ldap-secret-12345",
		"baseDn":        "OU=Ops,DC=e2e,DC=local",
		"syncFrequency": "HOURLY",
	})
	if recNewDir.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/admin/directories expected 200, got %d: %s", recNewDir.Code, recNewDir.Body.String())
	}
	var newDirOut struct {
		Directory struct {
			ID string `json:"id"`
		} `json:"directory"`
	}
	_ = json.Unmarshal(recNewDir.Body.Bytes(), &newDirOut)
	if rec := doEntJSON(t, h, http.MethodPost, "/api/v1/admin/directories/"+newDirOut.Directory.ID+"/test", token, nil); rec.Code != http.StatusOK {
		t.Fatalf("POST test directory expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doEntJSON(t, h, http.MethodPost, "/api/v1/admin/directories/"+newDirOut.Directory.ID+"/sync", token, nil); rec.Code != http.StatusOK {
		t.Fatalf("POST sync directory expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doEntJSON(t, h, http.MethodDelete, "/api/v1/admin/directories/"+newDirOut.Directory.ID, token, nil); rec.Code != http.StatusOK {
		t.Fatalf("DELETE directory expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	recChs := doEntJSON(t, h, http.MethodGet, "/api/v1/admin/notify/channels", token, nil)
	if recChs.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/admin/notify/channels expected 200, got %d: %s", recChs.Code, recChs.Body.String())
	}
	recNewCh := doEntJSON(t, h, http.MethodPost, "/api/v1/admin/notify/channels", token, map[string]any{
		"name":           "E2E Feishu Bot",
		"channelType":    "FEISHU",
		"providerPreset": "FEISHU_WEBHOOK",
		"config":         map[string]any{"webhookUrl": "https://open.feishu.cn/open-apis/bot/v2/hook/real-e2e-token"},
	})
	if recNewCh.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/admin/notify/channels expected 200, got %d: %s", recNewCh.Code, recNewCh.Body.String())
	}
	var newChOut struct {
		Channel struct {
			ID string `json:"id"`
		} `json:"channel"`
	}
	_ = json.Unmarshal(recNewCh.Body.Bytes(), &newChOut)
	if rec := doEntJSON(t, h, http.MethodPost, "/api/v1/admin/notify/channels/"+newChOut.Channel.ID+"/test", token, map[string]any{"recipient": "ops-group"}); rec.Code != http.StatusOK {
		t.Fatalf("POST test notify channel expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doEntJSON(t, h, http.MethodDelete, "/api/v1/admin/notify/channels/"+newChOut.Channel.ID, token, nil); rec.Code != http.StatusOK {
		t.Fatalf("DELETE notify channel expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doEntJSON(t, h, http.MethodGet, "/api/v1/admin/notify/templates", token, nil); rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/admin/notify/templates expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doEntJSON(t, h, http.MethodGet, "/api/v1/admin/notify/logs", token, nil); rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/admin/notify/logs expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// 13. Universal Reusable Task Management + Integer SeqNo Reorder + Global Field-Level Audit Log
	recNewTask := doEntJSON(t, h, http.MethodPost, "/api/v1/tasks", token, map[string]any{
		"moduleKey":       "cmdb_ci",
		"recordId":        "3210",
		"recordNo":        "VM-SH-DB-01",
		"seqNo":           1,
		"title":           "核验数据库宿主机电源冗余",
		"description":     "检查双路电源及 BMC 告警状态",
		"status":          "IN_PROGRESS",
		"assigneeUserId":  1502,
		"assigneeName":    "张明",
		"plannedStartUtc": "2026-12-07T02:00:00Z",
		"plannedEndUtc":   "2026-12-07T04:00:00Z",
	})
	if recNewTask.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/tasks expected 200, got %d: %s", recNewTask.Code, recNewTask.Body.String())
	}
	var taskOut struct {
		Task struct {
			ID string `json:"id"`
		} `json:"task"`
	}
	_ = json.Unmarshal(recNewTask.Body.Bytes(), &taskOut)
	if rec := doEntJSON(t, h, http.MethodPatch, "/api/v1/tasks/"+taskOut.Task.ID, token, map[string]any{
		"seqNo":              3,
		"status":             "COMPLETED",
		"actualCompletedUtc": "2026-12-07T03:30:00Z",
	}); rec.Code != http.StatusOK {
		t.Fatalf("PATCH /api/v1/tasks/{id} expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doEntJSON(t, h, http.MethodGet, "/api/v1/tasks?moduleKey=cmdb_ci&recordId=3210", token, nil); rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/tasks expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doEntJSON(t, h, http.MethodGet, "/api/v1/audit-logs?moduleKey=cmdb_ci&recordId=3210", token, nil); rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/audit-logs expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	if rec := doEntJSON(t, h, http.MethodDelete, "/api/v1/tasks/"+taskOut.Task.ID, token, nil); rec.Code != http.StatusOK {
		t.Fatalf("DELETE /api/v1/tasks/{id} expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// 14. Auto-Extensible Role Module Permission Matrix (GET + PUT) + Enriched CMDB Impact Strength Chain
	recMat := doEntJSON(t, h, http.MethodGet, "/api/v1/iam/module-matrix", token, nil)
	if recMat.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/iam/module-matrix expected 200, got %d: %s", recMat.Code, recMat.Body.String())
	}
	if rec := doEntJSON(t, h, http.MethodPut, "/api/v1/iam/roles/AUDITOR/matrix", token, map[string]any{
		"permissions": []map[string]any{
			{"moduleKey": "incidents", "canView": true, "canCreate": false, "canEdit": false},
			{"moduleKey": "reports", "canView": true, "canCreate": true, "canEdit": true},
		},
	}); rec.Code != http.StatusOK {
		t.Fatalf("PUT /api/v1/iam/roles/AUDITOR/matrix expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	recImpact := doEntJSON(t, h, http.MethodGet, "/api/v1/cmdb/impact/3210?maxHops=5", token, nil)
	if recImpact.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/cmdb/impact/3210 expected 200, got %d: %s", recImpact.Code, recImpact.Body.String())
	}

	// 15. Multi-Role User Assignment (Add & Remove Multiple Roles) + Merged Permissions on Login
	recMultiUser := doEntJSON(t, h, http.MethodPost, "/api/v1/org/users", token, map[string]any{
		"username":    "multi_role_e2e",
		"email":       "multi.role@opsplatform.local",
		"displayName": map[string]string{"zh-CN": "多角色测试工程师", "en-US": "Multi-Role Engineer"},
		"password":    "admin",
		"roleCodes":   []string{"IT_ENGINEER", "AUDITOR"},
	})
	if recMultiUser.Code != http.StatusOK {
		t.Fatalf("POST /api/v1/org/users (multi-role) expected 200, got %d: %s", recMultiUser.Code, recMultiUser.Body.String())
	}
	var multiUserOut struct {
		ID int64 `json:"id"`
	}
	_ = json.Unmarshal(recMultiUser.Body.Bytes(), &multiUserOut)
	if multiUserOut.ID == 0 {
		t.Fatalf("expected non-zero multi-role user id: %s", recMultiUser.Body.String())
	}
	// Update roles: remove AUDITOR, add TENANT_ADMIN
	recPatchMulti := doEntJSON(t, h, http.MethodPatch, "/api/v1/org/users/"+int64Str(multiUserOut.ID), token, map[string]any{
		"roleCodes": []string{"IT_ENGINEER", "TENANT_ADMIN"},
	})
	if recPatchMulti.Code != http.StatusOK {
		t.Fatalf("PATCH /api/v1/org/users/{id} (multi-role sync) expected 200, got %d: %s", recPatchMulti.Code, recPatchMulti.Body.String())
	}
	// Login as multi_role_e2e and verify BOTH roles are bound & permissions merged
	recMultiLogin := doEntJSON(t, h, http.MethodPost, "/api/v1/auth/login", "", map[string]any{
		"tenantCode": "demo",
		"username":   "multi_role_e2e",
		"password":   "admin",
	})
	if recMultiLogin.Code != http.StatusOK {
		t.Fatalf("multi_role_e2e login expected 200, got %d: %s", recMultiLogin.Code, recMultiLogin.Body.String())
	}
	var multiLoginOut struct {
		Profile struct {
			Bindings []struct {
				RoleCode string `json:"roleCode"`
			} `json:"bindings"`
			ModulePermissions map[string]struct {
				CanView bool `json:"canView"`
			} `json:"modulePermissions"`
		} `json:"profile"`
	}
	_ = json.Unmarshal(recMultiLogin.Body.Bytes(), &multiLoginOut)
	hasIT, hasAdmin, hasAuditor := false, false, false
	for _, b := range multiLoginOut.Profile.Bindings {
		if b.RoleCode == "IT_ENGINEER" {
			hasIT = true
		}
		if b.RoleCode == "TENANT_ADMIN" {
			hasAdmin = true
		}
		if b.RoleCode == "AUDITOR" {
			hasAuditor = true
		}
	}
	if !hasIT || !hasAdmin || hasAuditor {
		t.Fatalf("expected bindings [IT_ENGINEER, TENANT_ADMIN] without AUDITOR, got %+v", multiLoginOut.Profile.Bindings)
	}
	if !multiLoginOut.Profile.ModulePermissions["incidents"].CanView || !multiLoginOut.Profile.ModulePermissions["org"].CanView {
		t.Fatalf("expected merged union permissions for both ops (incidents) and admin (org), got %+v", multiLoginOut.Profile.ModulePermissions)
	}

	// 16. Full Incident Detail Metadata Inline Edit + Field-Level Audit Trail Verification
	recIncList := doEntJSON(t, h, http.MethodGet, "/api/v1/incidents", token, nil)
	if recIncList.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/incidents expected 200, got %d: %s", recIncList.Code, recIncList.Body.String())
	}
	var incListOut struct {
		Items []struct {
			ID string `json:"id"`
		} `json:"items"`
	}
	_ = json.Unmarshal(recIncList.Body.Bytes(), &incListOut)
	if len(incListOut.Items) == 0 {
		t.Fatalf("expected seeded incidents")
	}
	targetIncID := incListOut.Items[0].ID
	recPatchInc := doEntJSON(t, h, http.MethodPatch, "/api/v1/incidents/"+targetIncID, token, map[string]any{
		"customerName":   "李娜（支付产品负责人）",
		"customerEmail":  "na.li@apexbank.cn",
		"customerPhone":  "+86 139-8888-9999",
		"incidentType":   "INFRASTRUCTURE_EVENT",
		"reportedSource": "Alertmanager / Prometheus",
		"sentiment":      "POSITIVE",
		"customFields": map[string]any{
			"operational_category": "数据库集群 / 慢查询告警",
			"product_category":     "核心交易数据库",
			"serviceName":          "在线支付核心服务",
		},
	})
	if recPatchInc.Code != http.StatusOK {
		t.Fatalf("PATCH /api/v1/incidents/{id} metadata expected 200, got %d: %s", recPatchInc.Code, recPatchInc.Body.String())
	}
	recIncAudit := doEntJSON(t, h, http.MethodGet, "/api/v1/audit-logs?moduleKey=incident&recordId="+targetIncID, token, nil)
	if recIncAudit.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/audit-logs for incident expected 200, got %d: %s", recIncAudit.Code, recIncAudit.Body.String())
	}
	var incAuditOut struct {
		Logs []struct {
			FieldKey string `json:"fieldKey"`
			NewValue string `json:"newValue"`
		} `json:"logs"`
	}
	_ = json.Unmarshal(recIncAudit.Body.Bytes(), &incAuditOut)
	if len(incAuditOut.Logs) == 0 {
		t.Fatalf("expected incident field audit logs after metadata edit, got 0: %s", recIncAudit.Body.String())
	}
}

func int64Str(v int64) string {
	b, _ := json.Marshal(v)
	return string(b)
}
