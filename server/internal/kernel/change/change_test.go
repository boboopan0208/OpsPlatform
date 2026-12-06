package change_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/change"
	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/workflow"
)

func setupChangeTest(t *testing.T) (*change.Service, *dialect.ScopedDB, context.Context) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "chg_m5.db")
	db, err := dialect.OpenScopedDB(dialect.Config{Dialect: "sqlite", DSN: dbPath, Mode: "embedded-sqlite"})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}

	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{
		TenantID: 1001, ActorID: "admin", Locale: "zh-CN",
	})
	now := time.Date(2026, 12, 6, 8, 0, 0, 0, time.UTC)

	// Seed minimal CMDB class + 2 CIs + 1 dependency relation for topology impact & staging tests
	cmdbEng := cmdb.NewEngine(db)
	qCls, aCls, _ := db.Builder().
		Insert("cmdb_class_meta").
		Columns("id", "tenant_id", "class_key", "parent_path", "class_path", "display_name_json", "description_json", "is_abstract", "layer", "icon_key", "traits_json", "attributes_json", "created_at_utc").
		Values(3001, 1001, "ci_server", "", "/ci_server", `{"zh-CN":"服务器","en-US":"Server"}`, `{}`, 0, "INFRA", "server", `[]`, `[]`, now).
		ToSql()
	if err := db.ExecTenant(ctx, qCls, aCls...); err != nil {
		t.Fatalf("seed cmdb class: %v", err)
	}
	for _, ci := range []struct {
		id     int64
		code   string
		name   string
		status string
		custom string
	}{
		{3210, "VM-SH-DB-01", `{"zh-CN":"上海主库","en-US":"SH Primary DB"}`, "ACTIVE", `{"cpu":"16C","memory":"64G","version":"16.1"}`},
		{3211, "APP-PAY-CORE", `{"zh-CN":"核心支付服务","en-US":"Core Payment"}`, "ACTIVE", `{"tier":"T0"}`},
	} {
		qCI, aCI, _ := db.Builder().
			Insert("cmdb_ci_instance").
			Columns("id", "tenant_id", "ci_code", "class_id", "class_path", "name_json", "lifecycle_status", "env_tier", "owner_user_id", "org_path", "support_group_id", "site_region", "custom_fields_json", "created_at_utc", "updated_at_utc").
			Values(ci.id, 1001, ci.code, 3001, "/ci_server", ci.name, ci.status, "PROD", 1501, "/hq/east", 1401, "CN-EAST", ci.custom, now, now).
			ToSql()
		if err := db.ExecTenant(ctx, qCI, aCI...); err != nil {
			t.Fatalf("seed ci %d: %v", ci.id, err)
		}
	}
	// Seed closure APP-PAY-CORE depends on VM-SH-DB-01
	qClos, aClos, _ := db.Builder().
		Insert("cmdb_topology_closure").
		Columns("id", "tenant_id", "ancestor_ci_id", "descendant_ci_id", "depth", "path_str", "impact_score", "updated_at_utc").
		Values(3501, 1001, 3211, 3210, 1, "3211->3210", 0.9, now).
		ToSql()
	if err := db.ExecTenant(ctx, qClos, aClos...); err != nil {
		t.Fatalf("seed closure: %v", err)
	}

	// Publish minimal workflow definitions for STANDARD & NORMAL change policies
	wfEng := workflow.NewEngine(db, cmdbEng)
	for _, defKey := range []string{"itsm.access_provisioning", "itsm.emergency_fulfillment"} {
		_, err := wfEng.PublishDefinition(ctx, workflow.PublishInput{
			DefKey: defKey,
			Name:   metadata.I18nText{ZhCN: defKey, EnUS: defKey},
			DAG: workflow.DAGDefinition{
				Nodes: []workflow.NodeSpec{
					{ID: "start", Type: workflow.NodeStart, Label: metadata.I18nText{ZhCN: "开始", EnUS: "Start"}},
					{ID: "end", Type: workflow.NodeEnd, Label: metadata.I18nText{ZhCN: "结束", EnUS: "End"}},
				},
				Edges: []workflow.EdgeSpec{{ID: "e1", Source: "start", Target: "end"}},
			},
		}, now)
		if err != nil {
			t.Fatalf("publish workflow %s: %v", defKey, err)
		}
	}

	return change.NewService(db, cmdbEng, wfEng), db, ctx
}

