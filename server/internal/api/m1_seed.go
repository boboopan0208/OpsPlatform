package api

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/auth"
	"ops-platform/server/internal/kernel/authz"
	"ops-platform/server/internal/kernel/calendar"
	"ops-platform/server/internal/kernel/dialect"
)

// SeedM1DemoData idempotently seeds two isolated tenants (#1001 demo & #2002 subsidiary),
// multi-timezone sites, org hierarchy, support groups, China work calendars with
// statutory holidays & weekend MAKEUP_WORKDAY overrides, OIDC config, atomic role bindings,
// L3 ticket participants, and ScopeWeaver verification records.
func SeedM1DemoData(ctx context.Context, db *dialect.ScopedDB) error {
	if db == nil {
		return nil
	}
	now := time.Now().UTC().Truncate(time.Second)

	// 1. Seed Tenants
	if err := db.UpsertTenant(ctx, dialect.TenantRecord{
		ID:              1001,
		Code:            "demo",
		NameJSON:        `{"zh-CN":"默认演示租户（集团总部）","en-US":"Demo Tenant (Group HQ)"}`,
		DefaultTimezone: "Asia/Shanghai",
		Status:          "ACTIVE",
	}, now); err != nil {
		return fmt.Errorf("seed tenant 1001: %w", err)
	}
	if err := db.UpsertTenant(ctx, dialect.TenantRecord{
		ID:              2002,
		Code:            "subsidiary",
		NameJSON:        `{"zh-CN":"独立子公司租户（L0 隔离演示）","en-US":"Subsidiary Tenant (L0 Isolation)"}`,
		DefaultTimezone: "Asia/Singapore",
		Status:          "ACTIVE",
	}, now); err != nil {
		return fmt.Errorf("seed tenant 2002: %w", err)
	}

	// Check if tenant 1001 users are already seeded
	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "m1-seeder"})
	var userCount int
	qCnt, argsCnt, _ := db.Builder().Select("COUNT(1)").From("iam_user").Where(sq.Eq{"tenant_id": 1001}).ToSql()
	if err := db.GetTenant(ctx1001, &userCount, qCnt, argsCnt...); err != nil {
		return err
	}
	if userCount > 0 {
		// Always ensure Super Admin, End User, and Enterprise Companies/Roles exist even on upgraded databases
		if err := ensureSuperAdminUser(ctx1001, db, now); err != nil {
			return err
		}
		if err := ensureEndUserPersona(ctx1001, db, now); err != nil {
			return err
		}
		if err := ensureEnterpriseCompaniesAndRoles(ctx1001, db, now); err != nil {
			return err
		}
		return ensureDefaultPasswordsInitializedToAdmin(ctx, db, now)
	}

	// 2. Seed Sites (Tenant 1001)
	sites1001 := []struct {
		id         int64
		code       string
		nameJSON   string
		regionCode string
		tz         string
	}{
		{1101, "SH-HQ", `{"zh-CN":"上海总部站点","en-US":"Shanghai HQ Site"}`, "CN-EAST", "Asia/Shanghai"},
		{1102, "BJ-DC", `{"zh-CN":"北京华北数据中心","en-US":"Beijing North DC"}`, "CN-NORTH", "Asia/Shanghai"},
		{1103, "SG-APAC", `{"zh-CN":"新加坡亚太枢纽","en-US":"Singapore APAC Hub"}`, "APAC-SG", "Asia/Singapore"},
		{1104, "NY-US", `{"zh-CN":"纽约北美站点","en-US":"New York US Site"}`, "US-EAST", "America/New_York"},
	}
	for _, s := range sites1001 {
		q, args, _ := db.Builder().
			Insert("core_site").
			Columns("id", "tenant_id", "code", "name_json", "region_code", "timezone", "created_at_utc").
			Values(s.id, 1001, s.code, s.nameJSON, s.regionCode, s.tz, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed site %s: %w", s.code, err)
		}
	}

	// 3. Seed Org Units (Materialized Path)
	orgs1001 := []struct {
		id       int64
		parentID int64
		path     string
		code     string
		nameJSON string
		siteID   int64
	}{
		{1200, 0, "/1001/", "ORG_HQ", `{"zh-CN":"智能运维服务总部","en-US":"AIOps Service HQ"}`, 1101},
		{1201, 1200, "/1001/1201/", "ORG_EAST", `{"zh-CN":"华东运维事业部","en-US":"East China Operations"}`, 1101},
		{1202, 1201, "/1001/1201/1202/", "ORG_SH_APP", `{"zh-CN":"上海核心应用运维部","en-US":"Shanghai Core App Ops"}`, 1101},
		{1203, 1200, "/1001/1203/", "ORG_NORTH", `{"zh-CN":"华北基础架构中心","en-US":"North China Infra Center"}`, 1102},
		{1204, 1200, "/1001/1204/", "ORG_APAC", `{"zh-CN":"海外亚太运维部","en-US":"APAC Global Operations"}`, 1103},
	}
	for _, o := range orgs1001 {
		q, args, _ := db.Builder().
			Insert("core_org_unit").
			Columns("id", "tenant_id", "parent_id", "org_path", "code", "name_json", "site_id", "created_at_utc").
			Values(o.id, 1001, o.parentID, o.path, o.code, o.nameJSON, o.siteID, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed org %s: %w", o.code, err)
		}
	}

	// 4. Seed Work Schedules & China Statutory Holidays + Makeup Workdays
	cnShifts := map[int][]calendar.ShiftSegment{
		1: calendar.StandardChinaWorkShifts(),
		2: calendar.StandardChinaWorkShifts(),
		3: calendar.StandardChinaWorkShifts(),
		4: calendar.StandardChinaWorkShifts(),
		5: calendar.StandardChinaWorkShifts(),
	}
	cnShiftsJSON, _ := json.Marshal(cnShifts)

	usShifts := map[int][]calendar.ShiftSegment{
		1: {{Start: "09:00", End: "17:00"}},
		2: {{Start: "09:00", End: "17:00"}},
		3: {{Start: "09:00", End: "17:00"}},
		4: {{Start: "09:00", End: "17:00"}},
		5: {{Start: "09:00", End: "17:00"}},
	}
	usShiftsJSON, _ := json.Marshal(usShifts)

	schedules1001 := []struct {
		id         int64
		code       string
		nameJSON   string
		tz         string
		shiftsJSON string
	}{
		{1301, "CN_STD_5X7_5", `{"zh-CN":"中国标准工作日历（午休扣减+调休补班）","en-US":"China Standard Calendar (Lunch & Makeup)"}`, "Asia/Shanghai", string(cnShiftsJSON)},
		{1302, "US_EAST_5X8", `{"zh-CN":"北美东部标准班次（5x8）","en-US":"US East Standard Shifts (5x8)"}`, "America/New_York", string(usShiftsJSON)},
	}
	for _, sc := range schedules1001 {
		q, args, _ := db.Builder().
			Insert("core_work_schedule").
			Columns("id", "tenant_id", "code", "name_json", "timezone", "weekly_shifts_json", "created_at_utc").
			Values(sc.id, 1001, sc.code, sc.nameJSON, sc.tz, sc.shiftsJSON, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed schedule %s: %w", sc.code, err)
		}
	}

	stdShiftsJSON, _ := json.Marshal(calendar.StandardChinaWorkShifts())
	overrides1001 := []struct {
		id         int64
		date       string
		ovType     calendar.OverrideType
		shiftsJSON string
		reasonJSON string
	}{
		{1351, "2026-09-26", calendar.OverrideMakeupWorkday, string(stdShiftsJSON), `{"zh-CN":"国庆节前周六调休补班","en-US":"Pre-National Day Saturday Makeup Workday"}`},
		{1352, "2026-10-01", calendar.OverrideHoliday, "[]", `{"zh-CN":"国庆节法定节假日（第1天）","en-US":"National Day Statutory Holiday (Day 1)"}`},
		{1353, "2026-10-02", calendar.OverrideHoliday, "[]", `{"zh-CN":"国庆节法定节假日（第2天）","en-US":"National Day Statutory Holiday (Day 2)"}`},
		{1354, "2026-10-05", calendar.OverrideHoliday, "[]", `{"zh-CN":"国庆节法定调休假","en-US":"National Day Statutory Holiday"}`},
		{1355, "2026-10-06", calendar.OverrideHoliday, "[]", `{"zh-CN":"国庆节法定调休假","en-US":"National Day Statutory Holiday"}`},
		{1356, "2026-10-07", calendar.OverrideHoliday, "[]", `{"zh-CN":"国庆节法定调休假","en-US":"National Day Statutory Holiday"}`},
		{1357, "2026-10-10", calendar.OverrideMakeupWorkday, string(stdShiftsJSON), `{"zh-CN":"国庆节后周六调休补班","en-US":"Post-National Day Saturday Makeup Workday"}`},
	}
	for _, ov := range overrides1001 {
		q, args, _ := db.Builder().
			Insert("core_schedule_override").
			Columns("id", "tenant_id", "schedule_id", "override_date", "override_type", "shifts_json", "reason_json", "created_at_utc").
			Values(ov.id, 1001, 1301, ov.date, string(ov.ovType), ov.shiftsJSON, ov.reasonJSON, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed override %s: %w", ov.date, err)
		}
	}

	// 5. Seed Support Groups
	sgs1001 := []struct {
		id         int64
		orgID      int64
		code       string
		nameJSON   string
		siteID     int64
		scheduleID int64
	}{
		{1401, 1202, "SG_EAST_L2", `{"zh-CN":"华东二线应用支持组","en-US":"East China L2 App Support"}`, 1101, 1301},
		{1402, 1203, "SG_NORTH_INFRA", `{"zh-CN":"华北基础架构支持组","en-US":"North China Infra Support"}`, 1102, 1301},
		{1403, 1204, "SG_APAC_NOC", `{"zh-CN":"亚太跨境监控支持组","en-US":"APAC Cross-Border NOC"}`, 1103, 1302},
	}
	for _, sg := range sgs1001 {
		q, args, _ := db.Builder().
			Insert("core_support_group").
			Columns("id", "tenant_id", "org_unit_id", "code", "name_json", "site_id", "schedule_id", "created_at_utc").
			Values(sg.id, 1001, sg.orgID, sg.code, sg.nameJSON, sg.siteID, sg.scheduleID, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed support group %s: %w", sg.code, err)
		}
	}

	// 6. Seed Users (all initialized to default password "admin", editable later)
	defaultHash, _ := auth.HashPassword("admin")
	adminHash := defaultHash
	opsHash := defaultHash
	auditHash := defaultHash

	users1001 := []struct {
		id       int64
		username string
		email    string
		nameJSON string
		hash     string
		orgID    int64
		siteID   int64
		prefTZ   string
		locale   string
	}{
		{1501, "admin", "admin@opsplatform.local", `{"zh-CN":"平台管理员","en-US":"Platform Admin"}`, adminHash, 1200, 1101, "", "zh-CN"},
		{1502, "ops_east", "ops.east@opsplatform.local", `{"zh-CN":"张明（华东运维工程师）","en-US":"Ming Zhang (East Ops Engineer)"}`, opsHash, 1202, 1101, "Asia/Tokyo", "zh-CN"},
		{1503, "auditor_bj", "auditor.bj@opsplatform.local", `{"zh-CN":"李华（华北站点审计员）","en-US":"Hua Li (North Site Auditor)"}`, auditHash, 1203, 1102, "", "zh-CN"},
	}
	for _, u := range users1001 {
		q, args, _ := db.Builder().
			Insert("iam_user").
			Columns("id", "tenant_id", "username", "email", "display_name_json", "password_hash", "org_unit_id", "site_id", "preferred_timezone", "preferred_locale", "oidc_subject", "status", "created_at_utc").
			Values(u.id, 1001, u.username, u.email, u.nameJSON, u.hash, u.orgID, u.siteID, u.prefTZ, u.locale, "", "ACTIVE", now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed user %s: %w", u.username, err)
		}
	}

	// Support group memberships
	sgMembers := []struct {
		id     int64
		sgID   int64
		userID int64
		role   string
	}{
		{1551, 1401, 1502, "LEAD"},
		{1552, 1402, 1503, "MEMBER"},
	}
	for _, m := range sgMembers {
		q, args, _ := db.Builder().
			Insert("iam_support_group_member").
			Columns("id", "tenant_id", "support_group_id", "user_id", "member_role", "created_at_utc").
			Values(m.id, 1001, m.sgID, m.userID, m.role, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return err
		}
	}

	// 7. Seed Atomic (Subject, Role, DataScope) Role Bindings
	bindings1001 := []authz.RoleBinding{
		{ID: 1581, TenantID: 1001, SubjectType: "USER", SubjectID: 1501, RoleCode: "TENANT_ADMIN", ScopeType: authz.ScopeTenantAll, ScopeValue: "*"},
		{ID: 1582, TenantID: 1001, SubjectType: "USER", SubjectID: 1502, RoleCode: "OPS_ENGINEER", ScopeType: authz.ScopeOrgSubtree, ScopeValue: "/1001/1201/"},
		{ID: 1583, TenantID: 1001, SubjectType: "SUPPORT_GROUP", SubjectID: 1401, RoleCode: "OPS_ENGINEER", ScopeType: authz.ScopeSupportGroup, ScopeValue: "1401"},
		{ID: 1584, TenantID: 1001, SubjectType: "USER", SubjectID: 1503, RoleCode: "SITE_AUDITOR", ScopeType: authz.ScopeSiteRegion, ScopeValue: "CN-NORTH"},
	}
	for _, b := range bindings1001 {
		q, args, _ := db.Builder().
			Insert("iam_role_binding").
			Columns("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value", "created_at_utc").
			Values(b.ID, b.TenantID, b.SubjectType, b.SubjectID, b.RoleCode, string(b.ScopeType), b.ScopeValue, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return err
		}
	}

	// 8. Seed OIDC Provider (Tenant 1001)
	qOIDC, argsOIDC, _ := db.Builder().
		Insert("iam_oidc_provider").
		Columns("id", "tenant_id", "code", "display_name_json", "issuer_url", "client_id", "redirect_url", "scopes", "enabled", "created_at_utc").
		Values(1701, 1001, "corp-sso", `{"zh-CN":"企业统一身份认证（OIDC SSO）","en-US":"Enterprise Unified SSO (OIDC)"}`, "https://sso.opsplatform.example.com", "opsplatform-portal-pwa", "http://localhost:8080/api/v1/auth/oidc/callback", "openid profile email", 1, now).
		ToSql()
	if err := db.ExecTenant(ctx1001, qOIDC, argsOIDC...); err != nil {
		return err
	}

	// 9. Seed ScopeWeaver Verification Records (Tenant 1001) + L3 Participant
	records1001 := []struct {
		id        int64
		no        string
		titleJSON string
		state     string
		orgPath   string
		sgID      int64
		region    string
		classPath string
		ciID      int64
		phone     string
		cost      string
	}{
		{1601, "OPS-SH-001", `{"zh-CN":"上海核心交易网关延迟波动排查","en-US":"Shanghai Core Trading Gateway Latency Investigation"}`, "OPEN", "/1001/1201/1202/", 1401, "CN-EAST", "/BaseElement/Compute/VirtualMachine/", 9001, "13812345678", "RMB 42,000"},
		{1602, "OPS-BJ-002", `{"zh-CN":"北京主数据库安全合规基线审计","en-US":"Beijing Primary DB Security Baseline Audit"}`, "CLOSED", "/1001/1203/", 1402, "CN-NORTH", "/BaseElement/Database/PostgreSQL/", 9002, "13987654321", "RMB 118,500"},
		{1603, "OPS-SG-003", `{"zh-CN":"新加坡跨境专线协同排查（L3 关注单）","en-US":"Singapore Cross-Border Link Collab (L3 Watchlist)"}`, "IN_PROGRESS", "/1001/1204/", 1403, "APAC-SG", "/BaseElement/Network/LoadBalancer/", 9003, "13700009999", "RMB 65,000"},
		{1604, "OPS-BJ-004", `{"zh-CN":"华北灾备集群容灾切换演练","en-US":"North China DR Cluster Failover Drill"}`, "OPEN", "/1001/1203/", 1402, "CN-NORTH", "/BaseElement/Compute/Cluster/", 9004, "13655554444", "RMB 93,000"},
	}
	for _, r := range records1001 {
		q, args, _ := db.Builder().
			Insert("iam_scope_demo_record").
			Columns("id", "tenant_id", "record_no", "title_json", "state", "org_path", "support_group_id", "site_region", "cmdb_class_path", "cmdb_ci_id", "owner_phone", "internal_cost", "created_at_utc").
			Values(r.id, 1001, r.no, r.titleJSON, r.state, r.orgPath, r.sgID, r.region, r.classPath, r.ciID, r.phone, r.cost, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return err
		}
	}

	// L3 ticket_participant: ops_east (1502) is WATCHLIST participant on OPS-SG-003 (1603)
	qPart, argsPart, _ := db.Builder().
		Insert("ticket_participant").
		Columns("id", "tenant_id", "entity_ref", "record_id", "user_id", "participation_role", "created_at_utc").
		Values(1651, 1001, "iam.demo:scope_record", 1603, 1502, "WATCHLIST", now).
		ToSql()
	if err := db.ExecTenant(ctx1001, qPart, argsPart...); err != nil {
		return err
	}

	// 10. Seed Tenant #2002 (Subsidiary — L0 Tenant Hard Isolation Proof)
	ctx2002 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 2002, ActorID: "m1-seeder"})
	subHash, _ := auth.HashPassword("admin")

	seed2002 := []struct {
		builder sq.InsertBuilder
	}{
		{db.Builder().Insert("core_site").Columns("id", "tenant_id", "code", "name_json", "region_code", "timezone", "created_at_utc").Values(2101, 2002, "SG-SUB", `{"zh-CN":"新加坡子公司主站点","en-US":"Singapore Subsidiary Site"}`, "APAC-SG", "Asia/Singapore", now)},
		{db.Builder().Insert("core_org_unit").Columns("id", "tenant_id", "parent_id", "org_path", "code", "name_json", "site_id", "created_at_utc").Values(2200, 2002, 0, "/2002/", "SUB_HQ", `{"zh-CN":"新加坡子公司运维中心","en-US":"Singapore Subsidiary Ops"}`, 2101, now)},
		{db.Builder().Insert("core_work_schedule").Columns("id", "tenant_id", "code", "name_json", "timezone", "weekly_shifts_json", "created_at_utc").Values(2301, 2002, "SG_STD_5X8", `{"zh-CN":"新加坡标准工作日历","en-US":"Singapore Standard Calendar"}`, "Asia/Singapore", string(cnShiftsJSON), now)},
		{db.Builder().Insert("core_support_group").Columns("id", "tenant_id", "org_unit_id", "code", "name_json", "site_id", "schedule_id", "created_at_utc").Values(2401, 2002, 2200, "SG_SUB_OPS", `{"zh-CN":"子公司核心运维组","en-US":"Subsidiary Core Ops Group"}`, 2101, 2301, now)},
		{db.Builder().Insert("iam_user").Columns("id", "tenant_id", "username", "email", "display_name_json", "password_hash", "org_unit_id", "site_id", "preferred_timezone", "preferred_locale", "oidc_subject", "status", "created_at_utc").Values(2501, 2002, "sub_admin", "admin@subsidiary.local", `{"zh-CN":"子公司管理员","en-US":"Subsidiary Admin"}`, subHash, 2200, 2101, "", "en-US", "", "ACTIVE", now)},
		{db.Builder().Insert("iam_role_binding").Columns("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value", "created_at_utc").Values(2581, 2002, "USER", 2501, "TENANT_ADMIN", string(authz.ScopeTenantAll), "*", now)},
		{db.Builder().Insert("iam_scope_demo_record").Columns("id", "tenant_id", "record_no", "title_json", "state", "org_path", "support_group_id", "site_region", "cmdb_class_path", "cmdb_ci_id", "owner_phone", "internal_cost", "created_at_utc").Values(2601, 2002, "SUB-SG-001", `{"zh-CN":"子公司独立账务平台巡检（租户 #2002 专属）","en-US":"Subsidiary Billing Platform Check (Tenant #2002 Only)"}`, "OPEN", "/2002/", 2401, "APAC-SG", "/BaseElement/App/Billing/", 9901, "18811112222", "SGD 18,000", now)},
	}
	for _, st := range seed2002 {
		q, args, err := st.builder.ToSql()
		if err != nil {
			return err
		}
		if err := db.ExecTenant(ctx2002, q, args...); err != nil {
			return fmt.Errorf("seed tenant 2002: %w", err)
		}
	}

	// Ensure Super Admin & End User personas exist for fresh databases too
	if err := ensureSuperAdminUser(ctx1001, db, now); err != nil {
		return err
	}
	if err := ensureEndUserPersona(ctx1001, db, now); err != nil {
		return err
	}
	if err := ensureEnterpriseCompaniesAndRoles(ctx1001, db, now); err != nil {
		return err
	}
	if err := ensureDefaultPasswordsInitializedToAdmin(ctx, db, now); err != nil {
		return err
	}

	return nil
}

