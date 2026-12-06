package cmdb_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

func setupCMDBTest(t *testing.T) (*dialect.ScopedDB, *cmdb.Engine, context.Context) {
	t.Helper()

	dbPath := filepath.Join(t.TempDir(), "cmdb_m2.db")
	scoped, err := dialect.OpenScopedDB(dialect.Config{
		Dialect: string(dialect.DialectSQLite),
		DSN:     dbPath,
		Mode:    "embedded-sqlite",
	})
	if err != nil {
		t.Fatalf("OpenScopedDB failed: %v", err)
	}
	t.Cleanup(func() { _ = scoped.Close() })

	migDir := filepath.Join("..", "..", "..", "..", "db", "migrations")
	if _, err := dialect.NewMigrator(scoped, os.DirFS(migDir)).Up(context.Background()); err != nil {
		t.Fatalf("migrate up failed: %v", err)
	}

	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 1001, ActorID: "qa"})
	now := time.Now().UTC().Truncate(time.Second)

	// Seed root abstract class + 2 relationship classes
	qCls, argsCls, _ := scoped.Builder().
		Insert("cmdb_class_meta").
		Columns("id", "tenant_id", "class_key", "parent_path", "class_path", "display_name_json", "description_json", "is_abstract", "layer", "traits_json", "attributes_json", "created_at_utc").
		Values(1, 1001, "BaseElement", "", "/BaseElement/", `{"zh-CN":"基础根类","en-US":"Base Element"}`, `{"zh-CN":"抽象基类","en-US":"Abstract root"}`, 1, "INFRASTRUCTURE", `["auditable"]`, `[{"name":"owner_team","type":"string","label":{"zh-CN":"归属团队","en-US":"Owner Team"}}]`, now).
		ToSql()
	if err := scoped.ExecTenant(ctx, qCls, argsCls...); err != nil {
		t.Fatalf("seed BaseElement failed: %v", err)
	}

	insertRelCls := func(id int64, key, srcPath, dstPath, card string, weight float64) {
		q, args, _ := scoped.Builder().
			Insert("cmdb_rel_class_meta").
			Columns("id", "tenant_id", "rel_key", "display_name_json", "forward_label_json", "reverse_label_json", "source_class_path", "target_class_path", "cardinality", "fault_propagation", "impact_weight", "created_at_utc").
			Values(id, 1001, key, `{"zh-CN":"`+key+`","en-US":"`+key+`"}`, `{"zh-CN":"依赖","en-US":"Depends On"}`, `{"zh-CN":"被依赖","en-US":"Required By"}`, srcPath, dstPath, card, "UPSTREAM", weight, now).
			ToSql()
		if err := scoped.ExecTenant(ctx, q, args...); err != nil {
			t.Fatalf("seed rel class %s failed: %v", key, err)
		}
	}
	insertRelCls(10, "DEPENDS_ON", "/BaseElement/", "/BaseElement/", "M:N", 0.9)
	insertRelCls(11, "RUNS_ON", "/BaseElement/Application/", "/BaseElement/Compute/", "N:1", 0.95)

	return scoped, cmdb.NewEngine(scoped), ctx
}

