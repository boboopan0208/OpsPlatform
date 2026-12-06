package workflow

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
)

var (
	ErrDefinitionNotFound = errors.New("workflow definition not found")
	ErrDefinitionInUse    = errors.New("workflow definition has active running instances and cannot be deleted")
)

// ModuleWorkflowBinding binds any business module/sub-type (incident, change, service_request)
// to a specific published workflow definition key so execution follows the chosen workflow.
type ModuleWorkflowBinding struct {
	ID           int64  `json:"id"`
	TenantID     int64  `json:"tenantId"`
	ModuleKey    string `json:"moduleKey"` // incident | change | service_request
	SubKey       string `json:"subKey"`    // e.g. P1, P2, DEFAULT, STANDARD, NORMAL, EMERGENCY
	WorkflowKey  string `json:"workflowKey"`
	AutoLaunch   bool   `json:"autoLaunch"`
	UpdatedBy    string `json:"updatedBy"`
	UpdatedAtUTC string `json:"updatedAtUtc"`
}

type dbModuleBindingRow struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	ModuleKey    string    `db:"module_key"`
	SubKey       string    `db:"sub_key"`
	WorkflowKey  string    `db:"workflow_key"`
	AutoLaunch   int       `db:"auto_launch"`
	UpdatedBy    string    `db:"updated_by"`
	UpdatedAtUTC time.Time `db:"updated_at_utc"`
}

// DeleteDefinition removes a workflow definition version after ensuring no active RUNNING/WAITING_CALLBACK instances reference it.
func (e *Engine) DeleteDefinition(ctx context.Context, defID int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	var exists int
	qChk, aChk, _ := e.db.Builder().
		Select("COUNT(1)").
		From("wf_definition").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": defID}).
		ToSql()
	if err := e.db.GetTenant(ctx, &exists, qChk, aChk...); err != nil {
		return err
	}
	if exists == 0 {
		return ErrDefinitionNotFound
	}

	var activeCnt int
	qAct, aAct, _ := e.db.Builder().
		Select("COUNT(1)").
		From("wf_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID, "definition_id": defID, "state": []string{"RUNNING", "WAITING_CALLBACK"}}).
		ToSql()
	if err := e.db.GetTenant(ctx, &activeCnt, qAct, aAct...); err != nil {
		return err
	}
	if activeCnt > 0 {
		return ErrDefinitionInUse
	}

	qDel, aDel, _ := e.db.Builder().
		Delete("wf_definition").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": defID}).
		ToSql()
	return e.db.ExecTenant(ctx, qDel, aDel...)
}

// ListModuleBindings returns all module-to-workflow bindings for the current tenant.
func (e *Engine) ListModuleBindings(ctx context.Context, moduleKey string) ([]ModuleWorkflowBinding, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	b := e.db.Builder().
		Select("id", "tenant_id", "module_key", "sub_key", "workflow_key", "auto_launch", "updated_by", "updated_at_utc").
		From("core_module_workflow_binding").
		Where(sq.Eq{"tenant_id": tc.TenantID})
	if mk := strings.ToLower(strings.TrimSpace(moduleKey)); mk != "" {
		b = b.Where(sq.Eq{"module_key": mk})
	}
	q, args, _ := b.OrderBy("module_key ASC, sub_key ASC").ToSql()
	var rows []dbModuleBindingRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]ModuleWorkflowBinding, 0, len(rows))
	for _, r := range rows {
		out = append(out, ModuleWorkflowBinding{
			ID:           r.ID,
			TenantID:     r.TenantID,
			ModuleKey:    r.ModuleKey,
			SubKey:       r.SubKey,
			WorkflowKey:  r.WorkflowKey,
			AutoLaunch:   r.AutoLaunch == 1,
			UpdatedBy:    r.UpdatedBy,
			UpdatedAtUTC: r.UpdatedAtUTC.UTC().Format(time.RFC3339),
		})
	}
	return out, nil
}

// UpsertModuleBinding creates or updates a workflow binding for a module and sub-key (e.g. incident/P1).
func (e *Engine) UpsertModuleBinding(ctx context.Context, moduleKey, subKey, workflowKey string, autoLaunch bool, actor string) (*ModuleWorkflowBinding, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	mk := strings.ToLower(strings.TrimSpace(moduleKey))
	switch mk {
	case "incident", "change", "service_request":
	default:
		return nil, fmt.Errorf("invalid moduleKey %q", moduleKey)
	}
	sk := strings.ToUpper(strings.TrimSpace(subKey))
	if sk == "" {
		sk = "DEFAULT"
	}
	wk := strings.TrimSpace(workflowKey)
	if wk == "" {
		return nil, errors.New("workflowKey is required")
	}
	if strings.TrimSpace(actor) == "" {
		actor = "admin"
	}
	autoInt := 0
	if autoLaunch {
		autoInt = 1
	}
	now := time.Now().UTC().Truncate(time.Second)

	var existingID int64
	qChk, aChk, _ := e.db.Builder().
		Select("id").
		From("core_module_workflow_binding").
		Where(sq.Eq{"tenant_id": tc.TenantID, "module_key": mk, "sub_key": sk}).
		Limit(1).
		ToSql()
	if err := e.db.GetTenant(ctx, &existingID, qChk, aChk...); err == nil && existingID > 0 {
		qUpd, aUpd, _ := e.db.Builder().
			Update("core_module_workflow_binding").
			Set("workflow_key", wk).
			Set("auto_launch", autoInt).
			Set("updated_by", actor).
			Set("updated_at_utc", now).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": existingID}).
			ToSql()
		if err := e.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
			return nil, err
		}
		return &ModuleWorkflowBinding{
			ID: existingID, TenantID: tc.TenantID, ModuleKey: mk, SubKey: sk,
			WorkflowKey: wk, AutoLaunch: autoLaunch, UpdatedBy: actor, UpdatedAtUTC: now.Format(time.RFC3339),
		}, nil
	}

	newID := e.db.NextID()
	qIns, aIns, _ := e.db.Builder().
		Insert("core_module_workflow_binding").
		Columns("id", "tenant_id", "module_key", "sub_key", "workflow_key", "auto_launch", "updated_by", "updated_at_utc").
		Values(newID, tc.TenantID, mk, sk, wk, autoInt, actor, now).
		ToSql()
	if err := e.db.ExecTenant(ctx, qIns, aIns...); err != nil {
		return nil, err
	}
	return &ModuleWorkflowBinding{
		ID: newID, TenantID: tc.TenantID, ModuleKey: mk, SubKey: sk,
		WorkflowKey: wk, AutoLaunch: autoLaunch, UpdatedBy: actor, UpdatedAtUTC: now.Format(time.RFC3339),
	}, nil
}
