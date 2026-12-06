package api

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/change"
	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/workflow"
)

// SeedM5ChangeAndAIData idempotently seeds configurable Change Category Policies (STANDARD/NORMAL/EMERGENCY),
// 2 demonstration Change Requests (with live CMDB CI attribute staging rows ready for commit verification),
// and default Pure-Go AI Gateway configuration.
func SeedM5ChangeAndAIData(ctx context.Context, db *dialect.ScopedDB) error {
	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{
		TenantID: DefaultDemoTenantID,
		ActorID:  "m5-seeder",
		Locale:   "zh-CN",
	})
	now := time.Now().UTC().Truncate(time.Second)

	// 1. Seed 3 Configurable Change Category Policies (STANDARD / NORMAL / EMERGENCY)
	for _, pol := range change.DefaultCategoryPolicies(DefaultDemoTenantID) {
		var exists int
		qChk, aChk, _ := db.Builder().Select("COUNT(1)").From("chg_category_policy").Where(sq.Eq{"tenant_id": DefaultDemoTenantID, "category": pol.Category}).ToSql()
		if err := db.GetTenant(ctx1001, &exists, qChk, aChk...); err == nil && exists > 0 {
			continue
		}
		dnB, _ := json.Marshal(pol.DisplayName)
		dsB, _ := json.Marshal(pol.Description)
		autoInt, cabInt := 0, 0
		if pol.AutoApprove {
			autoInt = 1
		}
		if pol.RequireCAB {
			cabInt = 1
		}
		qIns, aIns, _ := db.Builder().
			Insert("chg_category_policy").
			Columns("id", "tenant_id", "category", "display_name_json", "description_json", "workflow_key", "auto_approve", "require_cab", "default_risk_level", "lead_time_hours", "updated_by", "updated_at_utc").
			Values(db.NextID(), DefaultDemoTenantID, pol.Category, string(dnB), string(dsB), pol.WorkflowKey, autoInt, cabInt, pol.DefaultRiskLevel, pol.LeadTimeHours, "admin", now).
			ToSql()
		if err := db.ExecTenant(ctx1001, qIns, aIns...); err != nil {
			return fmt.Errorf("seed change policy %s: %w", pol.Category, err)
		}
	}

	// 2. Seed 2 realistic Change Requests ONLY if chg_request is empty (idempotent)
	var chgCnt int
	qChgCnt, aChgCnt, _ := db.Builder().Select("COUNT(1)").From("chg_request").Where(sq.Eq{"tenant_id": DefaultDemoTenantID}).ToSql()
	if err := db.GetTenant(ctx1001, &chgCnt, qChgCnt, aChgCnt...); err == nil && chgCnt == 0 {
		cmdbEng := cmdb.NewEngine(db)
		wfEng := workflow.NewEngine(db, cmdbEng)
		chgSvc := change.NewService(db, cmdbEng, wfEng)

		// Demo Change #1 (NORMAL): stages CPU & PG storage upgrade on DB-PG-CORE (3206) & VM-SH-DB-01 (3210)
		// Production CMDB stays untouched until Change closes!
		det1, err := chgSvc.CreateChange(ctx1001, change.CreateChangeInput{
			Title:              "常规变更：核心交易数据库宿主机 CPU 扩容至 96C 并调整主库存储至 16TB",
			Description:        "面向年终大促峰值流量，提前扩容上海金融专区数据库宿主机算力与 PostgreSQL 主库存储容量。属性变更先进入暂存表，变更验收关闭后再原子同步至 CMDB 生产库。",
			Category:           change.CategoryNormal,
			PlannedStartUTC:    now.Add(24 * time.Hour).Format(time.RFC3339),
			PlannedEndUTC:      now.Add(26 * time.Hour).Format(time.RFC3339),
			ImplementationPlan: "1. 主从切换至只读备库\n2. 宿主机 VM-SH-DB-01 弹性升配至 96 核\n3. DB-PG-CORE 卷组扩容至 16TB 并校验 WAL 同步",
			RollbackPlan:       "保留扩容前 LVM 快照，如延迟 > 20ms 立即切回原主节点并撤销暂存属性。",
			RequesterUserID:    1501,
			RequesterName:      "admin",
		}, now)
		if err != nil {
			return fmt.Errorf("seed demo change 1: %w", err)
		}
		if _, err := chgSvc.StageCIAttributes(ctx1001, det1.Change.ID, change.StageCIAttributesInput{
			CIID: 3210,
			Patch: change.CISnapshot{
				Name:            metadata.I18nText{ZhCN: "上海金融专区数据库宿主机 (96C)", EnUS: "Shanghai Finance DB Host (96C)"},
				LifecycleStatus: "ACTIVE",
				CustomFields:    map[string]any{"cpu_cores": 96, "upgrade_batch": "2026-Q4-PROMO"},
			},
		}, "admin", now); err != nil {
			return fmt.Errorf("seed staged ci 3210: %w", err)
		}
		if _, err := chgSvc.StageCIAttributes(ctx1001, det1.Change.ID, change.StageCIAttributesInput{
			CIID: 3206,
			Patch: change.CISnapshot{
				CustomFields: map[string]any{"storage_tb": 16, "db_engine": "PostgreSQL 16.5"},
			},
		}, "admin", now); err != nil {
			return fmt.Errorf("seed staged ci 3206: %w", err)
		}

		// Demo Change #2 (EMERGENCY): urgent payment gateway replica scale-out for Topology RCA correlation
		det2, err := chgSvc.CreateChange(ctx1001, change.CreateChangeInput{
			Title:              "紧急变更：支付网关集群扩容至 20 副本缓解峰值排队",
			Description:        "针对 P1 支付超时告警发起的应急扩容变更，变更窗口已锁定并关联核心支付网关 CI。",
			Category:           change.CategoryEmergency,
			PlannedStartUTC:    now.Add(-1 * time.Hour).Format(time.RFC3339),
			PlannedEndUTC:      now.Add(2 * time.Hour).Format(time.RFC3339),
			ImplementationPlan: "K8s HPA 最小副本数调升至 20，并开启连接池预热。",
			RollbackPlan:       "kubectl rollout undo 回滚至上一基线版本。",
			RequesterUserID:    1502,
			RequesterName:      "ops_east",
		}, now)
		if err != nil {
			return fmt.Errorf("seed demo change 2: %w", err)
		}
		_, _ = chgSvc.StageCIAttributes(ctx1001, det2.Change.ID, change.StageCIAttributesInput{
			CIID:  3203,
			Patch: change.CISnapshot{CustomFields: map[string]any{"replicas": 20}},
		}, "ops_east", now)
		_, _ = chgSvc.TransitionChange(ctx1001, det2.Change.ID, change.StateScheduled, "admin", "ECAB 应急放行", now)
	}

	// 3. Seed 3 Change Templates (2 PUBLIC + 1 PERSONAL owned by admin 1501)
	var tplCnt int
	qTplCnt, aTplCnt, _ := db.Builder().Select("COUNT(1)").From("chg_template").Where(sq.Eq{"tenant_id": DefaultDemoTenantID}).ToSql()
	if err := db.GetTenant(ctx1001, &tplCnt, qTplCnt, aTplCnt...); err == nil && tplCnt == 0 {
		cmdbEng := cmdb.NewEngine(db)
		wfEng := workflow.NewEngine(db, cmdbEng)
		chgSvc := change.NewService(db, cmdbEng, wfEng)
		_, _ = chgSvc.CreateTemplate(ctx1001, change.CreateTemplateInput{
			Name:                "标准变更 · 数据库季度小版本安全补丁",
			Description:         "适用于 PostgreSQL 主备集群例行安全补丁升级，内置标准回退步骤与多 CI 预关联。",
			Scope:               change.TemplateScopePublic,
			Category:            change.CategoryStandard,
			SummaryTemplate:     "【标准】PostgreSQL 核心交易库小版本安全补丁升级",
			DescriptionTemplate: "按季度基线对主从库执行小版本补丁升级，无业务中断。",
			Impact:              "4-Minor/Localized",
			Urgency:             "4-Low",
			Priority:            "P4",
			ChangeReason:        "Security Patch / 合规基线加固",
			LocationCompany:     "Apex Global",
			LocationSite:        "CN-East / Shanghai",
			ServiceName:         "在线支付核心服务",
			CoordinatorGroup:    "华东基础设施与 DBA 支持组",
			ImplementationPlan:  "1. 检查主备复制延迟 < 10ms\n2. 先升级只读备库并验证健康探针\n3. 优雅切换主备并升级原主库",
			RollbackPlan:        "保留原二进制目录与 LVM 快照，异常时 3 分钟内切回原主库。",
			DefaultCIIDs:        []int64{3206, 3210},
		}, 1501, "admin", now)
		_, _ = chgSvc.CreateTemplate(ctx1001, change.CreateTemplateInput{
			Name:                "常规变更 · 核心业务集群大促弹性扩容",
			Description:         "适用于支付网关与核心订单集群大促前算力扩容，含 CAB 会签与拓扑影响面检查。",
			Scope:               change.TemplateScopePublic,
			Category:            change.CategoryNormal,
			SummaryTemplate:     "【常规】核心支付与订单集群大促峰值弹性扩容",
			DescriptionTemplate: "同步提升应用副本数与数据库宿主算力，满足大促峰值 QPS。",
			Impact:              "2-Significant/Large",
			Urgency:             "2-High",
			Priority:            "P2",
			ChangeReason:        "Capacity Expansion / 容量扩容",
			LocationCompany:     "Apex Global",
			LocationSite:        "CN-East / Shanghai",
			ServiceName:         "在线支付核心服务",
			CoordinatorGroup:    "IT Change Advisory Board",
			ImplementationPlan:  "1. K8s 集群扩容 Worker 节点\n2. 支付网关与订单 API 副本数上调\n3. 压测验证 P99 延迟 < 50ms",
			RollbackPlan:        "通过 Helm rollback 恢复至变更前副本配置。",
			DefaultCIIDs:        []int64{3203, 3204, 3209},
		}, 1501, "admin", now)
		_, _ = chgSvc.CreateTemplate(ctx1001, change.CreateTemplateInput{
			Name:                "我的个人模板 · 紧急网关限流止血",
			Description:         "个人常用应急限流与副本扩容速建模板（仅本人可见）。",
			Scope:               change.TemplateScopePersonal,
			Category:            change.CategoryEmergency,
			SummaryTemplate:     "【紧急】支付网关异常流量熔断与应急扩容",
			DescriptionTemplate: "针对突发流量洪峰快速启动 ECAB 紧急变更。",
			Impact:              "1-Extensive/Widespread",
			Urgency:             "1-Critical",
			Priority:            "P1",
			ChangeReason:        "Emergency Incident Fix / 故障应急止血",
			LocationCompany:     "Apex Global",
			LocationSite:        "CN-East / Shanghai",
			ServiceName:         "在线支付核心服务",
			CoordinatorGroup:    "华东应急响应小组",
			ImplementationPlan:  "1. 调整 Redis 限流阈值\n2. 支付网关扩容至 24 副本",
			RollbackPlan:        "恢复原限流配置并回滚副本数。",
			DefaultCIIDs:        []int64{3203, 3207},
		}, 1501, "admin", now)
	}

	return nil
}
