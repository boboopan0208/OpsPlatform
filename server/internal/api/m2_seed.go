package api

import (
	"context"
	"fmt"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
)

// SeedM2CMDBData idempotently seeds realistic enterprise layered CMDB classes,
// first-class relationship types, hybrid CI instances, relationships, and the
// 5-hop precomputed closure table for Tenant #1001 (demo) and Tenant #2002 (subsidiary).
func SeedM2CMDBData(ctx context.Context, db *dialect.ScopedDB) error {
	if db == nil {
		return nil
	}
	now := time.Now().UTC().Truncate(time.Second)

	ctx1001 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 1001, ActorID: "m2-seeder"})
	var clsCount int
	qCnt, argsCnt, _ := db.Builder().Select("COUNT(1)").From("cmdb_class_meta").Where(sq.Eq{"tenant_id": 1001}).ToSql()
	if err := db.GetTenant(ctx1001, &clsCount, qCnt, argsCnt...); err != nil {
		return err
	}
	if clsCount > 0 {
		// Idempotent backfill of distinct default class icons for existing pre-0004 databases
		backfill := map[string]string{
			"BusinessService": "business_service",
			"Application":     "application",
			"Middleware":      "middleware",
			"Database":        "database",
			"Compute":         "server",
			"VirtualMachine":  "virtual_machine",
			"K8sCluster":      "k8s_cluster",
		}
		for _, tid := range []int64{1001, 2002} {
			tctx := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: tid, ActorID: "m2-icon-backfill"})
			for ck, ik := range backfill {
				qUpd, argsUpd, _ := db.Builder().
					Update("cmdb_class_meta").
					Set("icon_key", ik).
					Where(sq.Eq{"tenant_id": tid, "class_key": ck, "icon_key": "server"}).
					ToSql()
				_ = db.ExecTenant(tctx, qUpd, argsUpd...)
			}
		}
		return nil
	}

	// 1. Seed OO Class Hierarchy (Tenant #1001) with distinct configurable default icons
	classes1001 := []struct {
		id         int64
		key        string
		parentPath string
		classPath  string
		nameJSON   string
		descJSON   string
		isAbstract int
		layer      string
		iconKey    string
		traitsJSON string
		attrsJSON  string
	}{
		{3001, "BaseElement", "", "/BaseElement/", `{"zh-CN":"配置项基类","en-US":"Base Element"}`, `{"zh-CN":"所有配置项的抽象根类","en-US":"Abstract root class for all CIs"}`, 1, "INFRASTRUCTURE", "server", `["auditable","tenant_scoped"]`, `[{"name":"cost_center","type":"string","label":{"zh-CN":"成本中心","en-US":"Cost Center"}}]`},
		{3002, "BusinessService", "/BaseElement/", "/BaseElement/BusinessService/", `{"zh-CN":"业务服务","en-US":"Business Service"}`, `{"zh-CN":"面向终端用户的核心业务能力","en-US":"Core customer-facing business service"}`, 0, "BUSINESS_SERVICE", "business_service", `["sla_tracked","dr_critical"]`, `[{"name":"sla_tier","type":"string","label":{"zh-CN":"保障等级","en-US":"SLA Tier"}}]`},
		{3003, "Application", "/BaseElement/", "/BaseElement/Application/", `{"zh-CN":"应用服务","en-US":"Application Service"}`, `{"zh-CN":"微服务网关与核心业务应用集群","en-US":"Microservice gateway and core application"}`, 0, "APPLICATION", "application", `["monitorable","deployable"]`, `[{"name":"runtime_lang","type":"string","label":{"zh-CN":"运行栈","en-US":"Runtime Stack"}},{"name":"replicas","type":"number","label":{"zh-CN":"副本数","en-US":"Replicas"}}]`},
		{3004, "Middleware", "/BaseElement/", "/BaseElement/Middleware/", `{"zh-CN":"中间件组件","en-US":"Middleware"}`, `{"zh-CN":"缓存、消息队列与基础数据组件","en-US":"Cache, messaging, and data middleware"}`, 0, "MIDDLEWARE", "middleware", `["monitorable","ha_capable"]`, `[{"name":"cluster_mode","type":"string","label":{"zh-CN":"高可用模式","en-US":"HA Mode"}}]`},
		{3005, "Database", "/BaseElement/Middleware/", "/BaseElement/Middleware/Database/", `{"zh-CN":"关系型数据库","en-US":"Relational Database"}`, `{"zh-CN":"继承自中间件的核心持久化数据库","en-US":"Core persistent RDBMS inheriting Middleware"}`, 0, "MIDDLEWARE", "database", `["backup_enabled"]`, `[{"name":"db_engine","type":"string","label":{"zh-CN":"数据库引擎","en-US":"DB Engine"}},{"name":"storage_tb","type":"number","label":{"zh-CN":"存储容量(TB)","en-US":"Storage (TB)"}}]`},
		{3006, "Compute", "/BaseElement/", "/BaseElement/Compute/", `{"zh-CN":"计算基础设施","en-US":"Compute Infrastructure"}`, `{"zh-CN":"主机、宿主机与容器集群抽象层","en-US":"Abstract compute substrate"}`, 1, "INFRASTRUCTURE", "server", `["monitorable","patchable"]`, `[{"name":"az_zone","type":"string","label":{"zh-CN":"可用区","en-US":"Availability Zone"}}]`},
		{3007, "VirtualMachine", "/BaseElement/Compute/", "/BaseElement/Compute/VirtualMachine/", `{"zh-CN":"物理/虚拟宿主机","en-US":"Host / Virtual Machine"}`, `{"zh-CN":"承载数据库与有状态组件的专享计算节点","en-US":"Dedicated compute host for stateful workloads"}`, 0, "INFRASTRUCTURE", "virtual_machine", `["bmc_oob"]`, `[{"name":"ip_address","type":"string","label":{"zh-CN":"管理 IP","en-US":"Management IP"}},{"name":"cpu_cores","type":"number","label":{"zh-CN":"CPU 核数","en-US":"CPU Cores"}}]`},
		{3008, "K8sCluster", "/BaseElement/Compute/", "/BaseElement/Compute/K8sCluster/", `{"zh-CN":"Kubernetes 集群","en-US":"Kubernetes Cluster"}`, `{"zh-CN":"容器编排与云原生算力底座","en-US":"Cloud-native container orchestration cluster"}`, 0, "INFRASTRUCTURE", "k8s_cluster", `["autoscaling"]`, `[{"name":"k8s_version","type":"string","label":{"zh-CN":"K8s 版本","en-US":"K8s Version"}},{"name":"node_count","type":"number","label":{"zh-CN":"节点数量","en-US":"Worker Nodes"}}]`},
	}
	for _, c := range classes1001 {
		q, args, _ := db.Builder().
			Insert("cmdb_class_meta").
			Columns("id", "tenant_id", "class_key", "parent_path", "class_path", "display_name_json", "description_json", "is_abstract", "layer", "icon_key", "traits_json", "attributes_json", "created_at_utc").
			Values(c.id, 1001, c.key, c.parentPath, c.classPath, c.nameJSON, c.descJSON, c.isAbstract, c.layer, c.iconKey, c.traitsJSON, c.attrsJSON, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed cmdb class %s: %w", c.key, err)
		}
	}

	// 2. Seed First-Class Relationship Classes (Tenant #1001)
	relClasses1001 := []struct {
		id       int64
		key      string
		nameJSON string
		fwdJSON  string
		revJSON  string
		srcPath  string
		dstPath  string
		card     string
		prop     string
		weight   float64
	}{
		{3101, "DEPENDS_ON", `{"zh-CN":"业务依赖关系","en-US":"Depends On"}`, `{"zh-CN":"依赖","en-US":"Depends On"}`, `{"zh-CN":"被依赖","en-US":"Required By"}`, "/BaseElement/", "/BaseElement/", "M:N", "UPSTREAM", 0.90},
		{3102, "RUNS_ON", `{"zh-CN":"应用运行承载关系","en-US":"Runs On"}`, `{"zh-CN":"运行于","en-US":"Runs On"}`, `{"zh-CN":"承载应用","en-US":"Hosts App"}`, "/BaseElement/Application/", "/BaseElement/Compute/", "N:1", "UPSTREAM", 0.95},
		{3103, "CONNECTS_TO", `{"zh-CN":"应用连接中间件关系","en-US":"Connects To"}`, `{"zh-CN":"连接至","en-US":"Connects To"}`, `{"zh-CN":"提供数据给","en-US":"Serves"}`, "/BaseElement/Application/", "/BaseElement/Middleware/", "M:N", "UPSTREAM", 0.85},
		{3104, "HOSTED_ON", `{"zh-CN":"中间件宿主机部署关系","en-US":"Hosted On"}`, `{"zh-CN":"部署于","en-US":"Hosted On"}`, `{"zh-CN":"承载组件","en-US":"Hosts Middleware"}`, "/BaseElement/Middleware/", "/BaseElement/Compute/", "M:N", "UPSTREAM", 0.95},
	}
	for _, rc := range relClasses1001 {
		q, args, _ := db.Builder().
			Insert("cmdb_rel_class_meta").
			Columns("id", "tenant_id", "rel_key", "display_name_json", "forward_label_json", "reverse_label_json", "source_class_path", "target_class_path", "cardinality", "fault_propagation", "impact_weight", "created_at_utc").
			Values(rc.id, 1001, rc.key, rc.nameJSON, rc.fwdJSON, rc.revJSON, rc.srcPath, rc.dstPath, rc.card, rc.prop, rc.weight, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed rel class %s: %w", rc.key, err)
		}
	}

	// 3. Seed 10 Layered CI Instances (Tenant #1001)
	cis1001 := []struct {
		id         int64
		code       string
		classID    int64
		classPath  string
		nameJSON   string
		status     string
		env        string
		ownerID    int64
		orgPath    string
		sgID       int64
		region     string
		customJSON string
	}{
		{3201, "SVC-PAYMENT", 3002, "/BaseElement/BusinessService/", `{"zh-CN":"在线支付核心服务","en-US":"Online Payment Service"}`, "ACTIVE", "PROD", 1501, "/1001/1201/1202/", 1401, "CN-EAST", `{"sla_tier":"Tier-0 (99.99%)","cost_center":"CC-FIN-01"}`},
		{3202, "SVC-ORDER", 3002, "/BaseElement/BusinessService/", `{"zh-CN":"全渠道订单中心","en-US":"Omnichannel Order Hub"}`, "ACTIVE", "PROD", 1501, "/1001/1201/1202/", 1401, "CN-EAST", `{"sla_tier":"Tier-0 (99.95%)","cost_center":"CC-COM-02"}`},
		{3203, "APP-PAY-GW", 3003, "/BaseElement/Application/", `{"zh-CN":"支付网关集群","en-US":"Payment Gateway"}`, "ACTIVE", "PROD", 1502, "/1001/1201/1202/", 1401, "CN-EAST", `{"runtime_lang":"Go 1.24","replicas":12}`},
		{3204, "APP-ORDER-API", 3003, "/BaseElement/Application/", `{"zh-CN":"订单核心 API","en-US":"Order Core API"}`, "ACTIVE", "PROD", 1502, "/1001/1201/1202/", 1401, "CN-EAST", `{"runtime_lang":"Go 1.24","replicas":8}`},
		{3205, "APP-RISK-ENG", 3003, "/BaseElement/Application/", `{"zh-CN":"实时风控引擎","en-US":"Real-Time Risk Engine"}`, "ACTIVE", "PROD", 1502, "/1001/1201/1202/", 1401, "CN-EAST", `{"runtime_lang":"Go + Expr","replicas":6}`},
		{3206, "DB-PG-CORE", 3005, "/BaseElement/Middleware/Database/", `{"zh-CN":"核心交易 PostgreSQL 主库","en-US":"Core Trading PostgreSQL"}`, "ACTIVE", "PROD", 1503, "/1001/1203/", 1402, "CN-EAST", `{"db_engine":"PostgreSQL 16.4","cluster_mode":"Sync Primary-Standby","storage_tb":12}`},
		{3207, "CACHE-REDIS-01", 3004, "/BaseElement/Middleware/", `{"zh-CN":"会话限流 Redis 集群","en-US":"Session & Rate-Limit Redis"}`, "ACTIVE", "PROD", 1502, "/1001/1201/1202/", 1401, "CN-EAST", `{"cluster_mode":"6-Node Cluster","memory_gb":128}`},
		{3208, "MQ-KAFKA-01", 3004, "/BaseElement/Middleware/", `{"zh-CN":"交易事件消息总线","en-US":"Trading Event Kafka"}`, "ACTIVE", "PROD", 1503, "/1001/1203/", 1402, "CN-EAST", `{"cluster_mode":"3-Broker KRaft","partitions":96}`},
		{3209, "K8S-SH-PROD-01", 3008, "/BaseElement/Compute/K8sCluster/", `{"zh-CN":"上海生产 K8s 集群","en-US":"Shanghai Prod K8s Cluster"}`, "ACTIVE", "PROD", 1503, "/1001/1203/", 1402, "CN-EAST", `{"k8s_version":"v1.31.2","node_count":24,"az_zone":"cn-shanghai-a"}`},
		{3210, "VM-SH-DB-01", 3007, "/BaseElement/Compute/VirtualMachine/", `{"zh-CN":"上海金融专区数据库宿主机","en-US":"Shanghai Finance DB Host"}`, "ACTIVE", "PROD", 1503, "/1001/1203/", 1402, "CN-EAST", `{"ip_address":"10.20.8.11","cpu_cores":64,"az_zone":"cn-shanghai-a"}`},
	}
	for _, ci := range cis1001 {
		q, args, _ := db.Builder().
			Insert("cmdb_ci_instance").
			Columns("id", "tenant_id", "ci_code", "class_id", "class_path", "name_json", "lifecycle_status", "env_tier", "owner_user_id", "org_path", "support_group_id", "site_region", "custom_fields_json", "created_at_utc", "updated_at_utc").
			Values(ci.id, 1001, ci.code, ci.classID, ci.classPath, ci.nameJSON, ci.status, ci.env, ci.ownerID, ci.orgPath, ci.sgID, ci.region, ci.customJSON, now, now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed ci %s: %w", ci.code, err)
		}
	}

	// 4. Seed Directed Relationships (Tenant #1001) + Rebuild 5-Hop Closure Table
	rels1001 := []struct {
		id     int64
		rcID   int64
		relKey string
		srcID  int64
		dstID  int64
	}{
		{3301, 3101, "DEPENDS_ON", 3201, 3203},  // SVC-PAYMENT -> APP-PAY-GW
		{3302, 3101, "DEPENDS_ON", 3201, 3205},  // SVC-PAYMENT -> APP-RISK-ENG
		{3303, 3101, "DEPENDS_ON", 3202, 3204},  // SVC-ORDER -> APP-ORDER-API
		{3304, 3101, "DEPENDS_ON", 3202, 3203},  // SVC-ORDER -> APP-PAY-GW
		{3305, 3103, "CONNECTS_TO", 3203, 3206}, // APP-PAY-GW -> DB-PG-CORE
		{3306, 3103, "CONNECTS_TO", 3203, 3207}, // APP-PAY-GW -> CACHE-REDIS-01
		{3307, 3102, "RUNS_ON", 3203, 3209},     // APP-PAY-GW -> K8S-SH-PROD-01
		{3308, 3103, "CONNECTS_TO", 3204, 3206}, // APP-ORDER-API -> DB-PG-CORE
		{3309, 3103, "CONNECTS_TO", 3204, 3208}, // APP-ORDER-API -> MQ-KAFKA-01
		{3310, 3102, "RUNS_ON", 3204, 3209},     // APP-ORDER-API -> K8S-SH-PROD-01
		{3311, 3103, "CONNECTS_TO", 3205, 3207}, // APP-RISK-ENG -> CACHE-REDIS-01
		{3312, 3102, "RUNS_ON", 3205, 3209},     // APP-RISK-ENG -> K8S-SH-PROD-01
		{3313, 3104, "HOSTED_ON", 3206, 3210},   // DB-PG-CORE -> VM-SH-DB-01
		{3314, 3104, "HOSTED_ON", 3207, 3209},   // CACHE-REDIS-01 -> K8S-SH-PROD-01
		{3315, 3104, "HOSTED_ON", 3208, 3210},   // MQ-KAFKA-01 -> VM-SH-DB-01
	}
	for _, r := range rels1001 {
		q, args, _ := db.Builder().
			Insert("cmdb_rel_instance").
			Columns("id", "tenant_id", "rel_class_id", "rel_key", "source_ci_id", "target_ci_id", "attributes_json", "created_at_utc").
			Values(r.id, 1001, r.rcID, r.relKey, r.srcID, r.dstID, "{}", now).
			ToSql()
		if err := db.ExecTenant(ctx1001, q, args...); err != nil {
			return fmt.Errorf("seed rel %d: %w", r.id, err)
		}
	}

	eng := cmdb.NewEngine(db)
	if err := eng.RebuildClosure(ctx1001); err != nil {
		return fmt.Errorf("rebuild closure tenant 1001: %w", err)
	}

	// 5. Seed Isolated Tenant #2002 (Subsidiary) CMDB Topology (L0 Hard Isolation Demo)
	ctx2002 := dialect.WithTenantContext(ctx, dialect.TenantContext{TenantID: 2002, ActorID: "m2-seeder"})
	subQueries := []sq.InsertBuilder{
		db.Builder().Insert("cmdb_class_meta").Columns("id", "tenant_id", "class_key", "parent_path", "class_path", "display_name_json", "description_json", "is_abstract", "layer", "icon_key", "traits_json", "attributes_json", "created_at_utc").Values(4001, 2002, "BaseElement", "", "/BaseElement/", `{"zh-CN":"配置项基类","en-US":"Base Element"}`, `{"zh-CN":"抽象根类","en-US":"Root"}`, 1, "INFRASTRUCTURE", "server", `["auditable"]`, `[]`, now),
		db.Builder().Insert("cmdb_class_meta").Columns("id", "tenant_id", "class_key", "parent_path", "class_path", "display_name_json", "description_json", "is_abstract", "layer", "icon_key", "traits_json", "attributes_json", "created_at_utc").Values(4002, 2002, "BusinessService", "/BaseElement/", "/BaseElement/BusinessService/", `{"zh-CN":"子公司业务服务","en-US":"Subsidiary Service"}`, `{"zh-CN":"独立账务","en-US":"Billing"}`, 0, "BUSINESS_SERVICE", "business_service", `["sla_tracked"]`, `[]`, now),
		db.Builder().Insert("cmdb_class_meta").Columns("id", "tenant_id", "class_key", "parent_path", "class_path", "display_name_json", "description_json", "is_abstract", "layer", "icon_key", "traits_json", "attributes_json", "created_at_utc").Values(4003, 2002, "Database", "/BaseElement/", "/BaseElement/Database/", `{"zh-CN":"子公司数据库","en-US":"Subsidiary Database"}`, `{"zh-CN":"独立库","en-US":"Dedicated DB"}`, 0, "MIDDLEWARE", "database", `["backup_enabled"]`, `[]`, now),
		db.Builder().Insert("cmdb_rel_class_meta").Columns("id", "tenant_id", "rel_key", "display_name_json", "forward_label_json", "reverse_label_json", "source_class_path", "target_class_path", "cardinality", "fault_propagation", "impact_weight", "created_at_utc").Values(4101, 2002, "DEPENDS_ON", `{"zh-CN":"依赖","en-US":"Depends On"}`, `{"zh-CN":"依赖","en-US":"Depends On"}`, `{"zh-CN":"被依赖","en-US":"Required By"}`, "/BaseElement/", "/BaseElement/", "M:N", "UPSTREAM", 0.9, now),
		db.Builder().Insert("cmdb_ci_instance").Columns("id", "tenant_id", "ci_code", "class_id", "class_path", "name_json", "lifecycle_status", "env_tier", "owner_user_id", "org_path", "support_group_id", "site_region", "custom_fields_json", "created_at_utc", "updated_at_utc").Values(4201, 2002, "SUB-SVC-BILLING", 4002, "/BaseElement/BusinessService/", `{"zh-CN":"新加坡子公司账务服务","en-US":"SG Subsidiary Billing Service"}`, "ACTIVE", "PROD", 2501, "/2002/", 2401, "APAC-SG", `{"sla_tier":"Tier-1"}`, now, now),
		db.Builder().Insert("cmdb_ci_instance").Columns("id", "tenant_id", "ci_code", "class_id", "class_path", "name_json", "lifecycle_status", "env_tier", "owner_user_id", "org_path", "support_group_id", "site_region", "custom_fields_json", "created_at_utc", "updated_at_utc").Values(4202, 2002, "SUB-DB-PG-01", 4003, "/BaseElement/Database/", `{"zh-CN":"子公司账务 PostgreSQL","en-US":"Subsidiary Billing PostgreSQL"}`, "ACTIVE", "PROD", 2501, "/2002/", 2401, "APAC-SG", `{"db_engine":"PostgreSQL 16"}`, now, now),
		db.Builder().Insert("cmdb_rel_instance").Columns("id", "tenant_id", "rel_class_id", "rel_key", "source_ci_id", "target_ci_id", "attributes_json", "created_at_utc").Values(4301, 2002, 4101, "DEPENDS_ON", 4201, 4202, "{}", now),
	}
	for _, qb := range subQueries {
		q, args, err := qb.ToSql()
		if err != nil {
			return err
		}
		if err := db.ExecTenant(ctx2002, q, args...); err != nil {
			return fmt.Errorf("seed cmdb tenant 2002: %w", err)
		}
	}
	return eng.RebuildClosure(ctx2002)
}
