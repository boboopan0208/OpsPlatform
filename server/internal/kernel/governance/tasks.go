package governance

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
)

var ErrTaskNotFound = errors.New("task not found")

// TaskDTO represents a universal reusable task linked to any module record
// (incident, change, service_request, cmdb_ci, or future custom modules).
type TaskDTO struct {
	ID                 string `json:"id"`
	TenantID           int64  `json:"tenantId"`
	ModuleKey          string `json:"moduleKey"`
	RecordID           string `json:"recordId"`
	RecordNo           string `json:"recordNo"`
	SeqNo              int    `json:"seqNo"`
	Title              string `json:"title"`
	Description        string `json:"description"`
	Status             string `json:"status"` // PENDING | IN_PROGRESS | BLOCKED | COMPLETED | CANCELLED
	AssigneeUserID     int64  `json:"assigneeUserId"`
	AssigneeName       string `json:"assigneeName"`
	PlannedStartUTC    string `json:"plannedStartUtc"`
	PlannedEndUTC      string `json:"plannedEndUtc"`
	ActualCompletedUTC string `json:"actualCompletedUtc"`
	CreatedBy          string `json:"createdBy"`
	CreatedAtUTC       string `json:"createdAtUtc"`
	UpdatedAtUTC       string `json:"updatedAtUtc"`
}

type CreateTaskInput struct {
	ModuleKey          string `json:"moduleKey" required:"true"`
	RecordID           string `json:"recordId" required:"true"`
	RecordNo           string `json:"recordNo,omitempty"`
	SeqNo              int    `json:"seqNo,omitempty"`
	Title              string `json:"title" required:"true"`
	Description        string `json:"description,omitempty"`
	Status             string `json:"status,omitempty"`
	AssigneeUserID     int64  `json:"assigneeUserId,omitempty"`
	AssigneeName       string `json:"assigneeName,omitempty"`
	PlannedStartUTC    string `json:"plannedStartUtc,omitempty"`
	PlannedEndUTC      string `json:"plannedEndUtc,omitempty"`
	ActualCompletedUTC string `json:"actualCompletedUtc,omitempty"`
}

type UpdateTaskInput struct {
	SeqNo              *int    `json:"seqNo,omitempty"`
	Title              *string `json:"title,omitempty"`
	Description        *string `json:"description,omitempty"`
	Status             *string `json:"status,omitempty"`
	AssigneeUserID     *int64  `json:"assigneeUserId,omitempty"`
	AssigneeName       *string `json:"assigneeName,omitempty"`
	PlannedStartUTC    *string `json:"plannedStartUtc,omitempty"`
	PlannedEndUTC      *string `json:"plannedEndUtc,omitempty"`
	ActualCompletedUTC *string `json:"actualCompletedUtc,omitempty"`
}

type TaskOrderItem struct {
	ID    int64 `json:"id"`
	SeqNo int   `json:"seqNo"`
}

type dbTaskRow struct {
	ID                 int64     `db:"id"`
	TenantID           int64     `db:"tenant_id"`
	ModuleKey          string    `db:"module_key"`
	RecordID           string    `db:"record_id"`
	RecordNo           string    `db:"record_no"`
	SeqNo              int       `db:"seq_no"`
	Title              string    `db:"title"`
	Description        string    `db:"description"`
	Status             string    `db:"status"`
	AssigneeUserID     int64     `db:"assignee_user_id"`
	AssigneeName       string    `db:"assignee_name"`
	PlannedStartUTC    string    `db:"planned_start_utc"`
	PlannedEndUTC      string    `db:"planned_end_utc"`
	ActualCompletedUTC string    `db:"actual_completed_utc"`
	CreatedBy          string    `db:"created_by"`
	CreatedAtUTC       time.Time `db:"created_at_utc"`
	UpdatedAtUTC       time.Time `db:"updated_at_utc"`
}

func normalizeTaskStatus(raw string) string {
	switch strings.ToUpper(strings.TrimSpace(raw)) {
	case "PENDING", "IN_PROGRESS", "BLOCKED", "COMPLETED", "CANCELLED":
		return strings.ToUpper(strings.TrimSpace(raw))
	default:
		return "PENDING"
	}
}