// ensureDefaultPasswordsInitializedToAdmin runs ONCE (gated by sys_platform_flag) to unify
// existing users' passwords to "admin", while preserving all subsequent user password changes!
func ensureDefaultPasswordsInitializedToAdmin(ctx context.Context, db *dialect.ScopedDB, now time.Time) error {
	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "m1-seeder"})
	var done int
	qChk, aChk, _ := db.Builder().Select("COUNT(1)").From("sys_platform_flag").Where(sq.Eq{"tenant_id": 1001, "flag_key": "init_user_passwords_admin_v1"}).ToSql()
	if err := db.GetTenant(ctx1001, &done, qChk, aChk...); err != nil || done > 0 {
		return nil
	}
	hash, err := auth.HashPassword("admin")
	if err != nil {
		return err
	}
	for _, tid := range []int64{1001, 2002} {
		tctx := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: tid, ActorID: "m1-seeder"})
		qUpd, aUpd, _ := db.Builder().Update("iam_user").Set("password_hash", hash).Where(sq.Eq{"tenant_id": tid}).ToSql()
		_ = db.ExecTenant(tctx, qUpd, aUpd...)
	}
	qFlag, aFlag, _ := db.Builder().
		Insert("sys_platform_flag").
		Columns("flag_key", "tenant_id", "flag_value", "updated_at_utc").
		Values("init_user_passwords_admin_v1", 1001, "done", now.UTC()).
		ToSql()
	_ = db.ExecTenant(ctx1001, qFlag, aFlag...)
	return nil
}