func readProductionCI(t *testing.T, db *dialect.ScopedDB, ctx context.Context, ciID int64) (string, string, map[string]any) {
	t.Helper()
	var row struct {
		LifecycleStatus  string `db:"lifecycle_status"`
		EnvTier          string `db:"env_tier"`
		CustomFieldsJSON string `db:"custom_fields_json"`
	}
	q, a, _ := db.Builder().Select("lifecycle_status", "env_tier", "custom_fields_json").From("cmdb_ci_instance").Where(sq.Eq{"tenant_id": 1001, "id": ciID}).ToSql()
	if err := db.GetTenant(ctx, &row, q, a...); err != nil {
		t.Fatalf("read production CI %d: %v", ciID, err)
	}
	cf := map[string]any{}
	_ = json.Unmarshal([]byte(row.CustomFieldsJSON), &cf)
	return row.LifecycleStatus, row.EnvTier, cf
}

func TestChangeCategoryPolicyAndTransactionalCMDBStagingCommitAndRollback(t *testing.T) {
	svc, db, ctx := setupChangeTest(t)
	now := time.Date(2026, 12, 6, 10, 0, 0, 0, time.UTC)

	// 1. List default 3 category policies & reconfigure EMERGENCY workflow
	pols, err := svc.ListCategoryPolicies(ctx)
	if err != nil || len(pols) != 3 {
		t.Fatalf("expected 3 default category policies, got %d err=%v", len(pols), err)
	}
	updPol, err := svc.UpsertCategoryPolicy(ctx, change.UpsertCategoryPolicyInput{
		Category:         change.CategoryEmergency,
		WorkflowKey:      "itsm.access_provisioning",
		AutoApprove:      false,
		RequireCAB:       true,
		DefaultRiskLevel: "CRITICAL",
		LeadTimeHours:    0,
	}, "admin", now)
	if err != nil || updPol.WorkflowKey != "itsm.access_provisioning" || updPol.DefaultRiskLevel != "CRITICAL" {
		t.Fatalf("UpsertCategoryPolicy failed: %+v err=%v", updPol, err)
	}
	// Update existing policy branch
	if _, err := svc.UpsertCategoryPolicy(ctx, change.UpsertCategoryPolicyInput{
		Category: change.CategoryEmergency, WorkflowKey: "itsm.emergency_fulfillment", RequireCAB: true,
	}, "admin", now.Add(time.Minute)); err != nil {
		t.Fatalf("UpsertCategoryPolicy second update failed: %v", err)
	}

	// 2. Create NORMAL Change Request with initial CI 3210
	det, err := svc.CreateChange(ctx, change.CreateChangeInput{
		Title:              "升级上海主库内存至 128G 并升版 PG 16.4",
		Description:        "双十一大促前扩容",
		Category:           change.CategoryNormal,
		PlannedStartUTC:    "2026-12-07T02:00:00Z",
		PlannedEndUTC:      "2026-12-07T04:00:00Z",
		ImplementationPlan: "1. 切换只读副本 2. 扩容内存 3. 升级小版本",
		RollbackPlan:       "快照回滚",
		RequesterUserID:    1501,
		RequesterName:      "admin",
		InitialCIIDs:       []int64{3210},
	}, now)
	if err != nil || det.Change.WorkflowKey != "itsm.emergency_fulfillment" || len(det.StagedCIs) != 1 {
		t.Fatalf("CreateChange failed: %+v err=%v", det, err)
	}

	// 3. Stage CI attribute modifications (cpu/memory/version + lifecycleStatus) into temporary staging table!
	staged, err := svc.StageCIAttributes(ctx, det.Change.ID, change.StageCIAttributesInput{
		CIID: 3210,
		Patch: change.CISnapshot{
			Name:            metadata.I18nText{ZhCN: "上海主库 (128G 扩容版)", EnUS: "SH Primary DB (128G)"},
			LifecycleStatus: "MAINTENANCE_VERIFIED",
			EnvTier:         "PROD",
			CustomFields:    map[string]any{"memory": "128G", "version": "16.4"},
		},
	}, "ops_east", now.Add(2*time.Minute))
	if err != nil || staged.Status != change.StagingStaged || len(staged.Diffs) < 3 {
		t.Fatalf("StageCIAttributes failed: %+v err=%v", staged, err)
	}

	// HARD ASSERTION #1: Production CMDB MUST STILL BE UNCHANGED while Change is in flight!
	prodStatus, _, prodCF := readProductionCI(t, db, ctx, 3210)
	if prodStatus != "ACTIVE" || prodCF["memory"] != "64G" || prodCF["version"] != "16.1" {
		t.Fatalf("HARD REDLINE VIOLATION: production CMDB was modified before Change completed! status=%s cf=%+v", prodStatus, prodCF)
	}

	// 4. Create a second overlapping Change on CI 3210 to verify collision detection!
	detConflict, err := svc.CreateChange(ctx, change.CreateChangeInput{
		Title:           "并发内核打补丁（与主库扩容时间窗冲突）",
		Category:        change.CategoryStandard,
		PlannedStartUTC: "2026-12-07T03:00:00Z",
		PlannedEndUTC:   "2026-12-07T05:00:00Z",
		RequesterUserID: 1501,
		RequesterName:   "admin",
		InitialCIIDs:    []int64{3210},
	}, now.Add(3*time.Minute))
	if err != nil || len(detConflict.Conflicts) == 0 {
		t.Fatalf("expected change window conflict on CI 3210, got %+v err=%v", detConflict, err)
	}

	// 5. Rollback/Cancel the conflicting change -> verify staging becomes CANCELLED and production CMDB untouched!
	_, err = svc.StageCIAttributes(ctx, detConflict.Change.ID, change.StageCIAttributesInput{
		CIID:  3210,
		Patch: change.CISnapshot{CustomFields: map[string]any{"memory": "999G_SHOULD_NOT_COMMIT"}},
	}, "admin", now.Add(4*time.Minute))
	if err != nil {
		t.Fatalf("stage conflict change failed: %v", err)
	}
	cancelledDet, err := svc.TransitionChange(ctx, detConflict.Change.ID, change.StateCancelled, "admin", "避让主库扩容窗口", now.Add(5*time.Minute))
	if err != nil || cancelledDet.Change.State != change.StateCancelled || cancelledDet.StagedCIs[0].Status != change.StagingCancelled {
		t.Fatalf("cancel change failed: %+v err=%v", cancelledDet, err)
	}
	_, _, prodCFCheck := readProductionCI(t, db, ctx, 3210)
	if prodCFCheck["memory"] != "64G" {
		t.Fatalf("cancelled change polluted production CMDB! cf=%+v", prodCFCheck)
	}

	// 6. Launch bound workflow & walk primary Change through CAB_APPROVAL -> SCHEDULED -> IMPLEMENTING -> CLOSED!
	detWF, err := svc.SubmitForWorkflow(ctx, det.Change.ID, 1501, "admin", now.Add(6*time.Minute))
	if err != nil || detWF.Change.State != change.StateCABApproval || detWF.Change.WorkflowInstanceID == 0 {
		t.Fatalf("SubmitForWorkflow failed: %+v err=%v", detWF, err)
	}
	if _, err := svc.TransitionChange(ctx, det.Change.ID, change.StateScheduled, "admin", "CAB通过", now.Add(7*time.Minute)); err != nil {
		t.Fatalf("transition to SCHEDULED failed: %v", err)
	}
	if _, err := svc.TransitionChange(ctx, det.Change.ID, change.StateImplementing, "admin", "开始实施", now.Add(8*time.Minute)); err != nil {
		t.Fatalf("transition to IMPLEMENTING failed: %v", err)
	}
	closedDet, err := svc.TransitionChange(ctx, det.Change.ID, change.StateClosed, "admin", "实施成功并验证通过", now.Add(9*time.Minute))
	if err != nil || !closedDet.Change.CMDBCommitted || closedDet.StagedCIs[0].Status != change.StagingCommitted {
		t.Fatalf("closing change must commit staged CIs to CMDB: %+v err=%v", closedDet, err)
	}

	// HARD ASSERTION #2: Production CMDB MUST NOW REFLECT THE COMMITTED ATTRIBUTES (while preserving untouched `cpu: 16C`)!
	prodStatusAfter, _, prodCFAfter := readProductionCI(t, db, ctx, 3210)
	if prodStatusAfter != "MAINTENANCE_VERIFIED" || prodCFAfter["memory"] != "128G" || prodCFAfter["version"] != "16.4" || prodCFAfter["cpu"] != "16C" {
		t.Fatalf("expected production CMDB updated atomically on change close, got status=%s cf=%+v", prodStatusAfter, prodCFAfter)
	}

	// Verify locked change rejects further staging & invalid category/transition return clean errors
	if _, err := svc.StageCIAttributes(ctx, det.Change.ID, change.StageCIAttributesInput{CIID: 3210}, "admin", now); !errors.Is(err, change.ErrChangeLocked) {
		t.Fatalf("expected ErrChangeLocked on closed change, got %v", err)
	}
	if _, err := svc.CreateChange(ctx, change.CreateChangeInput{Title: "Bad", Category: "UNKNOWN"}, now); !errors.Is(err, change.ErrInvalidCategory) {
		t.Fatalf("expected ErrInvalidCategory, got %v", err)
	}
	if _, err := svc.TransitionChange(ctx, det.Change.ID, change.StateDraft, "admin", "", now); !errors.Is(err, change.ErrInvalidTransition) {
		t.Fatalf("expected ErrInvalidTransition, got %v", err)
	}

	// Verify RemoveStagedCI and ListChanges
	det3, _ := svc.CreateChange(ctx, change.CreateChangeInput{Title: "Temp Std", Category: change.CategoryStandard, InitialCIIDs: []int64{3211}}, now)
	if err := svc.RemoveStagedCI(ctx, det3.Change.ID, 3211, now); err != nil {
		t.Fatalf("RemoveStagedCI failed: %v", err)
	}
	if list, err := svc.ListChanges(ctx, change.CategoryNormal, ""); err != nil || len(list) != 1 {
		t.Fatalf("ListChanges(NORMAL) failed: %d err=%v", len(list), err)
	}

	// 7. Test Batch Multi-CI Association, Inline Update, Activity Notes & Personal/Public Change Templates!
	detBatch, err := svc.BatchStageCIs(ctx, det3.Change.ID, []int64{3210, 3211}, "admin", now.Add(10*time.Minute))
	if err != nil || len(detBatch.StagedCIs) != 2 || len(detBatch.Activities) == 0 {
		t.Fatalf("BatchStageCIs expected 2 CIs & activities, got %+v err=%v", detBatch, err)
	}
	newReason := "Capacity Expansion"
	newSite := "CN-East / Shanghai"
	newTitle := "Updated Std Change"
	newDesc := "Updated Desc"
	newImp := "2-Significant/Large"
	newUrg := "2-High"
	newPrio := "P2"
	newComp := "Apex Global"
	newCust := "Liam Shay"
	newSvc := "Online Payment"
	newCoord := "CAB Group"
	newImpl := "Step 1"
	newRb := "Rollback 1"
	newStart := "2026-12-08T02:00:00Z"
	newEnd := "2026-12-08T04:00:00Z"
	updInline, err := svc.UpdateChangeInline(ctx, det3.Change.ID, change.UpdateChangeInlineInput{
		Title: &newTitle, Description: &newDesc, Impact: &newImp, Urgency: &newUrg, Priority: &newPrio,
		ChangeReason: &newReason, LocationCompany: &newComp, LocationSite: &newSite, CustomerName: &newCust,
		ServiceName: &newSvc, CoordinatorGroup: &newCoord, ImplementationPlan: &newImpl, RollbackPlan: &newRb,
		PlannedStartUTC: &newStart, PlannedEndUTC: &newEnd,
	}, "admin", now.Add(11*time.Minute))
	if err != nil || updInline.Change.ChangeReason != newReason || updInline.Change.Title != newTitle {
		t.Fatalf("UpdateChangeInline failed: %+v err=%v", updInline, err)
	}
	if _, err := svc.AddActivity(ctx, det3.Change.ID, "admin", "NOTE", "PUBLIC", "  ", now); err == nil {
		t.Fatal("expected error for empty activity content")
	}

	// Save existing change as PERSONAL template (owned by 1501) and PUBLIC template
	tplPersonal, err := svc.SaveChangeAsTemplate(ctx, det3.Change.ID, change.SaveAsTemplateInput{
		Name: "我的个人扩容模板", Scope: change.TemplateScopePersonal,
	}, 1501, "admin", now.Add(12*time.Minute))
	if err != nil || tplPersonal.Scope != change.TemplateScopePersonal || len(tplPersonal.DefaultCIIDs) != 2 {
		t.Fatalf("SaveChangeAsTemplate(PERSONAL) failed: %+v err=%v", tplPersonal, err)
	}
	tplPublic, err := svc.SaveChangeAsTemplate(ctx, det3.Change.ID, change.SaveAsTemplateInput{
		Name: "公共标准扩容模板", Scope: change.TemplateScopePublic,
	}, 1501, "admin", now.Add(13*time.Minute))
	if err != nil || tplPublic.Scope != change.TemplateScopePublic {
		t.Fatalf("SaveChangeAsTemplate(PUBLIC) failed: %+v err=%v", tplPublic, err)
	}

	// Owner 1501 sees BOTH templates (2); another user 1502 sees ONLY the PUBLIC template (1)!
	if list1501, err := svc.ListTemplates(ctx, 1501, ""); err != nil || len(list1501) != 2 {
		t.Fatalf("expected 2 templates for owner 1501, got %d err=%v", len(list1501), err)
	}
	if listP, err := svc.ListTemplates(ctx, 1501, change.TemplateScopePersonal); err != nil || len(listP) != 1 {
		t.Fatalf("expected 1 personal template, got %d err=%v", len(listP), err)
	}
	if listPub, err := svc.ListTemplates(ctx, 1501, change.TemplateScopePublic); err != nil || len(listPub) != 1 {
		t.Fatalf("expected 1 public template, got %d err=%v", len(listPub), err)
	}
	if list1502, err := svc.ListTemplates(ctx, 1502, ""); err != nil || len(list1502) != 1 || list1502[0].Scope != change.TemplateScopePublic {
		t.Fatalf("expected strictly 1 PUBLIC template for user 1502, got %+v err=%v", list1502, err)
	}
	if err := svc.DeleteTemplate(ctx, tplPersonal.ID, 1501, false); err != nil {
		t.Fatalf("DeleteTemplate failed: %v", err)
	}
}
