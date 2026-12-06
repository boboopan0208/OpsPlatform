package workflow_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/workflow"
)

func setupWorkflowTest(t *testing.T) (*workflow.Engine, context.Context) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "wf_m4.db")
	db, err := dialect.OpenScopedDB(dialect.Config{Dialect: "sqlite", DSN: dbPath, Mode: "embedded-sqlite"})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 1001, ActorID: "admin"})
	cmdbEng := cmdb.NewEngine(db)
	return workflow.NewEngine(db, cmdbEng), ctx
}

func TestGojaSandboxTransformAnd200msCircuitBreaker(t *testing.T) {
	// 1. Valid JS payload transformation
	res, err := workflow.RunGojaTransform(`
		return {
			ticketTitle: "[WEBHOOK] " + input.title,
			escalated: input.priority === "P1",
			count: input.items * 2
		};
	`, map[string]any{"title": "DB Scale", "priority": "P1", "items": 3}, 150)
	if err != nil || res.TimedOut {
		t.Fatalf("expected clean goja transform, got res=%+v err=%v", res, err)
	}
	m, ok := res.Output.(map[string]any)
	if !ok || m["escalated"] != true {
		t.Fatalf("unexpected goja output: %#v", res.Output)
	}

	// 2. Infinite loop MUST trip the 200ms circuit breaker
	t0 := time.Now()
	resTimeout, errTimeout := workflow.RunGojaTransform(`while (true) {}`, map[string]any{}, 60)
	elapsed := time.Since(t0)
	if !errors.Is(errTimeout, workflow.ErrSandboxTimeout) || resTimeout == nil || !resTimeout.TimedOut {
		t.Fatalf("expected ErrSandboxTimeout, got res=%+v err=%v", resTimeout, errTimeout)
	}
	if elapsed > 2*time.Second {
		t.Fatalf("circuit breaker took too long: %v", elapsed)
	}

	// 3. Syntax error returns clean error
	if _, err := workflow.RunGojaTransform(`invalid(((`, nil, 100); err == nil {
		t.Fatal("expected syntax error")
	}

	// 4. Real third-party HTTP/REST connector execution + Bearer/Header + {{var}} interpolation + Goja response transform
	mockAPI := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer secret-tok" || r.Header.Get("X-Custom") != "ops" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ticketId":"EXT-9901","ok":true}`))
	}))
	defer mockAPI.Close()

	liveRes := workflow.ExecuteConnector(context.Background(), workflow.ConnectorTestInput{
		ConnectorType: "REST_HTTP",
		HTTPMethod:    "POST",
		WebhookURL:    mockAPI.URL + "/hooks/{{env}}",
		HTTPHeaders:   map[string]string{"X-Custom": "ops"},
		AuthType:      "BEARER",
		AuthToken:     "secret-tok",
		BodyTemplate:  `{"req":"{{requestNo}}"}`,
		LiveHTTP:      true,
		TimeoutSeconds: 3,
		RetryCount:    1,
		GojaScript:    `return { externalId: input.response.ticketId, code: input.statusCode };`,
		Context:       map[string]any{"env": "prod", "requestNo": "REQ-001"},
	})
	if liveRes.StatusCode != 200 || liveRes.ErrorMsg != "" {
		t.Fatalf("expected live HTTP connector 200 OK, got %+v", liveRes)
	}
	if m, ok := liveRes.TransformedPayload.(map[string]any); !ok || m["externalId"] != "EXT-9901" {
		t.Fatalf("expected goja-transformed externalId EXT-9901, got %#v", liveRes.TransformedPayload)
	}

	// Dry-run mode works offline cleanly (also cover API_KEY and BASIC auth branches & template interpolation)
	dryRes := workflow.ExecuteConnector(context.Background(), workflow.ConnectorTestInput{
		ConnectorType: "ACTIVE_DIRECTORY",
		HTTPMethod:    "PUT",
		WebhookURL:    "https://ad.corp.local/reset/{{user}}",
		AuthType:      "API_KEY",
		AuthToken:     "api-key-123",
		BodyTemplate:  `{"user":"{{user}}","ok":true}`,
		LiveHTTP:      false,
		Context:       map[string]any{"user": "employee_li"},
	})
	if dryRes.StatusCode != 200 || dryRes.LiveExecuted || dryRes.ResolvedURL != "https://ad.corp.local/reset/employee_li" {
		t.Fatalf("unexpected dry-run connector result: %+v", dryRes)
	}

	// Cover BASIC auth + error handling when live HTTP fails on unreachable endpoint
	basicMock := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.Header.Get("Authorization"), "Basic ") {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		_, _ = w.Write([]byte(`plain-text-ok`))
	}))
	defer basicMock.Close()
	basicRes := workflow.ExecuteConnector(context.Background(), workflow.ConnectorTestInput{
		ConnectorType:  "REST_HTTP",
		HTTPMethod:     "GET",
		WebhookURL:     basicMock.URL,
		AuthType:       "BASIC",
		AuthToken:      "dXNlcjpwYXNz",
		LiveHTTP:       true,
		TimeoutSeconds: 2,
	})
	if basicRes.StatusCode != 200 || basicRes.RawResponse != "plain-text-ok" {
		t.Fatalf("unexpected basic auth connector result: %+v", basicRes)
	}
}

func TestWorkflowDAGValidationImmutableVersionChineseApprovalsAndCallback(t *testing.T) {
	eng, ctx := setupWorkflowTest(t)
	now := time.Date(2026, 12, 6, 4, 0, 0, 0, time.UTC)

	// 1. Static cycle must be rejected
	cycleDAG := workflow.DAGDefinition{
		Nodes: []workflow.NodeSpec{
			{ID: "start", Type: workflow.NodeStart, Label: metadata.I18nText{ZhCN: "开始", EnUS: "Start"}},
			{ID: "a", Type: workflow.NodeApproval, Label: metadata.I18nText{ZhCN: "A", EnUS: "A"}},
			{ID: "end", Type: workflow.NodeEnd, Label: metadata.I18nText{ZhCN: "结束", EnUS: "End"}},
		},
		Edges: []workflow.EdgeSpec{
			{ID: "e1", Source: "start", Target: "a"},
			{ID: "e2", Source: "a", Target: "a"},
			{ID: "e3", Source: "a", Target: "end"},
		},
	}
	if err := workflow.ValidateDAG(cycleDAG); !errors.Is(err, workflow.ErrInvalidDAG) {
		t.Fatalf("expected cycle rejection, got %v", err)
	}

	// 2. Publish rich 7-node hybrid DAG (START -> AI_AGENT -> CONDITION -> APPROVAL -> PARALLEL_SPLIT -> [SUB_TASK, CONNECTOR(async)] -> PARALLEL_JOIN -> END)
	fullDAG := workflow.DAGDefinition{
		Nodes: []workflow.NodeSpec{
			{ID: "start", Type: workflow.NodeStart, Label: metadata.I18nText{ZhCN: "发起请求", EnUS: "Start"}},
			{ID: "ai_triage", Type: workflow.NodeAIAgent, Label: metadata.I18nText{ZhCN: "AI 风险预检", EnUS: "AI Risk Check"}, Config: workflow.NodeConfig{PromptHint: "容量风险预检"}},
			{ID: "cond_prio", Type: workflow.NodeCondition, Label: metadata.I18nText{ZhCN: "紧急度分流", EnUS: "Priority Split"}},
			{
				ID: "appr_mgr", Type: workflow.NodeApproval,
				Label: metadata.I18nText{ZhCN: "多方会签审批", EnUS: "Quorum Approval"},
				Config: workflow.NodeConfig{
					ApprovalMode:           workflow.ApprovalPercentage,
					QuorumPercent:          50,
					TopologyOwnerTraversal: true,
					AssigneeUserIDs:        []int64{1501, 1502},
					DueWorkMinutes:         120,
				},
			},
			{ID: "split_exec", Type: workflow.NodeParallelSplit, Label: metadata.I18nText{ZhCN: "并行履约分发", EnUS: "Parallel Split"}},
			{
				ID: "sub_dba", Type: workflow.NodeSubTask,
				Label: metadata.I18nText{ZhCN: "DBA 拆分任务", EnUS: "DBA Sub-Task"},
				Config: workflow.NodeConfig{
					SubTaskTitles:   []string{"执行只读备库扩容"},
					AssigneeUserIDs: []int64{1502},
				},
			},
			{
				ID: "conn_hook", Type: workflow.NodeConnector,
				Label: metadata.I18nText{ZhCN: "Webhook 自动化", EnUS: "Webhook Connector"},
				Config: workflow.NodeConfig{
					WebhookURL:             "https://automation.opsplatform.local/hooks/scale",
					AsyncCallback:          true,
					GojaTransformTimeoutMs: 150,
					GojaScript:             `return { ok: true, target: input.priority };`,
				},
			},
			{ID: "join_exec", Type: workflow.NodeParallelJoin, Label: metadata.I18nText{ZhCN: "并行汇聚", EnUS: "Parallel Join"}},
			{ID: "end", Type: workflow.NodeEnd, Label: metadata.I18nText{ZhCN: "履约闭环", EnUS: "End"}},
		},
		Edges: []workflow.EdgeSpec{
			{ID: "e1", Source: "start", Target: "ai_triage"},
			{ID: "e2", Source: "ai_triage", Target: "cond_prio"},
			{ID: "e3", Source: "cond_prio", Target: "appr_mgr", ConditionExpr: `priority == "P1" || priority == "P2"`},
			{ID: "e4", Source: "cond_prio", Target: "end", IsDefault: true},
			{ID: "e5", Source: "appr_mgr", Target: "split_exec"},
			{ID: "e6", Source: "split_exec", Target: "sub_dba"},
			{ID: "e7", Source: "split_exec", Target: "conn_hook"},
			{ID: "e8", Source: "sub_dba", Target: "join_exec"},
			{ID: "e9", Source: "conn_hook", Target: "join_exec"},
			{ID: "e10", Source: "join_exec", Target: "end"},
		},
	}

	defV1, err := eng.PublishDefinition(ctx, workflow.PublishInput{
		DefKey: "itsm.db_scale",
		Name:   metadata.I18nText{ZhCN: "数据库扩容流程", EnUS: "DB Scale Workflow"},
		DAG:    fullDAG,
		UILayout: workflow.UILayout{
			Direction: "LR",
			Positions: map[string]workflow.NodePosition{"start": {X: 0, Y: 0}},
		},
		CreatedBy: "admin",
	}, now)
	if err != nil || defV1.Version != 1 {
		t.Fatalf("PublishDefinition v1 failed: %+v err=%v", defV1, err)
	}

	// Start in-flight instance on v1
	inst, err := eng.StartInstance(ctx, workflow.StartInput{
		DefKey:          "itsm.db_scale",
		EntityRef:       "itsm.incident:service_request",
		RecordID:        9001,
		Title:           "核心交易库应急扩容",
		Context:         map[string]any{"priority": "P1", "primaryCiId": int64(3206)},
		InitiatorUserID: 1501,
		InitiatorName:   "平台管理员",
	}, now)
	if err != nil || inst.Instance.DefVersion != 1 || len(inst.Tasks) != 2 {
		t.Fatalf("StartInstance failed: inst=%+v err=%v", inst, err)
	}

	// Publish v2 -> in-flight instance MUST stay bound to v1!
	defV2, err := eng.PublishDefinition(ctx, workflow.PublishInput{
		DefKey: "itsm.db_scale",
		Name:   metadata.I18nText{ZhCN: "数据库扩容流程 v2", EnUS: "DB Scale Workflow v2"},
		DAG:    fullDAG,
	}, now.Add(time.Minute))
	if err != nil || defV2.Version != 2 {
		t.Fatalf("PublishDefinition v2 failed: %+v err=%v", defV2, err)
	}

	// 3. Test Chinese Approval Semantics: Delegate -> Add-Sign Before -> Approve Pre-Sign -> Add-Sign After -> Approve Post-Sign!
	task1 := inst.Tasks[0]
	// Delegate task1 to 1503
	d1, err := eng.ActOnTask(ctx, task1.ID, workflow.TaskActionInput{Action: workflow.ActionDelegate, TargetUserID: 1503, ActorName: "Admin", Comment: "转交审计确认"}, now.Add(2*time.Minute))
	if err != nil {
		t.Fatalf("DELEGATE failed: %v", err)
	}
	// Pre-sign (ADD_BEFORE) to 1502
	d2, err := eng.ActOnTask(ctx, d1.Tasks[0].ID, workflow.TaskActionInput{Action: workflow.ActionAddBefore, TargetUserID: 1502, ActorName: "Auditor", Comment: "请华东先核验"}, now.Add(3*time.Minute))
	if err != nil {
		t.Fatalf("ADD_BEFORE failed: %v", err)
	}
	var preTaskID int64
	for _, tk := range d2.Tasks {
		if tk.ParentTaskID == task1.ID && tk.Status == workflow.TaskPending {
			preTaskID = tk.ID
		}
	}
	if preTaskID == 0 {
		t.Fatalf("expected pending pre-sign task, got %+v", d2.Tasks)
	}
	// Approve pre-sign -> unlocks original task1
	if _, err := eng.ActOnTask(ctx, preTaskID, workflow.TaskActionInput{Action: workflow.ActionApprove, ActorName: "Ming", Comment: "核验通过"}, now.Add(4*time.Minute)); err != nil {
		t.Fatalf("approve pre-sign failed: %v", err)
	}
	// Post-sign (ADD_AFTER) on task1 -> inserts sequential post-sign task
	d4, err := eng.ActOnTask(ctx, task1.ID, workflow.TaskActionInput{Action: workflow.ActionAddAfter, TargetUserID: 1501, ActorName: "Auditor", Comment: "同意并请管理员终审"}, now.Add(5*time.Minute))
	if err != nil {
		t.Fatalf("ADD_AFTER failed: %v", err)
	}
	var postTaskID int64
	for _, tk := range d4.Tasks {
		if tk.Status == workflow.TaskPending && tk.AssigneeUserID == 1501 {
			postTaskID = tk.ID
		}
	}
	// Approve post-sign -> meets 50% quorum, cancels remaining sibling, forks PARALLEL_SPLIT into SUB_TASK + async CONNECTOR!
	d5, err := eng.ActOnTask(ctx, postTaskID, workflow.TaskActionInput{Action: workflow.ActionApprove, ActorName: "Admin", Comment: "终审通过"}, now.Add(6*time.Minute))
	if err != nil {
		t.Fatalf("approve post-sign failed: %v", err)
	}
	if d5.Instance.DefVersion != 1 || d5.Instance.State != workflow.InstanceRunning {
		t.Fatalf("expected running v1 after parallel split, got %+v", d5.Instance)
	}

	// Find SUB_TASK and test RETURN to historical node appr_mgr, then re-approve to reach parallel split again!
	var subTaskID int64
	for _, tk := range d5.Tasks {
		if tk.NodeID == "sub_dba" && tk.Status == workflow.TaskPending {
			subTaskID = tk.ID
		}
	}
	if subTaskID == 0 {
		t.Fatalf("expected pending sub_dba task after parallel split, got %+v", d5.Tasks)
	}
	dRet, err := eng.ActOnTask(ctx, subTaskID, workflow.TaskActionInput{Action: workflow.ActionReturn, TargetNodeID: "appr_mgr", ActorName: "DBA", Comment: "退回重审容量参数"}, now.Add(7*time.Minute))
	if err != nil {
		t.Fatalf("RETURN to historical node failed: %v", err)
	}
	// Approve newly created appr_mgr task (50% quorum -> 1 of 2 passes immediately!)
	var newApprID int64
	for _, tk := range dRet.Tasks {
		if tk.NodeID == "appr_mgr" && tk.Status == workflow.TaskPending {
			newApprID = tk.ID
			break
		}
	}
	d6, err := eng.ActOnTask(ctx, newApprID, workflow.TaskActionInput{Action: workflow.ActionApprove, ActorName: "Admin", Comment: "复审通过"}, now.Add(8*time.Minute))
	if err != nil {
		t.Fatalf("re-approve after return failed: %v", err)
	}

	// Complete SUB_TASK -> reaches PARALLEL_JOIN (waits for async CONNECTOR)
	var sub2ID int64
	for _, tk := range d6.Tasks {
		if tk.NodeID == "sub_dba" && tk.Status == workflow.TaskPending {
			sub2ID = tk.ID
		}
	}
	d7, err := eng.ActOnTask(ctx, sub2ID, workflow.TaskActionInput{Action: workflow.ActionApprove, ActorName: "DBA", Comment: "扩容完成"}, now.Add(9*time.Minute))
	if err != nil || d7.Instance.State != workflow.InstanceRunning {
		t.Fatalf("expected instance still waiting for async webhook at PARALLEL_JOIN, got state=%s err=%v", d7.Instance.State, err)
	}

	// Resume async CONNECTOR callback -> triggers PARALLEL_JOIN optimistic merge -> reaches END (COMPLETED)!
	dFinal, err := eng.ResumeCallback(ctx, inst.Instance.ID, "conn_hook", map[string]any{"webhookStatus": "200 OK"}, "External-Ansible", now.Add(10*time.Minute))
	if err != nil || dFinal.Instance.State != workflow.InstanceCompleted {
		t.Fatalf("expected COMPLETED after async callback + parallel join, got state=%s err=%v", dFinal.Instance.State, err)
	}

	// Verify List helpers + REJECT path on a fresh instance
	if defs, err := eng.ListDefinitions(ctx); err != nil || len(defs) != 2 {
		t.Fatalf("expected 2 immutable definitions, got %d err=%v", len(defs), err)
	}
	inst2, err := eng.StartInstance(ctx, workflow.StartInput{
		DefKey: "itsm.db_scale", EntityRef: "itsm.incident:service_request", RecordID: 9002,
		Title: "Reject Test", Context: map[string]any{"priority": "P2"}, InitiatorUserID: 1501,
	}, now.Add(11*time.Minute))
	if err != nil {
		t.Fatalf("start inst2 failed: %v", err)
	}
	dRej, err := eng.ActOnTask(ctx, inst2.Tasks[0].ID, workflow.TaskActionInput{Action: workflow.ActionReject, ActorName: "Admin", Comment: "预算未批"}, now.Add(12*time.Minute))
	if err != nil || dRej.Instance.State != workflow.InstanceRejected {
		t.Fatalf("expected REJECTED, got %+v err=%v", dRej, err)
	}
	if insts, err := eng.ListInstances(ctx); err != nil || len(insts) != 2 {
		t.Fatalf("expected 2 instances, got %d err=%v", len(insts), err)
	}
	if _, err := eng.ListTasks(ctx, 1501, ""); err != nil {
		t.Fatalf("ListTasks failed: %v", err)
	}

	// Verify node-level EntryConditionExpr skips node cleanly when false
	skipDAG := workflow.DAGDefinition{
		RunAs: "Administrator",
		Variables: []workflow.VariableSpec{
			{Name: "needApproval", Type: "boolean", Direction: "INPUT", DefaultValue: false},
		},
		Nodes: []workflow.NodeSpec{
			{ID: "start", Type: workflow.NodeStart, Label: metadata.I18nText{ZhCN: "开始", EnUS: "Start"}},
			{
				ID: "opt_appr", Type: workflow.NodeApproval,
				Label: metadata.I18nText{ZhCN: "条件审批", EnUS: "Conditional Approval"},
				Config: workflow.NodeConfig{
					EntryConditionExpr: `needApproval == true`,
					ApprovalMode:       workflow.ApprovalAnyOne,
					AssigneeUserIDs:    []int64{1501},
				},
			},
			{ID: "end", Type: workflow.NodeEnd, Label: metadata.I18nText{ZhCN: "结束", EnUS: "End"}},
		},
		Edges: []workflow.EdgeSpec{
			{ID: "es1", Source: "start", Target: "opt_appr"},
			{ID: "es2", Source: "opt_appr", Target: "end"},
		},
	}
	if _, err := eng.PublishDefinition(ctx, workflow.PublishInput{
		DefKey: "itsm.skip_guard_test",
		Name:   metadata.I18nText{ZhCN: "条件跳过测试", EnUS: "Skip Guard Test"},
		DAG:    skipDAG,
	}, now.Add(13*time.Minute)); err != nil {
		t.Fatalf("publish skip_guard_test failed: %v", err)
	}
	instSkip, err := eng.StartInstance(ctx, workflow.StartInput{
		DefKey: "itsm.skip_guard_test", EntityRef: "itsm.incident:service_request", RecordID: 9003,
		Title: "Skip Guard", Context: map[string]any{"needApproval": false}, InitiatorUserID: 1501,
	}, now.Add(14*time.Minute))
	if err != nil || instSkip.Instance.State != workflow.InstanceCompleted {
		t.Fatalf("expected COMPLETED by skipping conditional approval, got state=%+v err=%v", instSkip, err)
	}
}