func ensureEndUserPersona(ctx1001 context.Context, db *dialect.ScopedDB, now time.Time) error {
	var exists int
	qChk, argsChk, _ := db.Builder().Select("COUNT(1)").From("iam_user").Where(sq.Eq{"tenant_id": 1001, "username": "employee_li"}).ToSql()
	if err := db.GetTenant(ctx1001, &exists, qChk, argsChk...); err != nil || exists > 0 {
		return err
	}
	userHash, _ := auth.HashPassword("admin")
	qU, argsU, _ := db.Builder().
		Insert("iam_user").
		Columns("id", "tenant_id", "username", "email", "display_name_json", "password_hash", "org_unit_id", "site_id", "preferred_timezone", "preferred_locale", "oidc_subject", "status", "created_at_utc").
		Values(1504, 1001, "employee_li", "ming.li@apexglobal.cn", `{"zh-CN":"李明（业务部门最终用户）","en-US":"Ming Li (Business End User)"}`, userHash, 1202, 1101, "Asia/Shanghai", "zh-CN", "", "ACTIVE", now).
		ToSql()
	if err := db.ExecTenant(ctx1001, qU, argsU...); err != nil {
		return fmt.Errorf("seed end user employee_li: %w", err)
	}
	qB, argsB, _ := db.Builder().
		Insert("iam_role_binding").
		Columns("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value", "created_at_utc").
		Values(1585, 1001, "USER", 1504, "REQUESTER", string(authz.ScopeOrgSubtree), "/1001/1201/1202/", now).
		ToSql()
	return db.ExecTenant(ctx1001, qB, argsB...)
}

