package authz_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/authz"
	"ops-platform/server/internal/kernel/dialect"
)

func TestAntiCartesianProductAtomicRoleBinding(t *testing.T) {
	funnel, err := authz.NewFunnelEngine()
	if err != nil {
		t.Fatalf("NewFunnelEngine failed: %v", err)
	}

	// User holds TWO atomic triples:
	//   1) (SITE_AUDITOR, TENANT_ALL:*)  -> read-only across tenant
	//   2) (OPS_ENGINEER, ORG_SUBTREE:/1001/east/) -> write ONLY inside East China subtree
	bindings := []authz.RoleBinding{
		{ID: 1, TenantID: 1001, SubjectType: "USER", SubjectID: 10, RoleCode: "SITE_AUDITOR", ScopeType: authz.ScopeTenantAll, ScopeValue: "*"},
		{ID: 2, TenantID: 1001, SubjectType: "USER", SubjectID: 10, RoleCode: "OPS_ENGINEER", ScopeType: authz.ScopeOrgSubtree, ScopeValue: "/1001/east/"},
	}

	// When requesting WRITE, SITE_AUDITOR's TENANT_ALL MUST NOT leak into OPS_ENGINEER's write scope!
	writeBindings, writeRoles, err := funnel.FilterAuthorizedBindings(bindings, "scope_record", "write")
	if err != nil {
		t.Fatalf("FilterAuthorizedBindings failed: %v", err)
	}
	if len(writeBindings) != 1 || writeBindings[0].ScopeType != authz.ScopeOrgSubtree || writeBindings[0].ScopeValue != "/1001/east/" {
		t.Fatalf("Cartesian product leak detected! writeBindings = %+v", writeBindings)
	}
	if len(writeRoles) != 1 || writeRoles[0] != "OPS_ENGINEER" {
		t.Fatalf("unexpected writeRoles = %v", writeRoles)
	}
}

