package api

import (
	"context"
	"fmt"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/incident"
	"ops-platform/server/internal/kernel/sla"
)

// SeedM3IncidentAndSLAData idempotently seeds expr-driven SLA policies and
// realistic CMDB-linked incidents across lifecycle states for Tenant #1001 & #2002.
func SeedM3IncidentAndSLAData(ctx context.Context, db *dialect.ScopedDB) error {
	if db == nil {
		return nil
	}
	now := time.Now().UTC().Truncate(time.Second)

	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "m3-seeder"})
	var polCount int
	qCnt, argsCnt, _ := db.Builder().Select("COUNT(1)").From("sla_policy").Where(sq.Eq{"tenant_id": 1001}).ToSql()
	if err := db.GetTenant(ctx1001, &polCount, qCnt, argsCnt...); err != nil {
		return err
	}
	if polCount > 0 {
		return nil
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

	slaEng := sla.NewEngine(db)
	cmdbEng := cmdb.NewEngine(db)
	incSvc := incident.NewService(db, slaEng, cmdbEng)

	// 2. Seed 3 realistic CMDB-linked Incidents in Tenant #1001
	tBase := now.Add(-35 * time.Minute)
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
		CustomFields: map[string]any{
			"customer_impact_summary": "在线支付与全渠道订单提交延迟升高，暂无资损",
			"symptom_source":          "Prometheus AlertManager",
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
		CustomFields: map[string]any{
			"customer_impact_summary": "风控限流缓存偶发穿透，整体可用率 99.98%",
			"symptom_source":          "APM Trace",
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
		CustomFields: map[string]any{
			"customer_impact_summary": "硬件冗余降级，如断电将波及核心数据库及 2 项 Tier-0 服务",
			"symptom_source":          "IPMI / BMC Trap",
		},
		ActorName: "李华（华北站点审计员）",
	}, tBase.Add(18*time.Minute))
	if err != nil {
		return fmt.Errorf("seed inc3: %w", err)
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
		CustomFields:    map[string]any{"symptom_source": "CloudWatch"},
		ActorName:       "Subsidiary Admin",
	}, tBase)
	return err
}