func toTaskDTO(r dbTaskRow) TaskDTO {
	return TaskDTO{
		ID:                 fmt.Sprintf("%d", r.ID),
		TenantID:           r.TenantID,
		ModuleKey:          r.ModuleKey,
		RecordID:           r.RecordID,
		RecordNo:           r.RecordNo,
		SeqNo:              r.SeqNo,
		Title:              r.Title,
		Description:        r.Description,
		Status:             r.Status,
		AssigneeUserID:     r.AssigneeUserID,
		AssigneeName:       r.AssigneeName,
		PlannedStartUTC:    r.PlannedStartUTC,
		PlannedEndUTC:      r.PlannedEndUTC,
		ActualCompletedUTC: r.ActualCompletedUTC,
		CreatedBy:          r.CreatedBy,
		CreatedAtUTC:       r.CreatedAtUTC.UTC().Format(time.RFC3339),
		UpdatedAtUTC:       r.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}
}

func (s *Service) ListTasks(ctx context.Context, moduleKey, recordID string) ([]TaskDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	qb := s.db.Builder().
		Select("id", "tenant_id", "module_key", "record_id", "record_no", "seq_no", "title", "description", "status", "assignee_user_id", "assignee_name", "planned_start_utc", "planned_end_utc", "actual_completed_utc", "created_by", "created_at_utc", "updated_at_utc").
		From("sys_task").
		Where(sq.Eq{"tenant_id": tc.TenantID})
	if m := strings.ToLower(strings.TrimSpace(moduleKey)); m != "" {
		qb = qb.Where(sq.Eq{"module_key": m})
	}
	if r := strings.TrimSpace(recordID); r != "" {
		qb = qb.Where(sq.Eq{"record_id": r})
	}
	q, a, _ := qb.OrderBy("seq_no ASC, id ASC").ToSql()

	var rows []dbTaskRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]TaskDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, toTaskDTO(r))
	}
	return out, nil
}

func (s *Service) GetTask(ctx context.Context, id int64) (*TaskDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	var r dbTaskRow
	q, a, _ := s.db.Builder().
		Select("id", "tenant_id", "module_key", "record_id", "record_no", "seq_no", "title", "description", "status", "assignee_user_id", "assignee_name", "planned_start_utc", "planned_end_utc", "actual_completed_utc", "created_by", "created_at_utc", "updated_at_utc").
		From("sys_task").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		Limit(1).
		ToSql()
	if err := s.db.GetTenant(ctx, &r, q, a...); err != nil {
		return nil, ErrTaskNotFound
	}
	dto := toTaskDTO(r)
	return &dto, nil
}

func (s *Service) CreateTask(ctx context.Context, in CreateTaskInput, actorUserID int64, actorName string, now time.Time) (*TaskDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	mod := strings.ToLower(strings.TrimSpace(in.ModuleKey))
	rec := strings.TrimSpace(in.RecordID)
	title := strings.TrimSpace(in.Title)
	if mod == "" || rec == "" || title == "" {
		return nil, errors.New("moduleKey, recordId, and task title are required")
	}
	seqNo := in.SeqNo
	if seqNo <= 0 {
		var maxSeq int
		qMax, aMax, _ := s.db.Builder().
			Select("COALESCE(MAX(seq_no), 0)").
			From("sys_task").
			Where(sq.Eq{"tenant_id": tc.TenantID, "module_key": mod, "record_id": rec}).
			ToSql()
		_ = s.db.GetTenant(ctx, &maxSeq, qMax, aMax...)
		seqNo = maxSeq + 1
	}
	status := normalizeTaskStatus(in.Status)
	actualDone := strings.TrimSpace(in.ActualCompletedUTC)
	if status == "COMPLETED" && actualDone == "" {
		actualDone = now.UTC().Format(time.RFC3339)
	}
	id := s.db.NextID()
	ts := now.UTC().Truncate(time.Second)
	q, a, _ := s.db.Builder().
		Insert("sys_task").
		Columns("id", "tenant_id", "module_key", "record_id", "record_no", "seq_no", "title", "description", "status", "assignee_user_id", "assignee_name", "planned_start_utc", "planned_end_utc", "actual_completed_utc", "created_by", "created_at_utc", "updated_at_utc").
		Values(id, tc.TenantID, mod, rec, strings.TrimSpace(in.RecordNo), seqNo, title, strings.TrimSpace(in.Description), status, in.AssigneeUserID, strings.TrimSpace(in.AssigneeName), strings.TrimSpace(in.PlannedStartUTC), strings.TrimSpace(in.PlannedEndUTC), actualDone, actorName, ts, ts).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	_ = s.RecordFieldDiffs(ctx, mod, rec, in.RecordNo, actorUserID, actorName, "TASK", []FieldChange{
		{
			FieldKey:   "task_create",
			FieldLabel: fmt.Sprintf("新建任务 #%d", seqNo),
			OldValue:   "",
			NewValue:   fmt.Sprintf("%s（分派：%s · 状态：%s）", title, strings.TrimSpace(in.AssigneeName), status),
		},
	}, now)
	return s.GetTask(ctx, id)
}

