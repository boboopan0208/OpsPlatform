package governance

import (
	"context"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
)

// Service manages reusable cross-module tasks, global field-level audit trails,
// and the auto-extensible module-level RBAC permission matrix.
type Service struct {
	db *dialect.ScopedDB
}

func NewService(db *dialect.ScopedDB) *Service {
	return &Service{db: db}
}

// FieldChange represents a single before->after field diff for global audit logging.
type FieldChange struct {
	FieldKey   string
	FieldLabel string
	OldValue   string
	NewValue   string
}

// AuditLogDTO is returned to the right-side Activity & Audit rail across all modules.
type AuditLogDTO struct {
	ID           string `json:"id"`
	TenantID     int64  `json:"tenantId"`
	ModuleKey    string `json:"moduleKey"`
	RecordID     string `json:"recordId"`
	RecordNo     string `json:"recordNo"`
	ActorUserID  int64  `json:"actorUserId"`
	ActorName    string `json:"actorName"`
	ActionType   string `json:"actionType"` // CREATE | UPDATE | STATE_CHANGE | TASK | LINK | DELETE
	FieldKey     string `json:"fieldKey"`
	FieldLabel   string `json:"fieldLabel"`
	OldValue     string `json:"oldValue"`
	NewValue     string `json:"newValue"`
	Summary      string `json:"summary"`
	CreatedAtUTC string `json:"createdAtUtc"`
}

type dbAuditRow struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	ModuleKey    string    `db:"module_key"`
	RecordID     string    `db:"record_id"`
	RecordNo     string    `db:"record_no"`
	ActorUserID  int64     `db:"actor_user_id"`
	ActorName    string    `db:"actor_name"`
	ActionType   string    `db:"action_type"`
	FieldKey     string    `db:"field_key"`
	FieldLabel   string    `db:"field_label"`
	OldValue     string    `db:"old_value"`
	NewValue     string    `db:"new_value"`
	Summary      string    `db:"summary"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

func normalizeAuditVal(v string) string {
	s := strings.TrimSpace(v)
	if s == "" {
		return "（空）"
	}
	if len(s) > 400 {
		return s[:400] + "..."
	}
	return s
}

// RecordFieldDiffs persists field-level before/after audit entries for any module record.
func (s *Service) RecordFieldDiffs(
	ctx context.Context,
	moduleKey string,
	recordID string,
	recordNo string,
	actorUserID int64,
	actorName string,
	actionType string,
	changes []FieldChange,
	now time.Time,
) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	mod := strings.ToLower(strings.TrimSpace(moduleKey))
	rec := strings.TrimSpace(recordID)
	if mod == "" || rec == "" {
		return nil
	}
	if strings.TrimSpace(actorName) == "" {
		actorName = tc.ActorID
		if actorName == "" {
			actorName = "system"
		}
	}
	act := strings.ToUpper(strings.TrimSpace(actionType))
	if act == "" {
		act = "UPDATE"
	}
	ts := now.UTC().Truncate(time.Second)

	for _, ch := range changes {
		oldNorm := strings.TrimSpace(ch.OldValue)
		newNorm := strings.TrimSpace(ch.NewValue)
		if act == "UPDATE" && oldNorm == newNorm {
			continue
		}
		label := strings.TrimSpace(ch.FieldLabel)
		if label == "" {
			label = ch.FieldKey
		}
		summary := fmt.Sprintf("%s 修改了「%s」：%s → %s", actorName, label, normalizeAuditVal(oldNorm), normalizeAuditVal(newNorm))
		if act == "CREATE" {
			summary = fmt.Sprintf("%s 创建了记录（%s：%s）", actorName, label, normalizeAuditVal(newNorm))
		} else if act == "DELETE" {
			summary = fmt.Sprintf("%s 删除了「%s」（原值：%s）", actorName, label, normalizeAuditVal(oldNorm))
		} else if act == "TASK" {
			summary = fmt.Sprintf("%s %s：%s", actorName, label, normalizeAuditVal(newNorm))
		} else if act == "LINK" {
			summary = fmt.Sprintf("%s %s：%s", actorName, label, normalizeAuditVal(newNorm))
		}
		q, a, _ := s.db.Builder().
			Insert("sys_field_audit_log").
			Columns("id", "tenant_id", "module_key", "record_id", "record_no", "actor_user_id", "actor_name", "action_type", "field_key", "field_label", "old_value", "new_value", "summary", "created_at_utc").
			Values(s.db.NextID(), tc.TenantID, mod, rec, strings.TrimSpace(recordNo), actorUserID, actorName, act, strings.TrimSpace(ch.FieldKey), label, oldNorm, newNorm, summary, ts).
			ToSql()
		if err := s.db.ExecTenant(ctx, q, a...); err != nil {
			return err
		}
	}
	return nil
}

// ListAuditLogs queries field-level audit entries filtered optionally by moduleKey and recordID.
func (s *Service) ListAuditLogs(ctx context.Context, moduleKey, recordID string, limit int) ([]AuditLogDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if limit <= 0 || limit > 200 {
		limit = 80
	}
	qb := s.db.Builder().
		Select("id", "tenant_id", "module_key", "record_id", "record_no", "actor_user_id", "actor_name", "action_type", "field_key", "field_label", "old_value", "new_value", "summary", "created_at_utc").
		From("sys_field_audit_log").
		Where(sq.Eq{"tenant_id": tc.TenantID})
	if m := strings.ToLower(strings.TrimSpace(moduleKey)); m != "" {
		qb = qb.Where(sq.Eq{"module_key": m})
	}
	if r := strings.TrimSpace(recordID); r != "" {
		qb = qb.Where(sq.Eq{"record_id": r})
	}
	q, a, _ := qb.OrderBy("created_at_utc DESC, id DESC").Limit(uint64(limit)).ToSql()

	var rows []dbAuditRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]AuditLogDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, AuditLogDTO{
			ID:           fmt.Sprintf("%d", r.ID),
			TenantID:     r.TenantID,
			ModuleKey:    r.ModuleKey,
			RecordID:     r.RecordID,
			RecordNo:     r.RecordNo,
			ActorUserID:  r.ActorUserID,
			ActorName:    r.ActorName,
			ActionType:   r.ActionType,
			FieldKey:     r.FieldKey,
			FieldLabel:   r.FieldLabel,
			OldValue:     r.OldValue,
			NewValue:     r.NewValue,
			Summary:      r.Summary,
			CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
		})
	}
	return out, nil
}