func ensureSuperAdminUser(ctx1001 context.Context, db *dialect.ScopedDB, now time.Time) error {
	var exists int
	qChk, argsChk, _ := db.Builder().Select("COUNT(1)").From("iam_user").Where(sq.Eq{"tenant_id": 1001, "username": "superadmin"}).ToSql()
	if err := db.GetTenant(ctx1001, &exists, qChk, argsChk...); err != nil || exists > 0 {
		return err
	}
	superHash, _ := auth.HashPassword("admin")
	qU, argsU, _ := db.Builder().
		Insert("iam_user").
		Columns("id", "tenant_id", "username", "email", "display_name_json", "password_hash", "org_unit_id", "site_id", "preferred_timezone", "preferred_locale", "oidc_subject", "status", "created_at_utc").
		Values(1500, 1001, "superadmin", "superadmin@opsplatform.local", `{"zh-CN":"平台超级管理员（许可治理）","en-US":"Platform Super Admin (License Ops)"}`, superHash, 1200, 1101, "", "zh-CN", "", "ACTIVE", now).
		ToSql()
	if err := db.ExecTenant(ctx1001, qU, argsU...); err != nil {
		return fmt.Errorf("seed superadmin user: %w", err)
	}
	qB, argsB, _ := db.Builder().
		Insert("iam_role_binding").
		Columns("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value", "created_at_utc").
		Values(1580, 1001, "USER", 1500, "SUPER_ADMIN", string(authz.ScopeTenantAll), "*", now).
		ToSql()
	return db.ExecTenant(ctx1001, qB, argsB...)
}