func (s *Service) UpdateTask(ctx context.Context, id int64, in UpdateTaskInput, actorUserID int64, actorName string, now time.Time) (*TaskDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	cur, err := s.GetTask(ctx, id)
	if err != nil {
		return nil, err
	}
	seqNo := cur.SeqNo
	title := cur.Title
	desc := cur.Description
	status := cur.Status
	assigneeID := cur.AssigneeUserID
	assigneeName := cur.AssigneeName
	planStart := cur.PlannedStartUTC
	planEnd := cur.PlannedEndUTC
	actualDone := cur.ActualCompletedUTC

	var diffs []FieldChange
	if in.SeqNo != nil && *in.SeqNo >= 1 && *in.SeqNo != cur.SeqNo {
		diffs = append(diffs, FieldChange{FieldKey: "task_seq", FieldLabel: fmt.Sprintf("任务[%s]序号", cur.Title), OldValue: fmt.Sprintf("%d", cur.SeqNo), NewValue: fmt.Sprintf("%d", *in.SeqNo)})
		seqNo = *in.SeqNo
	}
	if in.Title != nil && strings.TrimSpace(*in.Title) != "" && strings.TrimSpace(*in.Title) != cur.Title {
		diffs = append(diffs, FieldChange{FieldKey: "task_title", FieldLabel: fmt.Sprintf("任务 #%d 标题", seqNo), OldValue: cur.Title, NewValue: strings.TrimSpace(*in.Title)})
		title = strings.TrimSpace(*in.Title)
	}
	if in.Description != nil && strings.TrimSpace(*in.Description) != cur.Description {
		diffs = append(diffs, FieldChange{FieldKey: "task_description", FieldLabel: fmt.Sprintf("任务 #%d 描述", seqNo), OldValue: cur.Description, NewValue: strings.TrimSpace(*in.Description)})
		desc = strings.TrimSpace(*in.Description)
	}
	if in.Status != nil {
		nextSt := normalizeTaskStatus(*in.Status)
		if nextSt != cur.Status {
			diffs = append(diffs, FieldChange{FieldKey: "task_status", FieldLabel: fmt.Sprintf("任务 #%d 状态", seqNo), OldValue: cur.Status, NewValue: nextSt})
			status = nextSt
		}
	}
	if in.AssigneeUserID != nil {
		assigneeID = *in.AssigneeUserID
	}
	if in.AssigneeName != nil && strings.TrimSpace(*in.AssigneeName) != cur.AssigneeName {
		diffs = append(diffs, FieldChange{FieldKey: "task_assignee", FieldLabel: fmt.Sprintf("任务 #%d 执行人", seqNo), OldValue: cur.AssigneeName, NewValue: strings.TrimSpace(*in.AssigneeName)})
		assigneeName = strings.TrimSpace(*in.AssigneeName)
	}
	if in.PlannedStartUTC != nil && strings.TrimSpace(*in.PlannedStartUTC) != cur.PlannedStartUTC {
		diffs = append(diffs, FieldChange{FieldKey: "task_planned_start", FieldLabel: fmt.Sprintf("任务 #%d 计划开始时间", seqNo), OldValue: cur.PlannedStartUTC, NewValue: strings.TrimSpace(*in.PlannedStartUTC)})
		planStart = strings.TrimSpace(*in.PlannedStartUTC)
	}
	if in.PlannedEndUTC != nil && strings.TrimSpace(*in.PlannedEndUTC) != cur.PlannedEndUTC {
		diffs = append(diffs, FieldChange{FieldKey: "task_planned_end", FieldLabel: fmt.Sprintf("任务 #%d 计划结束时间", seqNo), OldValue: cur.PlannedEndUTC, NewValue: strings.TrimSpace(*in.PlannedEndUTC)})
		planEnd = strings.TrimSpace(*in.PlannedEndUTC)
	}
	if in.ActualCompletedUTC != nil && strings.TrimSpace(*in.ActualCompletedUTC) != cur.ActualCompletedUTC {
		diffs = append(diffs, FieldChange{FieldKey: "task_actual_completed", FieldLabel: fmt.Sprintf("任务 #%d 实际完成时间", seqNo), OldValue: cur.ActualCompletedUTC, NewValue: strings.TrimSpace(*in.ActualCompletedUTC)})
		actualDone = strings.TrimSpace(*in.ActualCompletedUTC)
	}
	if status == "COMPLETED" && actualDone == "" {
		actualDone = now.UTC().Format(time.RFC3339)
		diffs = append(diffs, FieldChange{FieldKey: "task_actual_completed", FieldLabel: fmt.Sprintf("任务 #%d 实际完成时间", seqNo), OldValue: cur.ActualCompletedUTC, NewValue: actualDone})
	}

	ts := now.UTC().Truncate(time.Second)
	q, a, _ := s.db.Builder().
		Update("sys_task").
		Set("seq_no", seqNo).
		Set("title", title).
		Set("description", desc).
		Set("status", status).
		Set("assignee_user_id", assigneeID).
		Set("assignee_name", assigneeName).
		Set("planned_start_utc", planStart).
		Set("planned_end_utc", planEnd).
		Set("actual_completed_utc", actualDone).
		Set("updated_at_utc", ts).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	if len(diffs) > 0 {
		_ = s.RecordFieldDiffs(ctx, cur.ModuleKey, cur.RecordID, cur.RecordNo, actorUserID, actorName, "UPDATE", diffs, now)
	}
	return s.GetTask(ctx, id)
}

