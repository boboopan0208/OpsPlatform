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
// 2. Complete BMC DWP-style Service Catalog shelves (QUICK_ACTION, FAVORITE, TRENDING, ASSET) with richtext & conditional fields
// 3. Realistic End-User (employee_li) service requests auto-enriched for IT Engineer fulfillment workbench
func SeedM4CatalogAndWorkflowData(ctx context.Context, db *dialect.ScopedDB) error {
	if db == nil {
		return nil
	}
	now := time.Now().UTC().Truncate(time.Second)
	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "m4-seeder"})

	cmdbEng := cmdb.NewEngine(db)
	slaEng := sla.NewEngine(db)
	incSvc := incident.NewService(db, slaEng, cmdbEng)
	wfEng := workflow.NewEngine(db, cmdbEng)
	catSvc := catalog.NewService(db, wfEng, incSvc, slaEng)

	var defCnt int
	qCnt, aCnt, _ := db.Builder().Select("COUNT(1)").From("wf_definition").Where(sq.Eq{"tenant_id": 1001}).ToSql()
	if err := db.GetTenant(ctx1001, &defCnt, qCnt, aCnt...); err != nil {
		return err
	}

	if defCnt == 0 {
		// 1. Seed Full 7-Node Hybrid DAG: itsm.emergency_fulfillment
		fullDAG := workflow.DAGDefinition{
			Nodes: []workflow.NodeSpec{
				{ID: "start", Type: workflow.NodeStart, Label: metadata.I18nText{ZhCN: "自助门户提单", EnUS: "Portal Submit"}},
				{
					ID: "ai_check", Type: workflow.NodeAIAgent,
					Label:  metadata.I18nText{ZhCN: "OpsAI 风险初审", EnUS: "OpsAI Pre-Check"},
					Config: workflow.NodeConfig{PromptHint: "核验影响范围与变更窗口"},
				},
				{
					ID: "cond_env", Type: workflow.NodeCondition,
					Label: metadata.I18nText{ZhCN: "生产/常规分流", EnUS: "Env Tier Router"},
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
						SubTaskTitles:   []string{"IT 工程师核验并执行履约操作", "监控与合规团队验证结果"},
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
				{ID: "e4", Source: "cond_env", Target: "conn_webhook", Label: metadata.I18nText{ZhCN: "常规自动直通", EnUS: "Standard Fast Track"}, IsDefault: true},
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

		// 2. Seed Fast OR-Sign Access & Standard Fulfillment Workflow
		fastDAG := workflow.DAGDefinition{
			Nodes: []workflow.NodeSpec{
				{ID: "start", Type: workflow.NodeStart, Label: metadata.I18nText{ZhCN: "服务请求提交", EnUS: "Request Submitted"}},
				{
					ID: "appr_sec", Type: workflow.NodeApproval,
					Label: metadata.I18nText{ZhCN: "主管或签审批", EnUS: "Manager Any-One Approval"},
					Config: workflow.NodeConfig{
						ApprovalMode:    workflow.ApprovalAnyOne,
						AssigneeUserIDs: []int64{1501, 1502},
						DueWorkMinutes:  60,
					},
				},
				{
					ID: "conn_iam", Type: workflow.NodeConnector,
					Label: metadata.I18nText{ZhCN: "自动化下发 Webhook", EnUS: "Auto-Provision Webhook"},
					Config: workflow.NodeConfig{
						WebhookURL:             "https://automation.opsplatform.local/api/v1/provision",
						AsyncCallback:          false,
						GojaTransformTimeoutMs: 200,
						GojaScript:             "return { provisioned: true, requestNo: input.requestNo, category: input.category || 'STANDARD' };",
					},
				},
				{ID: "end", Type: workflow.NodeEnd, Label: metadata.I18nText{ZhCN: "履约完成", EnUS: "Completed"}},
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
			Name:        metadata.I18nText{ZhCN: "标准自助服务与权限极速审批流", EnUS: "Standard Self-Service & Access Fast Flow"},
			Description: metadata.I18nText{ZhCN: "支持或签（任一人通过即走）+ Goja 同步 Webhook 自动下发，可配置级联触发子流程。", EnUS: "Any-one approval + synchronous Goja Webhook auto-provisioning with optional child workflow cascade."},
			BundleID:    "itsm.incident",
			DAG:         fastDAG,
			UILayout:    fastLayout,
			CreatedBy:   "admin",
		}, now); err != nil {
			return fmt.Errorf("seed wf access_provisioning: %w", err)
		}
	}

	// Always ensure full BMC DWP shelf catalog items exist (handles upgraded DBs seamlessly!)
	if err := ensureDWPCatalogShelves(ctx1001, db, now); err != nil {
		return err
	}

	// Ensure realistic End-User requests exist so both End-User "My Requests" & IT "Service Requests" are populated
	var endUserReqCnt int
	qUR, aUR, _ := db.Builder().Select("COUNT(1)").From("srv_request").Where(sq.Eq{"tenant_id": 1001, "requester_user_id": 1504}).ToSql()
	if err := db.GetTenant(ctx1001, &endUserReqCnt, qUR, aUR...); err == nil && endUserReqCnt == 0 {
		_, _ = catSvc.SubmitRequest(ctx1001, catalog.SubmitInput{
			CatalogItemID: 7205, // VPN Access Request
			Title:         "申请上海总部出差期间企业 SSL VPN 远程接入权限",
			Priority:      "P2",
			PrimaryCIID:   3204,
			Answers: map[string]any{
				"summary":        "上海总部出差远程接入内网 OA 与财务系统",
				"duration_days":  "30",
				"business_notes": "<p>因 <strong>Q4 客户现场交付</strong> 需在华东外勤办公 30 天，申请开通 SSL VPN 远程接入。</p><ul><li>访问目标：内网 OA、Jira、企业邮箱</li><li>终端已安装最新企业杀毒软件</li></ul>",
			},
			RequesterUserID: 1504,
			RequesterName:   "李明（业务部门最终用户）",
			OrgPath:         "/1001/1201/1202/",
			SiteRegion:      "CN-EAST",
		}, now.Add(-25*time.Minute))

		_, _ = catSvc.SubmitRequest(ctx1001, catalog.SubmitInput{
			CatalogItemID: 7213, // Loan a Laptop
			Title:         "借用高性能测试笔记本一台（客户现场演示用）",
			Priority:      "P3",
			PrimaryCIID:   0,
			Answers: map[string]any{
				"summary":        "客户现场方案演示借用笔记本 7 天",
				"loan_days":      "7",
				"business_notes": "<p>下周二需赴北京客户现场进行 <em>OpsPlatform 架构演练</em>，申请借用 16G 内存以上笔记本一台。</p>",
			},
			RequesterUserID: 1504,
			RequesterName:   "李明（业务部门最终用户）",
			OrgPath:         "/1001/1201/1202/",
			SiteRegion:      "CN-EAST",
		}, now.Add(-10*time.Minute))
	}

	return nil
}

func ensureDWPCatalogShelves(ctx1001 context.Context, db *dialect.ScopedDB, now time.Time) error {
	// Update older M4 items (7101..7104) to align cleanly with DWP shelves
	qUpdOld, aUpdOld, _ := db.Builder().
		Update("srv_catalog_item").
		Set("section_group", "TRENDING").
		Set("visibility_scope", "IT_ONLY").
		Set("visible_roles_json", `["OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`).
		Where(sq.Eq{"tenant_id": 1001, "code": "CAT_DB_SCALE"}).ToSql()
	_ = db.ExecTenant(ctx1001, qUpdOld, aUpdOld...)

	type dwpSeed struct {
		id         int64
		code       string
		cat        string
		section    string
		icon       string
		name       metadata.I18nText
		desc       metadata.I18nText
		wfKey      string
		prio       string
		slaHint    metadata.I18nText
		slaCode    string
		trigType   string
		visScope   string
		visRoles   string
		sortOrder  int
		spawnInc   int
		qs         []catalog.QuestionSpec
	}

	seeds := []dwpSeed{
		// --- 4 Quick Action Hero Cards (matching BMC DWP Screenshot dark-blue tiles) ---
		{
			id: 7201, code: "DWP_REPORT_ISSUE", cat: "IT_SUPPORT", section: "QUICK_ACTION", icon: "wrench",
			name: metadata.I18nText{ZhCN: "应用故障申报", EnUS: "Report Application Issue"},
			desc: metadata.I18nText{ZhCN: "办公软件、ERP、邮箱或业务系统无法访问或报错？立即提交故障申报，系统自动分配 IT 支持组并生成事件单。", EnUS: "Report broken business apps, email, or slow systems. Automatically spawns a tracked IT Incident with SLA."},
			wfKey: "itsm.emergency_fulfillment", prio: "P2", slaCode: "SLA_P2_HIGH", trigType: "WORKFLOW_AND_INCIDENT",
			slaHint: metadata.I18nText{ZhCN: "响应 SLA：30 分钟内", EnUS: "Response SLA: < 30 min"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 10, spawnInc: 1,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "故障简述", EnUS: "Issue Summary"}, Placeholder: metadata.I18nText{ZhCN: "例如：财务报销系统登录提示 502", EnUS: "e.g., Expense portal 502 error"}, Required: true},
				{Key: "urgency", Type: "select", Label: metadata.I18nText{ZhCN: "影响紧急度", EnUS: "Urgency"}, DefaultValue: "P2", Required: true, Options: []catalog.QuestionOption{
					{Value: "P1", Label: metadata.I18nText{ZhCN: "紧急 — 整个部门无法办公", EnUS: "Critical — Department Outage"}},
					{Value: "P2", Label: metadata.I18nText{ZhCN: "高 — 关键业务受阻", EnUS: "High — Key Feature Blocked"}},
					{Value: "P3", Label: metadata.I18nText{ZhCN: "中 — 存在替代方案", EnUS: "Medium — Workaround Exists"}},
				}},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "详细现象与复现步骤（支持富文本格式）", EnUS: "Detailed Symptoms & Steps (Rich Text)"}, Required: true},
			},
		},
		{
			id: 7202, code: "DWP_PASSWORD_RESET", cat: "ACCESS", section: "QUICK_ACTION", icon: "key",
			name: metadata.I18nText{ZhCN: "账号密码重置", EnUS: "Password Reset"},
			desc: metadata.I18nText{ZhCN: "域账号、企业邮箱、SSO 或 VPN 密码锁定与重置，极速自助校验与自动下发。", EnUS: "Unlock or reset AD domain, email, SSO, or VPN credentials."},
			wfKey: "itsm.access_provisioning", prio: "P3", slaCode: "SLA_STANDARD", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "极速履约：15 分钟", EnUS: "Fast Fulfillment: 15 min"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 20, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "account_type", Type: "select", Label: metadata.I18nText{ZhCN: "需要重置的账号类型", EnUS: "Account System"}, DefaultValue: "SSO", Required: true, Options: []catalog.QuestionOption{
					{Value: "SSO", Label: metadata.I18nText{ZhCN: "企业统一单点登录 (SSO/AD)", EnUS: "Enterprise SSO / AD"}},
					{Value: "EMAIL", Label: metadata.I18nText{ZhCN: "企业邮箱账号", EnUS: "Corporate Email"}},
					{Value: "VPN", Label: metadata.I18nText{ZhCN: "SSL VPN 远程接入账号", EnUS: "SSL VPN Account"}},
				}},
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "工号 / 登录账号名", EnUS: "Employee ID / Username"}, Required: true},
			},
		},
		{
			id: 7203, code: "DWP_SOFTWARE_REQ", cat: "SOFTWARE", section: "QUICK_ACTION", icon: "package",
			name: metadata.I18nText{ZhCN: "办公软件申请", EnUS: "Software Request"},
			desc: metadata.I18nText{ZhCN: "申请安装正版办公、开发、设计或专业分析软件许可。", EnUS: "Request licensed office, developer, or creative software installation."},
			wfKey: "itsm.access_provisioning", prio: "P3", slaCode: "SLA_STANDARD", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "预计履约：2 工作小时", EnUS: "Est. Fulfillment: 2 Work Hours"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 30, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "software_name", Type: "select", Label: metadata.I18nText{ZhCN: "申请软件名称", EnUS: "Software Package"}, DefaultValue: "JetBrains", Required: true, Options: []catalog.QuestionOption{
					{Value: "JetBrains", Label: metadata.I18nText{ZhCN: "JetBrains 全家桶开发许可", EnUS: "JetBrains IDE License"}},
					{Value: "Visio", Label: metadata.I18nText{ZhCN: "Microsoft Visio 专业版", EnUS: "Microsoft Visio Pro"}},
					{Value: "Adobe", Label: metadata.I18nText{ZhCN: "Adobe Creative Cloud", EnUS: "Adobe Creative Cloud"}},
					{Value: "Other", Label: metadata.I18nText{ZhCN: "其他专业软件（动态填写名称）", EnUS: "Other Software"}},
				}},
				{Key: "custom_software", Type: "text", Label: metadata.I18nText{ZhCN: "其他软件名称与版本号", EnUS: "Specify Software Name & Version"}, Required: true, ShowWhen: &catalog.ShowWhenRule{Field: "software_name", Equals: "Other"}},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "业务使用说明（富文本）", EnUS: "Business Justification (Rich Text)"}, Required: false},
			},
		},
		{
			id: 7204, code: "DWP_CONTACT_IT", cat: "IT_SUPPORT", section: "QUICK_ACTION", icon: "headphones",
			name: metadata.I18nText{ZhCN: "联系 IT 服务台", EnUS: "Contact IT"},
			desc: metadata.I18nText{ZhCN: "不确定归属哪个分类？直接向 7×24 IT 服务台提问或预约现场工程师协助。", EnUS: "Not sure where to start? Reach out directly to the 24/7 IT Service Desk."},
			wfKey: "itsm.access_provisioning", prio: "P3", slaCode: "SLA_STANDARD", trigType: "WORKFLOW_AND_INCIDENT",
			slaHint: metadata.I18nText{ZhCN: "响应 SLA：30 分钟", EnUS: "Response SLA: 30 min"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 40, spawnInc: 1,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "咨询主题", EnUS: "Subject"}, Required: true},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "问题描述与期望协助方式（富文本）", EnUS: "Details (Rich Text)"}, Required: true},
			},
		},

		// --- Shelf 1: Favorite IT Requests (4 cards matching Screenshot) ---
		{
			id: 7205, code: "DWP_VPN_ACCESS", cat: "ACCESS", section: "FAVORITE", icon: "globe",
			name: metadata.I18nText{ZhCN: "VPN 远程接入申请", EnUS: "VPN Access Request"},
			desc: metadata.I18nText{ZhCN: "外勤、出差或居家办公员工申请开通企业安全 SSL VPN 远程接入权限。", EnUS: "Request secure corporate SSL VPN access for remote work or business travel."},
			wfKey: "itsm.access_provisioning", prio: "P2", slaCode: "SLA_P2_HIGH", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "预计履约：1 工作小时", EnUS: "Est. Fulfillment: 1 Work Hour"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 110, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "接入事由", EnUS: "Access Purpose"}, Required: true},
				{Key: "duration_days", Type: "select", Label: metadata.I18nText{ZhCN: "有效期限", EnUS: "Duration"}, DefaultValue: "30", Required: true, Options: []catalog.QuestionOption{
					{Value: "7", Label: metadata.I18nText{ZhCN: "7 天（短期出差）", EnUS: "7 Days"}},
					{Value: "30", Label: metadata.I18nText{ZhCN: "30 天（项目驻场）", EnUS: "30 Days"}},
					{Value: "180", Label: metadata.I18nText{ZhCN: "180 天（长期外勤）", EnUS: "180 Days"}},
				}},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "需访问的内网系统与补充说明（富文本）", EnUS: "Target Internal Systems (Rich Text)"}, Required: false},
			},
		},
		{
			id: 7206, code: "DWP_ENDUSER_SW", cat: "SOFTWARE", section: "FAVORITE", icon: "laptop",
			name: metadata.I18nText{ZhCN: "终端常用软件安装", EnUS: "End User Software Installation"},
			desc: metadata.I18nText{ZhCN: "为个人办公电脑推送安装标准正版客户端软件（Office、WPS、会议工具等）。", EnUS: "Automated installation of approved desktop applications on employee workstations."},
			wfKey: "itsm.access_provisioning", prio: "P3", slaCode: "SLA_STANDARD", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "预计履约：2 小时", EnUS: "Est. Fulfillment: 2 Hours"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 120, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "软件名称与电脑资产号", EnUS: "Software & Asset Tag"}, Required: true},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "安装备注（富文本）", EnUS: "Installation Notes"}, Required: false},
			},
		},
		{
			id: 7207, code: "DWP_ENT_SW", cat: "SOFTWARE", section: "FAVORITE", icon: "server",
			name: metadata.I18nText{ZhCN: "企业级专业软件部署", EnUS: "Enterprise Software Installation"},
			desc: metadata.I18nText{ZhCN: "面向研发与数据团队的企业级付费组件或集群客户端授权部署申请。", EnUS: "Deploy licensed enterprise software packages requiring license seat allocation."},
			wfKey: "itsm.emergency_fulfillment", prio: "P2", slaCode: "SLA_P2_HIGH", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "预计履约：4 工作小时", EnUS: "Est. Fulfillment: 4 Work Hours"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 130, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "软件名称与使用人数", EnUS: "Software & Seat Count"}, Required: true},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "部署环境与架构说明（富文本）", EnUS: "Deployment Details (Rich Text)"}, Required: true},
			},
		},
		{
			id: 7208, code: "DWP_ANTIVIRUS", cat: "IT_SUPPORT", section: "FAVORITE", icon: "shield",
			name: metadata.I18nText{ZhCN: "终端杀毒与安全基线更新", EnUS: "Update Antivirus"},
			desc: metadata.I18nText{ZhCN: "一键触发终端 EDR/杀毒病毒库更新与合规基线复查。", EnUS: "Trigger endpoint EDR / antivirus definition update and compliance re-scan."},
			wfKey: "itsm.access_provisioning", prio: "P4", slaCode: "SLA_STANDARD", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "预计履约：1 小时", EnUS: "Est. Fulfillment: 1 Hour"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 140, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "设备主机名 / 资产编号", EnUS: "Hostname / Asset Tag"}, Required: true},
			},
		},

		// --- Shelf 2: Top Trending IT Requests (4 cards matching Screenshot) ---
		{
			id: 7209, code: "DWP_IAM_ROOT", cat: "ACCESS", section: "TRENDING", icon: "shield",
			name: metadata.I18nText{ZhCN: "服务器 Root / 堡垒机权限申请", EnUS: "IAM Request for Server Root Access"},
			desc: metadata.I18nText{ZhCN: "申请受控服务器临时提权或堡垒机只读/运维会话权限，全程审计留痕。", EnUS: "Request audited temporary privileged or bastion access to target servers."},
			wfKey: "itsm.emergency_fulfillment", prio: "P2", slaCode: "SLA_P2_HIGH", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "安全会签：2 小时内", EnUS: "Security Approval: < 2h"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 210, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "目标主机与提权原因", EnUS: "Target Server & Reason"}, Required: true},
				{Key: "env", Type: "select", Label: metadata.I18nText{ZhCN: "环境级别", EnUS: "Environment"}, DefaultValue: "PROD", Required: true, Options: []catalog.QuestionOption{
					{Value: "PROD", Label: metadata.I18nText{ZhCN: "生产环境 (需拓扑会签)", EnUS: "Production (Quorum Required)"}},
					{Value: "UAT", Label: metadata.I18nText{ZhCN: "测试环境 (快速通道)", EnUS: "UAT / Staging"}},
				}},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "操作步骤与安全说明（富文本）", EnUS: "Operation Plan (Rich Text)"}, Required: true},
			},
		},
		{
			id: 7210, code: "DWP_USB_EXEMPT", cat: "NETWORK", section: "TRENDING", icon: "harddrive",
			name: metadata.I18nText{ZhCN: "USB 外设端口白名单豁免", EnUS: "USB Port Exemption"},
			desc: metadata.I18nText{ZhCN: "因业务数据导入或现场调试需要，申请临时开放笔记本 USB 存储端口。", EnUS: "Request temporary USB storage port exemption for approved business tasks."},
			wfKey: "itsm.access_provisioning", prio: "P3", slaCode: "SLA_STANDARD", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "预计履约：2 工作小时", EnUS: "Est. Fulfillment: 2 Work Hours"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 220, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "设备资产号与豁免天数", EnUS: "Asset Tag & Exemption Days"}, Required: true},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "业务合规理由（富文本）", EnUS: "Compliance Justification"}, Required: true},
			},
		},

		// --- Shelf 3: Loan / Order IT Asset (4 cards matching Screenshot) ---
		{
			id: 7213, code: "DWP_LOAN_LAPTOP", cat: "ASSET", section: "ASSET", icon: "laptop",
			name: metadata.I18nText{ZhCN: "办公笔记本电脑借用", EnUS: "Loan a Laptop"},
			desc: metadata.I18nText{ZhCN: "出差、会议演示或电脑维修期间申请借用备用笔记本电脑。", EnUS: "Borrow a spare corporate laptop during travel, demos, or hardware repair."},
			wfKey: "itsm.access_provisioning", prio: "P3", slaCode: "SLA_STANDARD", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "预计履约：4 工作小时", EnUS: "Est. Fulfillment: 4 Work Hours"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 310, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "借用用途", EnUS: "Loan Purpose"}, Required: true},
				{Key: "loan_days", Type: "select", Label: metadata.I18nText{ZhCN: "借用时长", EnUS: "Loan Duration"}, DefaultValue: "7", Required: true, Options: []catalog.QuestionOption{
					{Value: "3", Label: metadata.I18nText{ZhCN: "3 天", EnUS: "3 Days"}},
					{Value: "7", Label: metadata.I18nText{ZhCN: "7 天", EnUS: "7 Days"}},
					{Value: "30", Label: metadata.I18nText{ZhCN: "30 天", EnUS: "30 Days"}},
				}},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "配置要求与取机地点（富文本）", EnUS: "Hardware Specs & Pickup Site"}, Required: false},
			},
		},
		{
			id: 7214, code: "DWP_LOAN_VM", cat: "ASSET", section: "ASSET", icon: "cloud",
			name: metadata.I18nText{ZhCN: "临时测试虚拟机借用", EnUS: "Loan a Virtual Machine"},
			desc: metadata.I18nText{ZhCN: "自助申请短期开发、POC 验证或压测用途的云虚拟机实例。", EnUS: "Provision a temporary cloud VM for POC, staging, or load testing."},
			wfKey: "itsm.emergency_fulfillment", prio: "P3", slaCode: "SLA_STANDARD", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "预计履约：2 工作小时", EnUS: "Est. Fulfillment: 2 Work Hours"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 320, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "虚拟机用途与规格 (如 8C16G)", EnUS: "VM Purpose & Spec (e.g., 8C16G)"}, Required: true},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "网络与镜像要求（富文本）", EnUS: "OS Image & Network Notes"}, Required: false},
			},
		},
		{
			id: 7215, code: "DWP_ORDER_LAPTOP", cat: "ASSET", section: "ASSET", icon: "laptop",
			name: metadata.I18nText{ZhCN: "新购办公笔记本申领", EnUS: "Order a Laptop"},
			desc: metadata.I18nText{ZhCN: "新员工入职或到期更新换代，在线申领标准企业办公电脑。", EnUS: "Order a new corporate laptop for onboarding or lifecycle refresh."},
			wfKey: "itsm.emergency_fulfillment", prio: "P3", slaCode: "SLA_STANDARD", trigType: "WORKFLOW_ONLY",
			slaHint: metadata.I18nText{ZhCN: "预计履约：2 个工作日", EnUS: "Est. Fulfillment: 2 Business Days"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 330, spawnInc: 0,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "使用人姓名与成本中心", EnUS: "Recipient & Cost Center"}, Required: true},
				{Key: "model", Type: "select", Label: metadata.I18nText{ZhCN: "机型选择", EnUS: "Laptop Model"}, DefaultValue: "PRO_16", Required: true, Options: []catalog.QuestionOption{
					{Value: "STD_14", Label: metadata.I18nText{ZhCN: "轻薄商务本 (14寸 / 16G / 512G)", EnUS: "Ultrabook 14\" (16G/512G)"}},
					{Value: "PRO_16", Label: metadata.I18nText{ZhCN: "研发性能本 (16寸 / 32G / 1T)", EnUS: "Developer Pro 16\" (32G/1TB)"}},
				}},
			},
		},
		{
			id: 7216, code: "DWP_ORDER_VM", cat: "ASSET", section: "ASSET", icon: "server",
			name: metadata.I18nText{ZhCN: "生产云主机资源申领", EnUS: "Order a Virtual Machine"},
			desc: metadata.I18nText{ZhCN: "面向项目上线的正式生产云主机资源开通，自动对接 CMDB 资产入库。", EnUS: "Order production cloud VM capacity with automated CMDB CI registration."},
			wfKey: "itsm.emergency_fulfillment", prio: "P2", slaCode: "SLA_P2_HIGH", trigType: "WORKFLOW_AND_INCIDENT",
			slaHint: metadata.I18nText{ZhCN: "预计履约：4 工作小时", EnUS: "Est. Fulfillment: 4 Work Hours"},
			visScope: "ALL_USERS", visRoles: `["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]`, sortOrder: 340, spawnInc: 1,
			qs: []catalog.QuestionSpec{
				{Key: "summary", Type: "text", Label: metadata.I18nText{ZhCN: "项目名称与主机数量", EnUS: "Project & VM Count"}, Required: true},
				{Key: "env", Type: "select", Label: metadata.I18nText{ZhCN: "部署环境", EnUS: "Environment"}, DefaultValue: "PROD", Required: true, Options: []catalog.QuestionOption{
					{Value: "PROD", Label: metadata.I18nText{ZhCN: "生产环境 (PROD)", EnUS: "Production (PROD)"}},
					{Value: "UAT", Label: metadata.I18nText{ZhCN: "预发环境 (UAT)", EnUS: "Staging (UAT)"}},
				}},
				{Key: "business_notes", Type: "richtext", Label: metadata.I18nText{ZhCN: "拓扑架构与端口说明（富文本）", EnUS: "Architecture & Ports (Rich Text)"}, Required: true},
			},
		},
	}

	for _, s := range seeds {
		var exists int
		qChk, aChk, _ := db.Builder().Select("COUNT(1)").From("srv_catalog_item").Where(sq.Eq{"tenant_id": 1001, "code": s.code}).ToSql()
		if err := db.GetTenant(ctx1001, &exists, qChk, aChk...); err == nil && exists > 0 {
			continue
		}
		nameB, _ := json.Marshal(s.name)
		descB, _ := json.Marshal(s.desc)
		slaB, _ := json.Marshal(s.slaHint)
		qsB, _ := json.Marshal(s.qs)
		qIns, aIns, _ := db.Builder().
			Insert("srv_catalog_item").
			Columns(
				"id", "tenant_id", "code", "bundle_id", "category", "section_group", "icon_key",
				"name_json", "description_json", "questionnaire_json", "workflow_key", "default_priority",
				"sla_hint_json", "sla_policy_code", "trigger_target_type", "visibility_scope",
				"visible_roles_json", "sort_order", "spawn_incident", "enabled", "created_at_utc",
			).
			Values(
				s.id, 1001, s.code, "itsm.incident", s.cat, s.section, s.icon,
				string(nameB), string(descB), string(qsB), s.wfKey, s.prio,
				string(slaB), s.slaCode, s.trigType, s.visScope,
				s.visRoles, s.sortOrder, s.spawnInc, 1, now,
			).ToSql()
		if err := db.ExecTenant(ctx1001, qIns, aIns...); err != nil {
			return fmt.Errorf("seed dwp item %s: %w", s.code, err)
		}
	}

	// 4. Seed 2 realistic End-User Portal announcements (1 currently ACTIVE, 1 SCHEDULED future)
	annSeeds := []struct {
		id      int64
		title   metadata.I18nText
		content metadata.I18nText
		level   string
		pinned  int
		start   time.Time
		end     time.Time
	}{
		{
			id: 7301,
			title: metadata.I18nText{
				ZhCN: "企业 SSL VPN 专线扩容完成，支持自助极速开通远程办公权限",
				EnUS: "Corporate SSL VPN Capacity Upgraded — Instant Self-Service Available",
			},
			content: metadata.I18nText{
				ZhCN: "华东与华北接入网关已完成带宽翻倍扩容，员工可直接通过下方「VPN 远程接入申请」提交工单，系统将在 1 工作小时内自动开通。",
				EnUS: "East & North China VPN gateways are upgraded. Submit a VPN Access Request below for automated 1-hour fulfillment.",
			},
			level:  "INFO",
			pinned: 1,
			start:  time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC),
			end:    time.Date(2027, 12, 31, 23, 59, 59, 0, time.UTC),
		},
		{
			id: 7302,
			title: metadata.I18nText{
				ZhCN: "核心财务系统季度巡检窗口预告（未到显示日期，门户自动隐藏）",
				EnUS: "Scheduled Quarterly Finance Cluster Maintenance (Future — Hidden Until Start Date)",
			},
			content: metadata.I18nText{
				ZhCN: "本公告演示日期排期控制：仅当进入 2027-06-01 至 2027-06-15 区间时才会向最终用户展示。",
				EnUS: "Demonstrates date-window gating: hidden from End Users until 2027-06-01 through 2027-06-15.",
			},
			level:  "MAINTENANCE",
			pinned: 0,
			start:  time.Date(2027, 6, 1, 0, 0, 0, 0, time.UTC),
			end:    time.Date(2027, 6, 15, 23, 59, 59, 0, time.UTC),
		},
	}
	for _, a := range annSeeds {
		var exists int
		qChk, aChk, _ := db.Builder().Select("COUNT(1)").From("portal_announcement").Where(sq.Eq{"tenant_id": 1001, "id": a.id}).ToSql()
		if err := db.GetTenant(ctx1001, &exists, qChk, aChk...); err == nil && exists > 0 {
			continue
		}
		tB, _ := json.Marshal(a.title)
		cB, _ := json.Marshal(a.content)
		qIns, aIns, _ := db.Builder().
			Insert("portal_announcement").
			Columns("id", "tenant_id", "title_json", "content_json", "level", "pinned", "start_date_utc", "end_date_utc", "enabled", "created_by", "created_at_utc", "updated_at_utc").
			Values(a.id, 1001, string(tB), string(cB), a.level, a.pinned, a.start, a.end, 1, "admin", now, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, qIns, aIns...); err != nil {
			return fmt.Errorf("seed portal announcement %d: %w", a.id, err)
		}
	}
	return nil
}