func ensureEnterpriseCompaniesAndRoles(ctx1001 context.Context, db *dialect.ScopedDB, now time.Time) error {
	var compCnt int
	qC, aC, _ := db.Builder().Select("COUNT(1)").From("core_company").Where(sq.Eq{"tenant_id": 1001}).ToSql()
	if err := db.GetTenant(ctx1001, &compCnt, qC, aC...); err == nil && compCnt == 0 {
		companies := []struct {
			id       int64
			code     string
			nameJSON string
			ctype    string
			tz       string
		}{
			{1051, "APEX_HQ", `{"zh-CN":"Apex Global 集团总部","en-US":"Apex Global HQ"}`, "GROUP", "Asia/Shanghai"},
			{1052, "MIC_EAST", `{"zh-CN":"微创智能运维华东子公司","en-US":"Wicresoft East China Subsidiary"}`, "SUBSIDIARY", "Asia/Shanghai"},
			{1053, "CUST_FIN", `{"zh-CN":"华信金融核心客户","en-US":"Huaxin Financial Services (Customer)"}`, "CUSTOMER", "Asia/Singapore"},
		}
		for _, c := range companies {
			q, args, _ := db.Builder().
				Insert("core_company").
				Columns("id", "tenant_id", "code", "name_json", "company_type", "default_timezone", "status", "created_at_utc").
				Values(c.id, 1001, c.code, c.nameJSON, c.ctype, c.tz, "ACTIVE", now).
				ToSql()
			if err := db.ExecTenant(ctx1001, q, args...); err != nil {
				return fmt.Errorf("seed company %s: %w", c.code, err)
			}
		}
		// Backfill default company_id on seeded sites/orgs/users where company_id = 0
		qUpdS, aUpdS, _ := db.Builder().Update("core_site").Set("company_id", 1051).Where(sq.Eq{"tenant_id": 1001, "company_id": 0}).ToSql()
		_ = db.ExecTenant(ctx1001, qUpdS, aUpdS...)
		qUpdO, aUpdO, _ := db.Builder().Update("core_org_unit").Set("company_id", 1051).Where(sq.Eq{"tenant_id": 1001, "company_id": 0}).ToSql()
		_ = db.ExecTenant(ctx1001, qUpdO, aUpdO...)
		qUpdU, aUpdU, _ := db.Builder().Update("iam_user").Set("company_id", 1051).Where(sq.Eq{"tenant_id": 1001, "company_id": 0}).ToSql()
		_ = db.ExecTenant(ctx1001, qUpdU, aUpdU...)
	}

	var roleCnt int
	qR, aR, _ := db.Builder().Select("COUNT(1)").From("iam_role").Where(sq.Eq{"tenant_id": 1001}).ToSql()
	if err := db.GetTenant(ctx1001, &roleCnt, qR, aR...); err == nil && roleCnt == 0 {
		roles := []struct {
			id       int64
			code     string
			nameJSON string
			descJSON string
			perms    string
		}{
			{1081, "TENANT_ADMIN", `{"zh-CN":"租户系统管理员","en-US":"Tenant System Admin"}`, `{"zh-CN":"管理租户组织、流程、服务目录、变更策略与 CMDB 全权限","en-US":"Full tenant governance over org, workflow, catalog, change and CMDB"}`, `["incident:*","change:*","cmdb:*","catalog:*","workflow:*","org:*","calendar:*"]`},
			{1082, "OPS_ENGINEER", `{"zh-CN":"IT 运维工程师","en-US":"IT Ops Engineer"}`, `{"zh-CN":"处理事件单、服务请求单、执行变更并维护 CMDB 配置项","en-US":"Fulfill incidents, service requests, changes and maintain CMDB CIs"}`, `["incident:read","incident:write","change:read","change:write","cmdb:read","cmdb:write","catalog:read"]`},
			{1083, "CHANGE_MANAGER", `{"zh-CN":"变更经理 (CAB)","en-US":"Change Manager (CAB)"}`, `{"zh-CN":"审批常规/紧急变更、管理变更分类流程与冲突窗口","en-US":"Approve normal/emergency changes and govern change calendar & policies"}`, `["change:*","cmdb:read","workflow:read","workflow:write"]`},
			{1084, "CMDB_ADMIN", `{"zh-CN":"配置管理员 (CMDB)","en-US":"CMDB Administrator"}`, `{"zh-CN":"维护资产配置模型、关系类与动态拓扑基线","en-US":"Govern CMDB classes, relationships and topology baseline"}`, `["cmdb:*","change:read"]`},
			{1085, "REQUESTER", `{"zh-CN":"最终用户（自助门户）","en-US":"End User (Self-Service)"}`, `{"zh-CN":"仅访问最终用户服务门户，提交并追踪个人服务请求","en-US":"Self-service portal access to submit and track personal service requests"}`, `["catalog:read","request:self"]`},
		}
		for _, r := range roles {
			q, args, _ := db.Builder().
				Insert("iam_role").
				Columns("id", "tenant_id", "role_code", "name_json", "description_json", "permissions_json", "is_system", "created_at_utc").
				Values(r.id, 1001, r.code, r.nameJSON, r.descJSON, r.perms, 1, now).
				ToSql()
			if err := db.ExecTenant(ctx1001, q, args...); err != nil {
				return fmt.Errorf("seed role %s: %w", r.code, err)
			}
		}
	}
	return nil
}
