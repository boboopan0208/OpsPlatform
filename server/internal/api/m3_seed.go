package api

import (
	"context"
	"fmt"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/incident"
	"ops-platform/server/internal/kernel/license"
	"ops-platform/server/internal/kernel/sla"
)

// SeedM3IncidentAndSLAData idempotently seeds expr-driven SLA policies,
// realistic BMC-style CMDB-linked incidents across lifecycle states for Tenant #1001 & #2002,
// and an initial active Enterprise application license in sys_license.
func SeedM3IncidentAndSLAData(ctx context.Context, db *dialect.ScopedDB) error {
	if db == nil {
		return nil
	}
	now := time.Now().UTC().Truncate(time.Second)
	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "m3-seeder"})

	// 0. Always ensure an initial active Enterprise license exists (idempotent on upgraded DBs)
	if err := ensureDefaultLicense(ctx, db, now); err != nil {
		return fmt.Errorf("seed default license: %w", err)
	}

	var polCount int
	qCnt, argsCnt, _ := db.Builder().Select("COUNT(1)").From("sla_policy").Where(sq.Eq{"tenant_id": 1001}).ToSql()
	if err := db.GetTenant(ctx1001, &polCount, qCnt, argsCnt...); err != nil {
		return err
	}

	slaEng := sla.NewEngine(db)
	cmdbEng := cmdb.NewEngine(db)
	incSvc := incident.NewService(db, slaEng, cmdbEng)

	if polCount > 0 {
		// Upgrade existing M3 database smoothly: backfill customer/BMC fields and top-up demo console rows
		return backfillExistingM3Incidents(ctx1001, db, incSvc, now)
	}

	// 1. Seed expr-driven SLA Policies (Tenant #1001, bound to China Work Calendar 1301)
	policies1001 := []struct {
		id       int64
		code     string
		nameJSON string
		exprStr  string
		respMin  int64
		resMin   int64
		warnPct  int
		order    int
	}{
		{5001, "SLA_P1_CRITICAL", `{"zh-CN":"P1 重大故障极速 SLA（2小时解决）","en-US":"P1 Critical Fast-Track SLA (2h Resolve)"}`, `priority == "P1"`, 15, 120, 75, 10},
		{5002, "SLA_P2_HIGH", `{"zh-CN":"P2 高优生产事件 SLA（4小时解决）","en-US":"P2 High Production SLA (4h Resolve)"}`, `priority == "P2"`, 30, 240, 75, 20},
		{5003, "SLA_STANDARD", `{"zh-CN":"标准运维事件 SLA（8小时解决）","en-US":"Standard Incident SLA (8h Resolve)"}`, `true`, 60, 480, 75, 100},
	}
	for _, p := range policies1001 {
		q, args, _ := db.Builder().
			Insert("sla_policy").
			Columns("id", "tenant_id", "code", "name_json", "match_expr", "response_minutes", "resolve_minutes", "warn_percent", "schedule_id", "priority_order", "enabled", "created_at_utc").
			Values(p.id, 1001, p.code, p.nameJSON, p.exprStr, p.respMin, p.resMin, p.warnPct, 1301, p.order, 1, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed sla policy %s: %w", p.code, err)
		}
	}

	// 2. Seed 6 realistic CMDB-linked Incidents in Tenant #1001
	tBase := now.Add(-50 * time.Minute)
	inc1, err := incSvc.Create(ctx1001, incident.CreateInput{
		Title:           "核心交易 PostgreSQL 主库连接池饱和告警",
		Description:     "上海核心交易库 DB-PG-CORE 活跃连接数持续突破 92%，导致支付网关与订单 API 响应 P99 上升至 1.8s，需立即定位慢查询并执行连接池限流。",
		Priority:        "P1",
		RequesterUserID: 1501,
		AssigneeUserID:  1502,
		SupportGroupID:  1401,
		OrgPath:         "/1001/1201/1202/",
		SiteRegion:      "CN-EAST",
		PrimaryCIID:     3206, // DB-PG-CORE
		CustomerName:    "王芳（零售交易业务总监）",
		CustomerEmail:   "fang.wang@apexbank.cn",
		CustomerPhone:   "+86 138-0021-8801",
		IncidentType:    "USER_SERVICE_RESTORATION",
		ReportedSource:  "Prometheus AlertManager",
		Sentiment:       "NEGATIVE",
		ResolutionNote:  "临时将对账批量报表流量切流至只读从库，并调大 PgBouncer 连接池上限至 600。",
		MajorIncident:   true,
		CustomFields: map[string]any{
			"customer_impact_summary": "在线支付与全渠道订单提交延迟升高，暂无资损",
			"symptom_source":          "Prometheus AlertManager",
			"operational_category":    "数据库故障 / 连接池耗尽",
			"product_category":        "PostgreSQL 16 企业版",
		},
		ActorName: "平台管理员",
	}, tBase)
	if err != nil {
		return fmt.Errorf("seed inc1: %w", err)
	}
	_, _ = incSvc.Transition(ctx1001, inc1.Incident.ID, incident.StateInProgress, "华东二线已接单，正在拉取 pg_stat_activity 慢查询快照", "张明（华东运维工程师）", tBase.Add(5*time.Minute))
	_, _ = incSvc.AddActivity(ctx1001, inc1.Incident.ID, "张明（华东运维工程师）", "INTERNAL", "已确认是订单对账批量报表未走只读从库，准备将其切流至备库。", tBase.Add(12*time.Minute))

	inc2, err := incSvc.Create(ctx1001, incident.CreateInput{
		Title:           "会话限流 Redis 集群主从同步延迟波动",
		Description:     "监控发现 CACHE-REDIS-01 节点 replication lag 瞬时达到 420ms，当前已切换为等待业务方确认压测窗口（SLA 时钟已暂停）。",
		Priority:        "P2",
		RequesterUserID: 1502,
		AssigneeUserID:  1502,
		SupportGroupID:  1401,
		OrgPath:         "/1001/1201/1202/",
		SiteRegion:      "CN-EAST",
		PrimaryCIID:     3207, // CACHE-REDIS-01
		CustomerName:    "陈浩（风控产品经理）",
		CustomerEmail:   "hao.chen@apexbank.cn",
		CustomerPhone:   "+86 139-0021-5520",
		IncidentType:    "INFRASTRUCTURE_EVENT",
		ReportedSource:  "APM Trace",
		Sentiment:       "NEUTRAL",
		ResolutionNote:  "待业务窗口确认后执行大 Key 拆分与主从重同步。",
		CustomFields: map[string]any{
			"customer_impact_summary": "风控限流缓存偶发穿透，整体可用率 99.98%",
			"symptom_source":          "APM Trace",
			"operational_category":    "缓存服务 / 同步延迟",
			"product_category":        "Redis Cluster",
		},
		ActorName: "张明（华东运维工程师）",
	}, tBase.Add(8*time.Minute))
	if err != nil {
		return fmt.Errorf("seed inc2: %w", err)
	}
	_, _ = incSvc.Transition(ctx1001, inc2.Incident.ID, incident.StateInProgress, "开始排查 Redis 慢日志与大 Key", "张明（华东运维工程师）", tBase.Add(10*time.Minute))
	_, _ = incSvc.Transition(ctx1001, inc2.Incident.ID, incident.StatePending, "等待业务方反馈大 Key 清理维护窗口（触发免轮询 SLA 暂停）", "张明（华东运维工程师）", tBase.Add(20*time.Minute))

	_, err = incSvc.Create(ctx1001, incident.CreateInput{
		Title:           "上海金融专区宿主机 BMC 电源模块冗余预警",
		Description:     "VM-SH-DB-01 检测到 PSU-2 电源健康状态降级，当前单电源供电运行正常，需安排机房现场工程师备件更换。",
		Priority:        "P3",
		RequesterUserID: 1503,
		AssigneeUserID:  0,
		SupportGroupID:  1402,
		OrgPath:         "/1001/1203/",
		SiteRegion:      "CN-NORTH",
		PrimaryCIID:     3210, // VM-SH-DB-01
		CustomerName:    "刘强（机房基础设施主管）",
		CustomerEmail:   "qiang.liu@apexbank.cn",
		CustomerPhone:   "+86 136-0010-7788",
		IncidentType:    "INFRASTRUCTURE_RESTORATION",
		ReportedSource:  "IPMI / BMC Trap",
		Sentiment:       "NEUTRAL",
		CustomFields: map[string]any{
			"customer_impact_summary": "硬件冗余降级，如断电将波及核心数据库及 2 项 Tier-0 服务",
			"symptom_source":          "IPMI / BMC Trap",
			"operational_category":    "硬件故障 / 电源模块",
			"product_category":        "物理宿主机",
		},
		ActorName: "李华（华北站点审计员）",
	}, tBase.Add(18*time.Minute))
	if err != nil {
		return fmt.Errorf("seed inc3: %w", err)
	}

	if err := seedExtraDemoIncidents(ctx1001, incSvc, tBase); err != nil {
		return err
	}

	// 3. Seed Isolated Tenant #2002 (Subsidiary) SLA & Incident
	ctx2002 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 2002, ActorID: "m3-seeder"})
	qSubPol, argsSubPol, _ := db.Builder().
		Insert("sla_policy").
		Columns("id", "tenant_id", "code", "name_json", "match_expr", "response_minutes", "resolve_minutes", "warn_percent", "schedule_id", "priority_order", "enabled", "created_at_utc").
		Values(6001, 2002, "SUB_SLA_STD", `{"zh-CN":"子公司标准 SLA（4小时）","en-US":"Subsidiary Standard SLA (4h)"}`, `true`, 30, 240, 75, 2301, 10, 1, now).
		ToSql()
	if err := db.ExecTenant(ctx2002, qSubPol, argsSubPol...); err != nil {
		return err
	}
	_, err = incSvc.Create(ctx2002, incident.CreateInput{
		Title:           "SG Subsidiary Billing DB Slow Query Alert",
		Description:     "Tenant #2002 isolated incident linked to SUB-DB-PG-01.",
		Priority:        "P2",
		RequesterUserID: 2501,
		AssigneeUserID:  2501,
		SupportGroupID:  2401,
		OrgPath:         "/2002/",
		SiteRegion:      "APAC-SG",
		PrimaryCIID:     4202,
		CustomerName:    "Bobby Geeta",
		CustomerEmail:   "bobby.geeta@subsidiary.local",
		CustomerPhone:   "+65 6123-8899",
		ReportedSource:  "CloudWatch",
		Sentiment:       "NEUTRAL",
		CustomFields:    map[string]any{"symptom_source": "CloudWatch"},
		ActorName:       "Subsidiary Admin",
	}, tBase)
	return err
}

