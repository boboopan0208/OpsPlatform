package governance

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/dialect"
)

func setupGovTestDB(t *testing.T) (*dialect.ScopedDB, context.Context) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "gov_test.db")
	db, err := dialect.OpenScopedDB(dialect.Config{
		Dialect: "sqlite",
		DSN:     dbPath,
		Mode:    "embedded-sqlite",
	})
	if err != nil {
		t.Fatalf("open sqlite db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{
		TenantID: 1001,
		ActorID:  "admin",
		Locale:   "zh-CN",
	})
	return db, ctx
}

func TestTasksLifecycleReorderAndAudit(t *testing.T) {
	db, ctx := setupGovTestDB(t)
	svc := NewService(db)
	now := time.Now().UTC()
	bg := context.Background()

	// Missing tenant guards
	if _, err := svc.ListTasks(bg, "incident", "1"); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.GetTask(bg, 1); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.CreateTask(bg, CreateTaskInput{}, 1, "a", now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.UpdateTask(bg, 1, UpdateTaskInput{}, 1, "a", now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if err := svc.DeleteTask(bg, 1, 1, "a", now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.ReorderTasks(bg, "incident", "1", nil, 1, "a", now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.ListAuditLogs(bg, "incident", "1", 10); err == nil {
		t.Fatalf("expected tenant error")
	}
	if err := svc.RecordFieldDiffs(bg, "incident", "1", "INC-1", 1, "a", "UPDATE", nil, now); err == nil {
		t.Fatalf("expected tenant error")
	}

	// Validation check
	if _, err := svc.CreateTask(ctx, CreateTaskInput{ModuleKey: "", RecordID: "", Title: ""}, 1, "admin", now); err == nil {
		t.Fatalf("expected validation error for empty task input")
	}

	// Create 2 tasks (auto seqNo 1 & 2)
	t1, err := svc.CreateTask(ctx, CreateTaskInput{
		ModuleKey:       "incident",
		RecordID:        "9001",
		RecordNo:        "INC-9001",
		Title:           "检查数据库主从延迟",
		Description:     "确认主库与只读副本复制位点",
		Status:          "PENDING",
		AssigneeUserID:  1502,
		AssigneeName:    "张明",
		PlannedStartUTC: "2026-12-07T02:00:00Z",
		PlannedEndUTC:   "2026-12-07T04:00:00Z",
	}, 1501, "admin", now)
	if err != nil {
		t.Fatalf("CreateTask t1: %v", err)
	}
	if t1.SeqNo != 1 {
		t.Fatalf("expected seqNo 1, got %d", t1.SeqNo)
	}

	t2, err := svc.CreateTask(ctx, CreateTaskInput{
		ModuleKey: "incident",
		RecordID:  "9001",
		RecordNo:  "INC-9001",
		Title:     "扩容连接池并回归验证",
		Status:    "COMPLETED", // auto-fills actualCompletedUtc
	}, 1501, "admin", now.Add(time.Second))
	if err != nil {
		t.Fatalf("CreateTask t2: %v", err)
	}
	if t2.SeqNo != 2 || t2.ActualCompletedUTC == "" {
		t.Fatalf("unexpected t2: %+v", t2)
	}

	// Edit task t1 (all fields + status -> COMPLETED auto-filling actualCompletedUtc)
	id1, _ := strconv.ParseInt(t1.ID, 10, 64)
	id2, _ := strconv.ParseInt(t2.ID, 10, 64)
	newSeq := 5
	newTitle := "检查主从延迟并切换读流量"
	newDesc := "补充慢查询检查"
	newSt := "COMPLETED"
	newUid := int64(1501)
	newUname := "管理员"
	newStart := "2026-12-07T02:30:00Z"
	newEnd := "2026-12-07T05:00:00Z"
	upd1, err := svc.UpdateTask(ctx, id1, UpdateTaskInput{
		SeqNo:           &newSeq,
		Title:           &newTitle,
		Description:     &newDesc,
		Status:          &newSt,
		AssigneeUserID:  &newUid,
		AssigneeName:    &newUname,
		PlannedStartUTC: &newStart,
		PlannedEndUTC:   &newEnd,
	}, 1501, "admin", now.Add(2*time.Second))
	if err != nil {
		t.Fatalf("UpdateTask: %v", err)
	}
	if upd1.SeqNo != 5 || upd1.ActualCompletedUTC == "" || upd1.Status != "COMPLETED" {
		t.Fatalf("unexpected updated task: %+v", upd1)
	}

	// Explicit actualCompletedUtc edit
	explicitDone := "2026-12-07T04:45:00Z"
	if _, err := svc.UpdateTask(ctx, id1, UpdateTaskInput{ActualCompletedUTC: &explicitDone}, 1501, "admin", now.Add(3*time.Second)); err != nil {
		t.Fatalf("UpdateTask actualDone: %v", err)
	}

	// Reorder tasks (drag & drop swap: t2 -> 1, t1 -> 2)
	if _, err := svc.ReorderTasks(ctx, "", "", nil, 1501, "admin", now); err == nil {
		t.Fatalf("expected reorder validation error")
	}
	reordered, err := svc.ReorderTasks(ctx, "incident", "9001", []TaskOrderItem{
		{ID: id2, SeqNo: 1},
		{ID: id1, SeqNo: 0}, // falls back to index+1 = 2
	}, 1501, "admin", now.Add(4*time.Second))
	if err != nil {
		t.Fatalf("ReorderTasks: %v", err)
	}
	if len(reordered) != 2 || reordered[0].ID != t2.ID || reordered[0].SeqNo != 1 || reordered[1].SeqNo != 2 {
		t.Fatalf("unexpected reordered tasks: %+v", reordered)
	}

	// Delete task t2 + not-found error check
	if err := svc.DeleteTask(ctx, id2, 1501, "admin", now.Add(5*time.Second)); err != nil {
		t.Fatalf("DeleteTask: %v", err)
	}
	if err := svc.DeleteTask(ctx, 999999, 1501, "admin", now); err != ErrTaskNotFound {
		t.Fatalf("expected ErrTaskNotFound, got %v", err)
	}
	if _, err := svc.UpdateTask(ctx, 999999, UpdateTaskInput{}, 1501, "admin", now); err != ErrTaskNotFound {
		t.Fatalf("expected ErrTaskNotFound on update, got %v", err)
	}

	// Verify global audit logs captured create, field diffs, reorder, and delete
	longVal := strings.Repeat("A", 450)
	_ = svc.RecordFieldDiffs(ctx, "incident", "9001", "INC-9001", 1501, "", "CREATE", []FieldChange{
		{FieldKey: "desc", FieldLabel: "", OldValue: "", NewValue: longVal},
	}, now.Add(6*time.Second))
	_ = svc.RecordFieldDiffs(ctx, "incident", "9001", "INC-9001", 1501, "admin", "LINK", []FieldChange{
		{FieldKey: "ci", FieldLabel: "关联CI", NewValue: "DB-PG-CORE"},
	}, now.Add(7*time.Second))
	// No-op UPDATE (old == new) should be skipped cleanly
	_ = svc.RecordFieldDiffs(ctx, "incident", "9001", "INC-9001", 1501, "admin", "UPDATE", []FieldChange{
		{FieldKey: "same", OldValue: "X", NewValue: "X"},
	}, now.Add(8*time.Second))

	logs, err := svc.ListAuditLogs(ctx, "incident", "9001", 0)
	if err != nil {
		t.Fatalf("ListAuditLogs: %v", err)
	}
	if len(logs) < 8 {
		t.Fatalf("expected >=8 audit entries, got %d", len(logs))
	}
}

func TestAutoExtensibleRoleModuleMatrix(t *testing.T) {
	db, ctx := setupGovTestDB(t)
	svc := NewService(db)
	now := time.Now().UTC()
	bg := context.Background()

	if _, err := svc.ListRoleModuleMatrix(bg, nil); err == nil {
		t.Fatalf("expected tenant error")
	}
	if err := svc.SaveRoleModulePermissions(bg, "AUDITOR", nil, 1, "a", now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if err := svc.SaveRoleModulePermissions(ctx, "", nil, 1, "a", now); err == nil {
		t.Fatalf("expected validation error for empty roleCode")
	}

	// Seed a couple of roles in iam_role
	for _, r := range []struct {
		id   int64
		code string
		zh   string
	}{
		{201, "TENANT_ADMIN", "租户管理员"},
		{202, "IT_ENGINEER", "运维工程师"},
		{203, "AUDITOR", "审计员"},
		{204, "REQUESTER", "最终用户"},
		{205, "CUSTOM_OPS", "自定义专员"},
	} {
		q, a, _ := db.Builder().
			Insert("iam_role").
			Columns("id", "tenant_id", "role_code", "name_json", "description_json", "permissions_json", "is_system", "created_at_utc").
			Values(r.id, 1001, r.code, `{"zh-CN":"`+r.zh+`","en-US":"`+r.code+`"}`, `{}`, `[]`, 1, now).
			ToSql()
		if err := db.ExecTenant(ctx, q, a...); err != nil {
			t.Fatalf("insert iam_role %s: %v", r.code, err)
		}
	}

	// Dynamic future Bundle module automatically appears in matrix!
	extra := []ModuleDescriptor{
		{Key: "bundle:itsm.problem", NameZh: "问题管理", NameEn: "Problem Management"},
		{Key: "incidents", NameZh: "duplicate skipped"}, // dedup check
	}
	mat, err := svc.ListRoleModuleMatrix(ctx, extra)
	if err != nil {
		t.Fatalf("ListRoleModuleMatrix: %v", err)
	}
	foundDyn := false
	for _, m := range mat.Modules {
		if m.Key == "bundle:itsm.problem" && m.Source == "BUNDLE" && m.Portal == "ops" {
			foundDyn = true
		}
	}
	if !foundDyn {
		t.Fatalf("expected dynamic bundle module in matrix")
	}
	if !mat.Matrix["TENANT_ADMIN"]["bundle:itsm.problem"].CanEdit {
		t.Fatalf("expected TENANT_ADMIN to auto-receive full permissions on new module")
	}
	if mat.Matrix["AUDITOR"]["incidents"].CanCreate {
		t.Fatalf("expected AUDITOR to default to read-only")
	}

	// Save custom module permissions for AUDITOR (setting CanCreate=true auto-enables CanView=true!)
	if err := svc.SaveRoleModulePermissions(ctx, "AUDITOR", []ModulePermDTO{
		{ModuleKey: "reports", CanView: false, CanCreate: true, CanEdit: true},
		{ModuleKey: "incidents", CanView: false, CanCreate: false, CanEdit: false},
		{ModuleKey: "bundle:itsm.problem", CanView: true, CanCreate: false, CanEdit: false},
	}, 1501, "admin", now); err != nil {
		t.Fatalf("SaveRoleModulePermissions: %v", err)
	}

	// Reload matrix and verify persistence
	mat2, err := svc.ListRoleModuleMatrix(ctx, extra)
	if err != nil {
		t.Fatalf("ListRoleModuleMatrix reload: %v", err)
	}
	if !mat2.Matrix["AUDITOR"]["reports"].CanView || !mat2.Matrix["AUDITOR"]["reports"].CanCreate {
		t.Fatalf("expected reports view+create saved for AUDITOR: %+v", mat2.Matrix["AUDITOR"]["reports"])
	}
	if mat2.Matrix["AUDITOR"]["incidents"].CanView {
		t.Fatalf("expected incidents hidden for AUDITOR after explicit revoke")
	}

	// Resolve effective union of permissions for a user with [AUDITOR, REQUESTER]
	eff := svc.ResolveUserModulePermissions(ctx, []string{"AUDITOR", "REQUESTER"}, extra)
	if !eff["reports"].CanEdit || !eff["requests"].CanCreate || eff["incidents"].CanView {
		t.Fatalf("unexpected resolved user module permissions: reports=%+v requests=%+v incidents=%+v", eff["reports"], eff["requests"], eff["incidents"])
	}
}