func TestFiveLayerFunnelAndScopeWeaverEndToEnd(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "authz_m1.db")
	scoped, err := dialect.OpenScopedDB(dialect.Config{
		Dialect: string(dialect.DialectSQLite),
		DSN:     dbPath,
		Mode:    "embedded-sqlite",
	})
	if err != nil {
		t.Fatalf("OpenScopedDB failed: %v", err)
	}
	defer func() { _ = scoped.Close() }()

	migDir := filepath.Join("..", "..", "..", "..", "db", "migrations")
	mig := dialect.NewMigrator(scoped, os.DirFS(migDir))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up failed: %v", err)
	}

	now := time.Now().UTC().Truncate(time.Second)
	ctx1001 := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 1001, ActorID: "seed"})
	ctx2002 := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 2002, ActorID: "seed"})

	// Insert 4 records in tenant 1001 + 1 record in tenant 2002
	insertRec := func(ctx context.Context, id, tid int64, recNo, state, orgPath string, sgID int64, region, classPath string, ciID int64) {
		q, args, _ := scoped.Builder().
			Insert("iam_scope_demo_record").
			Columns("id", "tenant_id", "record_no", "title_json", "state", "org_path", "support_group_id", "site_region", "cmdb_class_path", "cmdb_ci_id", "owner_phone", "internal_cost", "created_at_utc").
			Values(id, tid, recNo, `{"zh-CN":"测试单","en-US":"Test Record"}`, state, orgPath, sgID, region, classPath, ciID, "13812345678", "RMB 48,000", now).
			ToSql()
		if err := scoped.ExecTenant(ctx, q, args...); err != nil {
			t.Fatalf("insert record %s failed: %v", recNo, err)
		}
	}

	insertRec(ctx1001, 101, 1001, "REC-EAST-OPEN", "OPEN", "/1001/east/sh/", 501, "CN-EAST", "/Base/Compute/VM/", 9001)
	insertRec(ctx1001, 102, 1001, "REC-NORTH-CLOSED", "CLOSED", "/1001/north/bj/", 502, "CN-NORTH", "/Base/DB/PG/", 9002)
	insertRec(ctx1001, 103, 1001, "REC-SOUTH-WATCH", "IN_PROGRESS", "/1001/south/sz/", 503, "CN-SOUTH", "/Base/Net/LB/", 9003)
	insertRec(ctx1001, 104, 1001, "REC-WEST-HIDDEN", "OPEN", "/1001/west/cd/", 504, "CN-WEST", "/Base/Storage/SAN/", 9004)
	insertRec(ctx2002, 201, 2002, "REC-TENANT2", "OPEN", "/2002/hq/", 601, "CN-EAST", "/Base/Compute/VM/", 9005)

	// Bindings:
	// User 10 (ops_east): OPS_ENGINEER on ORG_SUBTREE:/1001/east/ + CMDB_TOPOLOGY_SUBGRAPH:9002 (reaches 102!) + L3 participant on 103!
	// User 20 (auditor_bj): SITE_AUDITOR on SITE_REGION:CN-NORTH (reaches 102 read-only, denied on write!)
	// User 30 (sub_admin, tenant 2002): TENANT_ADMIN on TENANT_ALL:* (MUST only see 201, NEVER tenant 1001!)
	insertBind := func(ctx context.Context, id, tid, subID int64, role string, st authz.ScopeType, sv string) {
		q, args, _ := scoped.Builder().
			Insert("iam_role_binding").
			Columns("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value", "created_at_utc").
			Values(id, tid, "USER", subID, role, string(st), sv, now).
			ToSql()
		if err := scoped.ExecTenant(ctx, q, args...); err != nil {
			t.Fatalf("insert binding failed: %v", err)
		}
	}
	insertBind(ctx1001, 1, 1001, 10, "OPS_ENGINEER", authz.ScopeOrgSubtree, "/1001/east/")
	insertBind(ctx1001, 2, 1001, 10, "OPS_ENGINEER", authz.ScopeCMDBTopologySubgraph, "9002")
	insertBind(ctx1001, 3, 1001, 20, "SITE_AUDITOR", authz.ScopeSiteRegion, "CN-NORTH")
	insertBind(ctx2002, 4, 2002, 30, "TENANT_ADMIN", authz.ScopeTenantAll, "*")

	// L3 ticket_participant for User 10 on Record 103
	qPart, argsPart, _ := scoped.Builder().
		Insert("ticket_participant").
		Columns("id", "tenant_id", "entity_ref", "record_id", "user_id", "participation_role", "created_at_utc").
		Values(1, 1001, "iam.demo:scope_record", 103, 10, "WATCHLIST", now).
		ToSql()
	if err := scoped.ExecTenant(ctx1001, qPart, argsPart...); err != nil {
		t.Fatalf("insert participant failed: %v", err)
	}

	funnel, err := authz.NewFunnelEngine()
	if err != nil {
		t.Fatalf("NewFunnelEngine failed: %v", err)
	}
	repo := authz.NewScopedRepo(scoped, funnel)

	// 1. User 10 (ops_east) read -> MUST see 101 (ORG_SUBTREE), 102 (CMDB_TOPOLOGY_SUBGRAPH), 103 (L3 participant), NOT 104 or 201!
	rows10, woven10, err := repo.QueryScopeDemoRecords(ctx1001, authz.AccessIntent{
		UserID:    10,
		Resource:  "scope_record",
		Action:    "read",
		EntityRef: "iam.demo:scope_record",
		Limit:     20,
	})
	if err != nil {
		t.Fatalf("ops_east read failed: %v", err)
	}
	if len(rows10) != 3 {
		t.Fatalf("expected 3 records for ops_east (101,102,103), got %d: %+v", len(rows10), rows10)
	}
	if !strings.Contains(woven10.SQL, "WITH scoped_ids AS") || !strings.Contains(woven10.SQL, "UNION") {
		t.Fatalf("expected CTE UNION SQL, got:\n%s", woven10.SQL)
	}
	// Check L4 state-driven masking: CLOSED record (102) MUST mask phone, OPEN record (101) allows READ phone
	for _, r := range rows10 {
		if r.ID == 102 && r.OwnerPhone != "138****5678" {
			t.Fatalf("expected CLOSED record owner_phone masked to 138****5678, got %q", r.OwnerPhone)
		}
		if r.ID == 101 && r.OwnerPhone != "13812345678" {
			t.Fatalf("expected OPEN record owner_phone readable for engineer, got %q", r.OwnerPhone)
		}
		if !strings.Contains(r.InternalCost, "***") {
			t.Fatalf("expected internal_cost masked for engineer, got %q", r.InternalCost)
		}
	}

	// 2. User 20 (auditor_bj) read -> sees ONLY 102, with owner_phone & internal_cost masked; write -> ErrAccessDenied!
	rows20, _, err := repo.QueryScopeDemoRecords(ctx1001, authz.AccessIntent{
		UserID:    20,
		Resource:  "scope_record",
		Action:    "read",
		EntityRef: "iam.demo:scope_record",
	})
	if err != nil || len(rows20) != 1 || rows20[0].ID != 102 {
		t.Fatalf("expected auditor_bj to see only record 102, got len=%d err=%v", len(rows20), err)
	}
	if _, _, err := repo.QueryScopeDemoRecords(ctx1001, authz.AccessIntent{
		UserID:    20,
		Resource:  "scope_record",
		Action:    "write",
		EntityRef: "iam.demo:scope_record",
	}); !errors.Is(err, authz.ErrAccessDenied) {
		t.Fatalf("expected ErrAccessDenied for auditor write, got %v", err)
	}

	// 3. User 30 (tenant 2002 TENANT_ADMIN) -> L0 hard isolation sees ONLY 201!
	rows30, _, err := repo.QueryScopeDemoRecords(ctx2002, authz.AccessIntent{
		UserID:    30,
		Resource:  "scope_record",
		Action:    "read",
		EntityRef: "iam.demo:scope_record",
	})
	if err != nil || len(rows30) != 1 || rows30[0].ID != 201 {
		t.Fatalf("L0 tenant isolation failed! tenant 2002 saw %+v (err=%v)", rows30, err)
	}
}

func TestScopeWeaverPostgresPlaceholderRebind(t *testing.T) {
	pgDialect, _ := dialect.NewDialect("postgres")
	weaver := authz.NewScopeWeaver(pgDialect)
	woven, err := weaver.WeaveScopeDemoQuery(
		authz.AccessIntent{TenantID: 1001, UserID: 10, Resource: "scope_record", Action: "read", EntityRef: "iam.demo:scope_record", Limit: 10, Offset: 0},
		[]authz.RoleBinding{
			{RoleCode: "OPS_ENGINEER", ScopeType: authz.ScopeSupportGroup, ScopeValue: "501"},
			{RoleCode: "OPS_ENGINEER", ScopeType: authz.ScopeCMDBClassPath, ScopeValue: "/Base/Compute/"},
		},
		[]string{"OPS_ENGINEER"},
	)
	if err != nil {
		t.Fatalf("WeaveScopeDemoQuery(pg) failed: %v", err)
	}
	if !strings.Contains(woven.SQL, "$1") || strings.Contains(woven.SQL, "?") {
		t.Fatalf("expected PostgreSQL $N placeholders, got:\n%s", woven.SQL)
	}
}