func seedExtraDemoIncidents(ctx1001 context.Context, incSvc *incident.Service, tBase time.Time) error {
	// Inc 4: P1 Network Packet Loss
	_, err := incSvc.Create(ctx1001, incident.CreateInput{
		Title:           "核心交易网关接口丢包率飙升与延迟抖动",
		Description:     "核心接入层端口监测到持续丢包率 4.2%，移动端理赔与网银支付提交偶发超时，需排查上联端口双工模式与光模块衰减。",
		Priority:        "P1",
		RequesterUserID: 1501,
		AssigneeUserID:  1501,
		SupportGroupID:  1401,
		OrgPath:         "/1001/1201/",
		SiteRegion:      "CN-EAST",
		PrimaryCIID:     3204,
		CustomerName:    "赵敏（网银渠道负责人）",
		CustomerEmail:   "min.zhao@apexbank.cn",
		CustomerPhone:   "+86 137-6100-4421",
		IncidentType:    "USER_SERVICE_RESTORATION",
		ReportedSource:  "Zabbix SNMP Trap",
		Sentiment:       "NEGATIVE",
		ResolutionNote:  "重置上联 Port-Channel 接口双工协商模式为千兆全双工后丢包率已清零。",
		MajorIncident:   true,
		CustomFields: map[string]any{
			"operational_category": "网络故障 / 端口丢包",
			"product_category":     "核心交换机 & 网关",
		},
		ActorName: "平台管理员",
	}, tBase.Add(22*time.Minute))
	if err != nil {
		return err
	}

	// Inc 5: P2 Mobile Portal Slow Loading
	_, err = incSvc.Create(ctx1001, incident.CreateInput{
		Title:           "移动端服务目录内容加载缓慢（首屏 > 4.5s）",
		Description:     "多位外勤工程师反馈移动 PWA 加载目录静态资源较慢，初步怀疑华东 CDN 边缘节点回源缓存失效。",
		Priority:        "P2",
		RequesterUserID: 1502,
		AssigneeUserID:  1502,
		SupportGroupID:  1401,
		OrgPath:         "/1001/1201/1202/",
		SiteRegion:      "CN-EAST",
		PrimaryCIID:     3202,
		CustomerName:    "周婷（华东客户经理）",
		CustomerEmail:   "ting.zhou@apexbank.cn",
		CustomerPhone:   "+86 135-0188-9023",
		IncidentType:    "USER_SERVICE_RESTORATION",
		ReportedSource:  "Direct Input",
		Sentiment:       "NEUTRAL",
		CustomFields: map[string]any{
			"operational_category": "应用性能 / 响应缓慢",
			"product_category":     "统一门户 PWA",
		},
		ActorName: "张明（华东运维工程师）",
	}, tBase.Add(28*time.Minute))
	if err != nil {
		return err
	}

	// Inc 6: P4 Low Priority Resolved Inquiry
	inc6, err := incSvc.Create(ctx1001, incident.CreateInput{
		Title:           "线上定价查询服务历史报表导出字段格式咨询",
		Description:     "业务财务人员申请确认定价服务 CSV 导出日期时区格式（UTC 与本地东八区转换规范）。",
		Priority:        "P4",
		RequesterUserID: 1503,
		AssigneeUserID:  1501,
		SupportGroupID:  1402,
		OrgPath:         "/1001/1203/",
		SiteRegion:      "CN-NORTH",
		PrimaryCIID:     3201,
		CustomerName:    "孙伟（财务核算专员）",
		CustomerEmail:   "wei.sun@apexbank.cn",
		CustomerPhone:   "+86 133-0100-3319",
		IncidentType:    "USER_SERVICE_REQUEST",
		ReportedSource:  "Email",
		Sentiment:       "POSITIVE",
		ResolutionNote:  "已向客户发送时区转换操作指引，并确认导出报表符合东八区审计规范。",
		CustomFields: map[string]any{
			"operational_category": "业务咨询 / 报表导出",
			"product_category":     "在线定价服务",
		},
		ActorName: "平台管理员",
	}, tBase.Add(34*time.Minute))
	if err != nil {
		return err
	}
	_, _ = incSvc.Transition(ctx1001, inc6.Incident.ID, incident.StateResolved, "已解答客户时区报表规范并获确认关闭", "平台管理员", tBase.Add(42*time.Minute))
	return nil
}

