package api

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/catalog"
	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/incident"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/sla"
	"ops-platform/server/internal/kernel/workflow"
)

// SeedM4CatalogAndWorkflowData idempotently seeds:
// 1. Two immutable 7-node workflow definitions (full DB/Emergency Scale DAG + Fast Access Provisioning DAG)
// 2. Four bilingual BMC DWPC-style Service Catalog items with conditional dynamic questionnaires
// 3. One live in-flight service request & workflow instance for immediate Chinese approval & DAG demo
func SeedM4CatalogAndWorkflowData(ctx context.Context, db *dialect.ScopedDB) error {
	if db == nil {
		return nil
	}
	now := time.Now().UTC().Truncate(time.Second)
	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "m4-seeder"})

	var defCnt int
	qCnt, aCnt, _ := db.Builder().Select("COUNT(1)").From("wf_definition").Where(sq.Eq{"tenant_id": 1001}).ToSql()
	if err := db.GetTenant(ctx1001, &defCnt, qCnt, aCnt...); err != nil {
		return err
	}
	if defCnt > 0 {
		return nil
	}

	cmdbEng := cmdb.NewEngine(db)
	slaEng := sla.NewEngine(db)
	incSvc := incident.NewService(db, slaEng, cmdbEng)
	wfEng := workflow.NewEngine(db, cmdbEng)
	catSvc := catalog.NewService(db, wfEng, incSvc)

	// 1. Seed Full 7-Node Hybrid DAG: itsm.emergency_fulfillment
	fullDAG := workflow.DAGDefinition{
		Nodes: []workflow.NodeSpec{
			{ID: "start", Type: workflow.NodeStart, Label: metadata.I18nText{ZhCN: "商城提单发起", EnUS: "Catalog Submit"}},
			{
				ID: "ai_check", Type: workflow.NodeAIAgent,
				Label:  metadata.I18nText{ZhCN: "OpsAI 风险初审", EnUS: "OpsAI Pre-Check"},
				Config: workflow.NodeConfig{PromptHint: "核验影响范围与变更窗口"},
			},
			{
				ID: "cond_env", Type: workflow.NodeCondition,
				Label: metadata.I18nText{ZhCN: "生产/非生产分流", EnUS: "Env Tier Router"},
			},
			{
				ID: "appr_topo", Type: workflow.NodeApproval,
				Label: metadata.I18nText{ZhCN: "拓扑关联负责人会签", EnUS: "Topology Owner Quorum"},
				Config: workflow.NodeConfig{
					ApprovalMode:           workflow.ApprovalPercentage,
					QuorumPercent:          50,
					TopologyOwnerTraversal: true,
					AssigneeUserIDs:        []int64{1501, 1502},
					DueWorkMinutes:         180,
				},
			},
			{
				ID: "split_ops", Type: workflow.NodeParallelSplit,
				Label: metadata.I18nText{ZhCN: "并行履约拆分", EnUS: "Parallel Split"},
			},
			{
				ID: "sub_dba", Type: workflow.NodeSubTask,
				Label: metadata.I18nText{ZhCN: "运维工程师拆分任务", EnUS: "Ops Sub-Tasks"},
				Config: workflow.NodeConfig{
					SubTaskTitles:   []string{"DBA 核验资源配额并执行扩容", "监控团队刷新告警阈值基线"},
					AssigneeUserIDs: []int64{1502, 1501},
					DueWorkMinutes:  120,
				},
			},
			{
				ID: "conn_webhook", Type: workflow.NodeConnector,
				Label: metadata.I18nText{ZhCN: "Webhook 自动化履约", EnUS: "Webhook Connector"},
				Config: workflow.NodeConfig{
					WebhookURL:             "https://automation.opsplatform.local/api/webhooks/fulfill",
					AsyncCallback:          true,
					GojaTransformTimeoutMs: 200,
					GojaScript:             "return {\n  requestNo: input.requestNo,\n  priority: input.priority,\n  targetEnv: input.env || 'PROD',\n  action: 'AUTO_PROVISION',\n  dispatchedBy: 'OpsPlatform-Goja-200ms'\n};",
				},
			},
			{
				ID: "join_ops", Type: workflow.NodeParallelJoin,
				Label: metadata.I18nText{ZhCN: "并行汇聚验收", EnUS: "Parallel Join"},
			},
			{ID: "end", Type: workflow.NodeEnd, Label: metadata.I18nText{ZhCN: "履约闭环", EnUS: "Fulfilled"}},
		},
		Edges: []workflow.EdgeSpec{
			{ID: "e1", Source: "start", Target: "ai_check"},
			{ID: "e2", Source: "ai_check", Target: "cond_env"},
			{ID: "e3", Source: "cond_env", Target: "appr_topo", Label: metadata.I18nText{ZhCN: "生产/高优", EnUS: "PROD / P1-P2"}, ConditionExpr: `priority == "P1" || priority == "P2" || env == "PROD"`},
			{ID: "e4", Source: "cond_env", Target: "conn_webhook", Label: metadata.I18nText{ZhCN: "测试自动直通", EnUS: "Non-Prod Fast Track"}, IsDefault: true},
			{ID: "e5", Source: "appr_topo", Target: "split_ops"},
			{ID: "e6", Source: "split_ops", Target: "sub_dba"},
			{ID: "e7", Source: "split_ops", Target: "conn_webhook"},
			{ID: "e8", Source: "sub_dba", Target: "join_ops"},
			{ID: "e9", Source: "conn_webhook", Target: "join_ops"},
			{ID: "e10", Source: "join_ops", Target: "end"},
		},
	}

	fullLayout := workflow.UILayout{
		Direction: "LR",
		Positions: map[string]workflow.NodePosition{
			"start":        {X: 30, Y: 180},
			"ai_check":     {X: 220, Y: 180},
			"cond_env":     {X: 430, Y: 180},
			"appr_topo":    {X: 650, Y: 90},
			"split_ops":    {X: 880, Y: 90},
			"sub_dba":      {X: 1100, Y: 20},
			"conn_webhook": {X: 1100, Y: 220},
			"join_ops":     {X: 1350, Y: 140},
			"end":          {X: 1560, Y: 140},
		},
	}

	if _, err := wfEng.PublishDefinition(ctx1001, workflow.PublishInput{
		DefKey:      "itsm.emergency_fulfillment",
		Name:        metadata.I18nText{ZhCN: "生产扩容与应急履约 7 节点主流程", EnUS: "Production Scale & Emergency 7-Node Flow"},
		Description: metadata.I18nText{ZhCN: "涵盖 OpsAI 预检、表达式分流、CMDB 拓扑会签、并行拆单与 Goja 200ms Webhook 异步回调。", EnUS: "Full hybrid DAG with AI check, expr routing, CMDB quorum approval, parallel sub-tasks, and async Goja Webhook."},
		BundleID:    "itsm.incident",
		DAG:         fullDAG,
		UILayout:    fullLayout,
		CreatedBy:   "admin",
	}, now); err != nil {
		return fmt.Errorf("seed wf emergency_fulfillment: %w", err)
	}

	// 2. Seed Fast OR-Sign Access Provisioning Workflow
	fastDAG := workflow.DAGDefinition{
		Nodes: []workflow.NodeSpec{
			{ID: "start", Type: workflow.NodeStart, Label: metadata.I18nText{ZhCN: "权限申请提交", EnUS: "Access Submitted"}},
			{
				ID: "appr_sec", Type: workflow.NodeApproval,
				Label: metadata.I18nText{ZhCN: "安全主管或签", EnUS: "Security Any-One Approval"},
				Config: workflow.NodeConfig{
					ApprovalMode:    workflow.ApprovalAnyOne,
					AssigneeUserIDs: []int64{1501, 1503},
					DueWorkMinutes:  60,
				},
			},
			{
				ID: "conn_iam", Type: workflow.NodeConnector,
				Label: metadata.I18nText{ZhCN: "堡垒机自动开通 Webhook", EnUS: "Bastion Auto-Provision"},
				Config: workflow.NodeConfig{
					WebhookURL:             "https://bastion.opsplatform.local/api/v1/grant",
					AsyncCallback:          false,
					GojaTransformTimeoutMs: 200,
					GojaScript:             "return { granted: true, requestNo: input.requestNo, durationHours: input.duration_hours || 4 };",
				},
			},
			{ID: "end", Type: workflow.NodeEnd, Label: metadata.I18nText{ZhCN: "开通完成", EnUS: "Completed"}},
		},
		Edges: []workflow.EdgeSpec{
			{ID: "fe1", Source: "start", Target: "appr_sec"},
			{ID: "fe2", Source: "appr_sec", Target: "conn_iam"},
			{ID: "fe3", Source: "conn_iam", Target: "end"},
		},
	}
	fastLayout := workflow.UILayout{
		Direction: "LR",
		Positions: map[string]workflow.NodePosition{
			"start":    {X: 40, Y: 140},
			"appr_sec": {X: 290, Y: 140},
			"conn_iam": {X: 560, Y: 140},
			"end":      {X: 830, Y: 140},
		},
	}
	if _, err := wfEng.PublishDefinition(ctx1001, workflow.PublishInput{
		DefKey:      "itsm.access_provisioning",
		Name:        metadata.I18nText{ZhCN: "堡垒机与临时权限极速审批流", EnUS: "Bastion & Temporary Access Fast Flow"},
		Description: metadata.I18nText{ZhCN: "安全主管或签（任一人同意即过）+ Goja 同步 Webhook 自动开通。", EnUS: "Any-one security approval + synchronous Goja Webhook auto-provisioning."},
		BundleID:    "itsm.incident",
		DAG:         fastDAG,
		UILayout:    fastLayout,
		CreatedBy:   "admin",
	}, now); err != nil {
		return fmt.Errorf("seed wf access_provisioning: %w", err)
	}

	// 3. Seed 4 BMC DWPC-Style Service Catalog Items with Dynamic Conditional Questionnaires
	catalogSeeds := []struct {
		id       int64
		code     string
		cat      string
		icon     string
		name     metadata.I18nText
		desc     metadata.I18nText
		wfKey    string
		prio     string
		slaHint  metadata.I18nText
		spawnInc int
		qs       []catalog.QuestionSpec
	}{
		{
			id: 7101, code: "CAT_DB_SCALE", cat: "DATABASE", icon: "database",
			name:    metadata.I18nText{ZhCN: "生产数据库应急扩容与只读切流", EnUS: "Database Emergency Scale & Replica Routing"},
			desc:    metadata.I18nText{ZhCN: "申请 PostgreSQL / Redis 连接池、存储或只读备库扩容；选择「生产环境」将动态展开变更窗口与回滚方案问卷并触发拓扑会签。", EnUS: "Request PostgreSQL/Redis pool or storage scaling. Selecting PROD dynamically displays Change Window & Rollback questions and triggers CMDB topology quorum approval."},
			wfKey:   "itsm.emergency_fulfillment", prio: "P2",
			slaHint: metadata.I18nText{ZhCN: "预计履约：2～4 工作小时", EnUS: "Est. Fulfillment: 2-4 Work Hours"},
			spawnInc: 1,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "申请摘要", EnUS: "Request Summary"}, Placeholder: metadata.I18nText{ZhCN: "例如：核心交易库连接池扩容至 600", EnUS: "e.g., Expand Core DB pool to 600"}, Required: true},
				{Key: "env", Type: "select", Label: metadata.I18nText{ZhCN: "目标环境（切换查看动态条件问卷）", EnUS: "Target Environment (Conditional Trigger)"}, Required: true, DefaultValue: "PROD", Options: []catalog.QuestionOption{
					{Value: "PROD", Label: metadata.I18nText{ZhCN: "生产环境 (PROD — 触发拓扑会签)", EnUS: "Production (PROD — Topology Quorum)"}},
					{Value: "UAT", Label: metadata.I18nText{ZhCN: "测试环境 (UAT — 自动直通)", EnUS: "Staging / UAT (Fast Track)"}},
				}},
				{Key: "scale_gb", Type: "number", Label: metadata.I18nText{ZhCN: "扩容容量 / 连接增量", EnUS: "Target Capacity / Connections"}, DefaultValue: 200, Required: true},
				{Key: "change_window", Type: "text", Label: metadata.I18nText{ZhCN: "生产维护窗口（仅 PROD 必填）", EnUS: "Production Change Window (PROD Only)"}, Placeholder: metadata.I18nText{ZhCN: "例如：今晚 23:00 - 01:00", EnUS: "e.g., Tonight 23:00-01:00"}, Required: true, ShowWhen: &catalog.ShowWhenRule{Field: "env", Equals: "PROD"}},
				{Key: "rollback_plan", Type: "textarea", Label: metadata.I18nText{ZhCN: "应急回滚预案（仅 PROD 显示）", EnUS: "Rollback Plan (PROD Only)"}, Placeholder: metadata.I18nText{ZhCN: "描述切回原配置的具体步骤...", EnUS: "Describe rollback steps..."}, Required: false, ShowWhen: &catalog.ShowWhenRule{Field: "env", Equals: "PROD"}},
			},
		},
		{
			id: 7102, code: "CAT_NET_FIREWALL", cat: "NETWORK", icon: "network",
			name:    metadata.I18nText{ZhCN: "核心网络防火墙与安全端口开通", EnUS: "Firewall & Security Port Provisioning"},
			desc:    metadata.I18nText{ZhCN: "跨安全域策略开通、负载均衡白名单与端口映射申请，支持公网暴露条件触发安全评审项。", EnUS: "Cross-zone firewall policy, LB allowlist, and port mapping with conditional security review for external exposure."},
			wfKey:   "itsm.emergency_fulfillment", prio: "P2",
			slaHint: metadata.I18nText{ZhCN: "预计履约：4 工作小时", EnUS: "Est. Fulfillment: 4 Work Hours"},
			spawnInc: 1,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "策略用途说明", EnUS: "Policy Purpose"}, Required: true},
				{Key: "port_spec", Type: "text", Label: metadata.I18nText{ZhCN: "目标端口与协议", EnUS: "Target Port & Protocol"}, Placeholder: metadata.I18nText{ZhCN: "如 TCP/443, TCP/5432", EnUS: "e.g., TCP/443"}, Required: true},
				{Key: "expose_public", Type: "select", Label: metadata.I18nText{ZhCN: "是否涉及公网暴露", EnUS: "Public Internet Exposure?"}, DefaultValue: "NO", Options: []catalog.QuestionOption{
					{Value: "NO", Label: metadata.I18nText{ZhCN: "仅内网互通", EnUS: "Internal Only"}},
					{Value: "YES", Label: metadata.I18nText{ZhCN: "涉及公网暴露（需填安全评审号）", EnUS: "Public Exposure (Security Ticket Required)"}},
				}},
				{Key: "sec_review_no", Type: "text", Label: metadata.I18nText{ZhCN: "信息安全评审编号", EnUS: "InfoSec Review ID"}, Required: true, ShowWhen: &catalog.ShowWhenRule{Field: "expose_public", Equals: "YES"}},
			},
		},
		{
			id: 7103, code: "CAT_INCIDENT_WARROOM", cat: "INCIDENT", icon: "cloud",
			name:    metadata.I18nText{ZhCN: "P1/P2 生产重大故障应急协同上报", EnUS: "P1/P2 Major Incident Emergency Escalation"},
			desc:    metadata.I18nText{ZhCN: "业务团队快速申报生产异常：一键同步生成高优事件单、启动免轮询 SLA 计时器并拉起 CMDB 拓扑受影响服务负责人会签。", EnUS: "Rapid major incident reporting: spawns a high-priority Incident with live SLA clock and topology owner quorum workflow."},
			wfKey:   "itsm.emergency_fulfillment", prio: "P1",
			slaHint: metadata.I18nText{ZhCN: "P1 极速响应：15 分钟内", EnUS: "P1 Fast Response: < 15 min"},
			spawnInc: 1,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "故障现象标题", EnUS: "Incident Summary"}, Required: true},
				{Key: "urgency", Type: "select", Label: metadata.I18nText{ZhCN: "紧急程度", EnUS: "Urgency"}, DefaultValue: "P1", Options: []catalog.QuestionOption{
					{Value: "P1", Label: metadata.I18nText{ZhCN: "P1 - 核心业务中断（2h SLA）", EnUS: "P1 - Critical Outage (2h SLA)"}},
					{Value: "P2", Label: metadata.I18nText{ZhCN: "P2 - 重要功能降级（4h SLA）", EnUS: "P2 - Major Degradation (4h SLA)"}},
				}},
				{Key: "impact_desc", Type: "textarea", Label: metadata.I18nText{ZhCN: "受影响业务与客户描述", EnUS: "Customer & Business Impact"}, Required: true},
			},
		},
		{
			id: 7104, code: "CAT_ACCESS_BASTION", cat: "ACCESS", icon: "host",
			name:    metadata.I18nText{ZhCN: "生产堡垒机与临时只读权限申请", EnUS: "Bastion Host & Temporary Read-Only Access"},
			desc:    metadata.I18nText{ZhCN: "运维/研发人员申请生产日志排查临时权限：安全主管任一人「或签」通过后通过 Goja Webhook 自动下发权限。", EnUS: "Temporary troubleshooting access: Any-One security approval followed by synchronous Goja Webhook provisioning."},
			wfKey:   "itsm.access_provisioning", prio: "P3",
			slaHint: metadata.I18nText{ZhCN: "极速自动履约：< 30 分钟", EnUS: "Fast Auto-Provision: < 30 min"},
			spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "排查原因与目标主机", EnUS: "Reason & Target Host"}, Required: true},
				{Key: "duration_hours", Type: "select", Label: metadata.I18nText{ZhCN: "授权时长", EnUS: "Access Duration"}, DefaultValue: "4", Options: []catalog.QuestionOption{
					{Value: "2", Label: metadata.I18nText{ZhCN: "2 小时（应急排查）", EnUS: "2 Hours"}},
					{Value: "4", Label: metadata.I18nText{ZhCN: "4 小时（标准排障）", EnUS: "4 Hours"}},
					{Value: "24", Label: metadata.I18nText{ZhCN: "24 小时（跨日值守）", EnUS: "24 Hours"}},
				}},
			},
		},
	}

	for _, c := range catalogSeeds {
		nameB, _ := json.Marshal(c.name)
		descB, _ := json.Marshal(c.desc)
		slaB, _ := json.Marshal(c.slaHint)
		qsB, _ := json.Marshal(c.qs)
		qIns, aIns, _ := db.Builder().
			Insert("srv_catalog_item").
			Columns("id", "tenant_id", "code", "bundle_id", "category", "icon_key", "name_json", "description_json", "questionnaire_json", "workflow_key", "default_priority", "sla_hint_json", "spawn_incident", "enabled", "created_at_utc").
			Values(c.id, 1001, c.code, "itsm.incident", c.cat, c.icon, string(nameB), string(descB), string(qsB), c.wfKey, c.prio, string(slaB), c.spawnInc, 1, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, qIns, aIns...); err != nil {
			return fmt.Errorf("seed catalog item %s: %w", c.code, err)
		}
	}

	// 4. Submit 1 Realistic Live Service Request so Workflow Approval Inbox & Live DAG immediately shine
	_, err := catSvc.SubmitRequest(ctx1001, catalog.SubmitInput{
		CatalogItemID: 7101,
		Title:         "核心交易库 DB-PG-CORE 应急连接池扩容至 600",
		Priority:      "P1",
		PrimaryCIID:   3206, // DB-PG-CORE -> triggers CMDB topology owner traversal!
		Answers: map[string]any{
			"summary":       "核心交易库连接池扩容至 600",
			"env":           "PROD",
			"scale_gb":      600,
			"change_window": "今晚 23:00 - 00:30",
			"rollback_plan": "如主库 CPU > 85% 立即回退 PgBouncer max_client_conn 至 300",
		},
		RequesterUserID: 1502,
		RequesterName:   "张明（华东运维工程师）",
		OrgPath:         "/1001/1201/1202/",
		SiteRegion:      "CN-EAST",
	}, now.Add(-15*time.Minute))
	if err != nil {
		return fmt.Errorf("seed initial M4 catalog request: %w", err)
	}

	return nil
}