func (s *Service) DeleteTask(ctx context.Context, id int64, actorUserID int64, actorName string, now time.Time) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	cur, err := s.GetTask(ctx, id)
	if err != nil {
		return err
	}
	q, a, _ := s.db.Builder().Delete("sys_task").Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return err
	}
	_ = s.RecordFieldDiffs(ctx, cur.ModuleKey, cur.RecordID, cur.RecordNo, actorUserID, actorName, "DELETE", []FieldChange{
		{FieldKey: "task_delete", FieldLabel: fmt.Sprintf("任务 #%d", cur.SeqNo), OldValue: cur.Title, NewValue: ""},
	}, now)
	return nil
}

// ReorderTasks atomically persists integer sequence numbers after drag-and-drop or manual sequence edits.
func (s *Service) ReorderTasks(ctx context.Context, moduleKey, recordID string, items []TaskOrderItem, actorUserID int64, actorName string, now time.Time) ([]TaskDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	mod := strings.ToLower(strings.TrimSpace(moduleKey))
	rec := strings.TrimSpace(recordID)
	if mod == "" || rec == "" {
		return nil, errors.New("moduleKey and recordId are required")
	}
	ts := now.UTC().Truncate(time.Second)
	for idx, it := range items {
		seq := it.SeqNo
		if seq <= 0 {
			seq = idx + 1
		}
		q, a, _ := s.db.Builder().
			Update("sys_task").
			Set("seq_no", seq).
			Set("updated_at_utc", ts).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": it.ID, "module_key": mod, "record_id": rec}).
			ToSql()
		if err := s.db.ExecTenant(ctx, q, a...); err != nil {
			return nil, err
		}
	}
	if len(items) > 0 {
		_ = s.RecordFieldDiffs(ctx, mod, rec, "", actorUserID, actorName, "TASK", []FieldChange{
			{FieldKey: "task_reorder", FieldLabel: "调整任务执行顺序", OldValue: "", NewValue: fmt.Sprintf("已更新 %d 条任务整数序号", len(items))},
		}, now)
	}
	return s.ListTasks(ctx, mod, rec)
}