func TestCMDBInheritanceConstraintsCycleGuardAndClosureImpact(t *testing.T) {
	_, eng, ctx := setupCMDBTest(t)

	// 1. Create OO class hierarchy with materialized path + traits mixin
	_, err := eng.CreateClass(ctx, cmdb.CreateClassInput{
		ClassKey:    "BusinessService",
		ParentPath:  "/BaseElement/",
		DisplayName: metadata.I18nText{ZhCN: "业务服务", EnUS: "Business Service"},
		Description: metadata.I18nText{ZhCN: "核心业务", EnUS: "Core service"},
		Layer:       "BUSINESS_SERVICE",
		Traits:      []string{"sla_tracked"},
	})
	if err != nil {
		t.Fatalf("CreateClass BusinessService failed: %v", err)
	}

	_, err = eng.CreateClass(ctx, cmdb.CreateClassInput{
		ClassKey:    "Application",
		ParentPath:  "/BaseElement/",
		DisplayName: metadata.I18nText{ZhCN: "应用服务", EnUS: "Application"},
		Description: metadata.I18nText{ZhCN: "微服务", EnUS: "Microservice"},
		Layer:       "APPLICATION",
		Traits:      []string{"monitorable"},
	})
	if err != nil {
		t.Fatalf("CreateClass Application failed: %v", err)
	}

	_, err = eng.CreateClass(ctx, cmdb.CreateClassInput{
		ClassKey:    "Compute",
		ParentPath:  "/BaseElement/",
		DisplayName: metadata.I18nText{ZhCN: "计算资源", EnUS: "Compute"},
		Description: metadata.I18nText{ZhCN: "计算层", EnUS: "Compute tier"},
		IsAbstract:  true,
		Layer:       "INFRASTRUCTURE",
		Traits:      []string{"patchable"},
	})
	if err != nil {
		t.Fatalf("CreateClass Compute failed: %v", err)
	}

	vmCls, err := eng.CreateClass(ctx, cmdb.CreateClassInput{
		ClassKey:    "VirtualMachine",
		ParentPath:  "/BaseElement/Compute/",
		DisplayName: metadata.I18nText{ZhCN: "虚拟机", EnUS: "Virtual Machine"},
		Description: metadata.I18nText{ZhCN: "虚拟主机", EnUS: "VM"},
		Layer:       "INFRASTRUCTURE",
		Traits:      []string{"ha_capable"},
		Attributes:  []cmdb.ClassAttribute{{Name: "cpu_cores", Type: "number", Label: metadata.I18nText{ZhCN: "CPU核数", EnUS: "CPU Cores"}}},
	})
	if err != nil {
		t.Fatalf("CreateClass VirtualMachine failed: %v", err)
	}

	// Verify inherited traits (auditable from BaseElement + patchable from Compute + ha_capable from VM)
	if len(vmCls.InheritedTraits) != 3 {
		t.Fatalf("expected 3 inherited traits on VirtualMachine, got %v", vmCls.InheritedTraits)
	}
	if len(vmCls.InheritedAttributes) != 2 {
		t.Fatalf("expected 2 inherited attributes (owner_team + cpu_cores), got %v", vmCls.InheritedAttributes)
	}

	// 2. Reject instantiating abstract class Compute
	if _, err := eng.CreateCI(ctx, cmdb.CreateCIInput{
		CICode:   "BAD-ABS",
		ClassKey: "Compute",
		Name:     metadata.I18nText{ZhCN: "非法抽象实例", EnUS: "Invalid Abstract"},
	}); !errors.Is(err, cmdb.ErrAbstractClassInstantiation) {
		t.Fatalf("expected ErrAbstractClassInstantiation, got %v", err)
	}

	// 3. Create hybrid-storage CIs: SVC -> APP -> VM1 (+ VM2 for cardinality test)
	svc, err := eng.CreateCI(ctx, cmdb.CreateCIInput{
		CICode:       "SVC-PAY",
		ClassKey:     "BusinessService",
		Name:         metadata.I18nText{ZhCN: "支付服务", EnUS: "Payment Service"},
		CustomFields: map[string]any{"sla_tier": "Tier-0"},
	})
	if err != nil {
		t.Fatalf("CreateCI SVC-PAY failed: %v", err)
	}

	app, err := eng.CreateCI(ctx, cmdb.CreateCIInput{
		CICode:       "APP-GW",
		ClassKey:     "Application",
		Name:         metadata.I18nText{ZhCN: "支付网关", EnUS: "Payment Gateway"},
		CustomFields: map[string]any{"replicas": 6},
	})
	if err != nil {
		t.Fatalf("CreateCI APP-GW failed: %v", err)
	}

	vm1, err := eng.CreateCI(ctx, cmdb.CreateCIInput{
		CICode:       "VM-01",
		ClassKey:     "VirtualMachine",
		Name:         metadata.I18nText{ZhCN: "主机 01", EnUS: "VM 01"},
		CustomFields: map[string]any{"ip": "10.0.1.11"},
	})
	if err != nil {
		t.Fatalf("CreateCI VM-01 failed: %v", err)
	}

	vm2, err := eng.CreateCI(ctx, cmdb.CreateCIInput{
		CICode:   "VM-02",
		ClassKey: "VirtualMachine",
		Name:     metadata.I18nText{ZhCN: "主机 02", EnUS: "VM 02"},
	})
	if err != nil {
		t.Fatalf("CreateCI VM-02 failed: %v", err)
	}

	// Verify class-prefix listing (/BaseElement/Compute/ returns both VirtualMachines!)
	computeCIs, err := eng.ListCIs(ctx, "/BaseElement/Compute/", "")
	if err != nil || len(computeCIs) != 2 {
		t.Fatalf("expected 2 CIs under /BaseElement/Compute/, got %d (err=%v)", len(computeCIs), err)
	}

	// 4. Create valid relations: SVC-PAY --DEPENDS_ON--> APP-GW --RUNS_ON--> VM-01
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "DEPENDS_ON", SourceCIID: svc.ID, TargetCIID: app.ID}); err != nil {
		t.Fatalf("CreateRelation SVC->APP failed: %v", err)
	}
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "RUNS_ON", SourceCIID: app.ID, TargetCIID: vm1.ID}); err != nil {
		t.Fatalf("CreateRelation APP->VM1 failed: %v", err)
	}

	// 5. Enforce class constraint: RUNS_ON forbids BusinessService -> VirtualMachine
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "RUNS_ON", SourceCIID: svc.ID, TargetCIID: vm1.ID}); !errors.Is(err, cmdb.ErrRelationshipConstraint) {
		t.Fatalf("expected ErrRelationshipConstraint for wrong source class, got %v", err)
	}

	// 6. Enforce cardinality N:1: APP-GW already RUNS_ON VM-01, so RUNS_ON VM-02 MUST be rejected!
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "RUNS_ON", SourceCIID: app.ID, TargetCIID: vm2.ID}); !errors.Is(err, cmdb.ErrRelationshipConstraint) {
		t.Fatalf("expected ErrRelationshipConstraint for N:1 cardinality violation, got %v", err)
	}

	// 7. Enforce anti-cycle guard via WITH RECURSIVE: VM-01 --DEPENDS_ON--> SVC-PAY closes 3-node cycle!
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "DEPENDS_ON", SourceCIID: vm1.ID, TargetCIID: svc.ID}); !errors.Is(err, cmdb.ErrCycleDetected) {
		t.Fatalf("expected ErrCycleDetected for VM-01 -> SVC-PAY cycle, got %v", err)
	}

	// 8. Verify 5-hop closure & WITH RECURSIVE Impact Analysis for VM-01
	impact, err := eng.AnalyzeImpact(ctx, vm1.ID, 5)
	if err != nil {
		t.Fatalf("AnalyzeImpact failed: %v", err)
	}
	if len(impact.ImpactedNodes) != 2 || impact.RecursiveVerifiedCount != 2 {
		t.Fatalf("expected 2 impacted upstream nodes (APP-GW + SVC-PAY), got closure=%d recursive=%d",
			len(impact.ImpactedNodes), impact.RecursiveVerifiedCount)
	}
	if len(impact.ImpactedEdgeIDs) != 2 {
		t.Fatalf("expected 2 impacted edges in propagation chain, got %d", len(impact.ImpactedEdgeIDs))
	}

	// 9. Verify TopologyGraph + L0 tenant isolation
	graph, err := eng.QueryTopologyGraph(ctx)
	if err != nil || len(graph.Nodes) != 4 || len(graph.Edges) != 2 || graph.ClosureCount != 3 {
		t.Fatalf("unexpected topology graph: nodes=%d edges=%d closure=%d err=%v", len(graph.Nodes), len(graph.Edges), graph.ClosureCount, err)
	}

	ctxOther := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 2002, ActorID: "other"})
	otherGraph, err := eng.QueryTopologyGraph(ctxOther)
	if err != nil || len(otherGraph.Nodes) != 0 {
		t.Fatalf("L0 isolation violated in CMDB! tenant 2002 saw %d nodes", len(otherGraph.Nodes))
	}

	// 10. Boundary guards: self-loop, duplicate relation, duplicate CI code, keyword search, missing parent class
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "DEPENDS_ON", SourceCIID: svc.ID, TargetCIID: svc.ID}); !errors.Is(err, cmdb.ErrSelfLoopNotAllowed) {
		t.Fatalf("expected ErrSelfLoopNotAllowed, got %v", err)
	}
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "DEPENDS_ON", SourceCIID: svc.ID, TargetCIID: app.ID}); !errors.Is(err, cmdb.ErrDuplicateRelation) {
		t.Fatalf("expected ErrDuplicateRelation, got %v", err)
	}
	if _, err := eng.CreateCI(ctx, cmdb.CreateCIInput{CICode: "SVC-PAY", ClassKey: "BusinessService", Name: metadata.I18nText{ZhCN: "重复", EnUS: "Dup"}}); err == nil {
		t.Fatal("expected duplicate CI code error")
	}
	if _, err := eng.CreateClass(ctx, cmdb.CreateClassInput{ClassKey: "Orphan", ParentPath: "/DoesNotExist/"}); err == nil {
		t.Fatal("expected missing parent class error")
	}
	foundBySearch, err := eng.ListCIs(ctx, "", "Payment")
	if err != nil || len(foundBySearch) != 2 {
		t.Fatalf("expected 2 CIs matching 'Payment', got %d (err=%v)", len(foundBySearch), err)
	}
	if _, err := eng.ListClasses(context.Background()); !errors.Is(err, dialect.ErrMissingTenantContext) {
		t.Fatalf("expected ErrMissingTenantContext, got %v", err)
	}
	if _, err := eng.CreateCI(ctx, cmdb.CreateCIInput{CICode: "X", ClassKey: "NoSuchClass"}); err == nil {
		t.Fatal("expected unknown class error")
	}
	if _, err := eng.CreateRelation(ctx, cmdb.CreateRelationInput{RelKey: "NO_SUCH_REL", SourceCIID: svc.ID, TargetCIID: app.ID}); !errors.Is(err, cmdb.ErrRelationshipConstraint) {
		t.Fatalf("expected ErrRelationshipConstraint for unknown relKey, got %v", err)
	}
	if _, err := eng.AnalyzeImpact(ctx, 999999, 0); err == nil {
		t.Fatal("expected not found error for unknown CI impact")
	}
	// Verify configurable class icon persistence
	updatedCls, err := eng.UpdateClassIcon(ctx, vmCls.ID, "cloud_service")
	if err != nil || updatedCls.IconKey != "cloud_service" {
		t.Fatalf("UpdateClassIcon failed: cls=%+v err=%v", updatedCls, err)
	}
	if _, err := eng.UpdateClassIcon(ctx, vmCls.ID, ""); err == nil {
		t.Fatal("expected error for empty iconKey")
	}
}