func backfillExistingM3Incidents(ctx1001 context.Context, db *dialect.ScopedDB, incSvc *incident.Service, now time.Time) error {
	// Backfill empty customer metadata on older M3 rows smoothly
	qBackfill, argsBackfill, _ := db.Builder().
		Update("itsm_incident").
		Set("customer_name", "王芳（核心业务客户）").
		Set("customer_email", "fang.wang@apexbank.cn").
		Set("customer_phone", "+86 138-0021-8801").
		Set("reported_source", "Prometheus / Direct Input").
		Where(sq.Eq{"tenant_id": 1001, "customer_name": ""}).
		ToSql()
	_ = db.ExecTenant(ctx1001, qBackfill, argsBackfill...)

	var incCnt int
	qCnt, argsCnt, _ := db.Builder().Select("COUNT(1)").From("itsm_incident").Where(sq.Eq{"tenant_id": 1001}).ToSql()
	if err := db.GetTenant(ctx1001, &incCnt, qCnt, argsCnt...); err != nil {
		return err
	}
	if incCnt < 6 {
		return seedExtraDemoIncidents(ctx1001, incSvc, now.Add(-45*time.Minute))
	}
	return nil
}

func ensureDefaultLicense(ctx context.Context, db *dialect.ScopedDB, now time.Time) error {
	pctx := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: license.PlatformTenantID, ActorID: "m3-seeder"})
	var cnt int
	qCnt, argsCnt, _ := db.Builder().Select("COUNT(1)").From("sys_license").Where(sq.Eq{"tenant_id": license.PlatformTenantID}).ToSql()
	if err := db.GetTenant(pctx, &cnt, qCnt, argsCnt...); err != nil {
		return err
	}
	if cnt > 0 {
		return nil
	}
	licSvc := license.NewService(db, "")
	_, err := licSvc.Generate(ctx, license.GenerateInput{
		CustomerOrg:  "默认企业客户（微创智能运维示范中心）",
		Edition:      "ENTERPRISE",
		MaxEngineers: 25,
		ValidDays:    365,
		SalesContact: license.DefaultSalesContact,
		Notes:        "系统初始化默认签发 1 年期 25 席位企业版许可（可在超级管理员入口重新签发或模拟到期测试）",
		IssuedBy:     "superadmin",
	}, now)
	return err
}
