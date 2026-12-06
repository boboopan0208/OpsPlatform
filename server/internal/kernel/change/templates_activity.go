package change

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
)

const (
	TemplateScopePersonal = "PERSONAL"
	TemplateScopePublic   = "PUBLIC"
)

// ChangeTemplate mirrors chg_template (supports Personal & Public reusable Change Request templates).
type ChangeTemplate struct {
	ID                  int64   `json:"id,string"`
	TenantID            int64   `json:"tenantId"`
	Name                string  `json:"name"`
	Description         string  `json:"description"`
	Scope               string  `json:"scope"` // PERSONAL | PUBLIC
	OwnerUserID         int64   `json:"ownerUserId"`
	OwnerName           string  `json:"ownerName"`
	Category            string  `json:"category"` // STANDARD | NORMAL | EMERGENCY
	SummaryTemplate     string  `json:"summaryTemplate"`
	DescriptionTemplate string  `json:"descriptionTemplate"`
	Impact              string  `json:"impact"`
	Urgency             string  `json:"urgency"`
	Priority            string  `json:"priority"`
	ChangeReason        string  `json:"changeReason"`
	LocationCompany     string  `json:"locationCompany"`
	LocationSite        string  `json:"locationSite"`
	ServiceName         string  `json:"serviceName"`
	CoordinatorGroup    string  `json:"coordinatorGroup"`
	ImplementationPlan  string  `json:"implementationPlan"`
	RollbackPlan        string  `json:"rollbackPlan"`
	DefaultCIIDs        []int64 `json:"defaultCiIds"`
	CreatedAtUTC        string  `json:"createdAtUtc"`
	UpdatedAtUTC        string  `json:"updatedAtUtc"`
}

// CreateTemplateInput creates a new Personal or Public Change Template.
type CreateTemplateInput struct {
	Name                string  `json:"name"`
	Description         string  `json:"description,omitempty"`
	Scope               string  `json:"scope"` // PERSONAL | PUBLIC
	Category            string  `json:"category"`
	SummaryTemplate     string  `json:"summaryTemplate,omitempty"`
	DescriptionTemplate string  `json:"descriptionTemplate,omitempty"`
	Impact              string  `json:"impact,omitempty"`
	Urgency             string  `json:"urgency,omitempty"`
	Priority            string  `json:"priority,omitempty"`
	ChangeReason        string  `json:"changeReason,omitempty"`
	LocationCompany     string  `json:"locationCompany,omitempty"`
	LocationSite        string  `json:"locationSite,omitempty"`
	ServiceName         string  `json:"serviceName,omitempty"`
	CoordinatorGroup    string  `json:"coordinatorGroup,omitempty"`
	ImplementationPlan  string  `json:"implementationPlan,omitempty"`
	RollbackPlan        string  `json:"rollbackPlan,omitempty"`
	DefaultCIIDs        []int64 `json:"defaultCiIds,omitempty"`
}

// SaveAsTemplateInput saves an existing Change Request as a Personal or Public Template.
type SaveAsTemplateInput struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Scope       string `json:"scope"` // PERSONAL | PUBLIC
}

// ChangeActivity mirrors chg_activity (Change Work Notes & Audit Timeline).
type ChangeActivity struct {
	ID           int64  `json:"id,string"`
	ChangeID     int64  `json:"changeId,string"`
	ActorName    string `json:"actorName"`
	ActivityType string `json:"activityType"` // NOTE | SYSTEM | CI_STAGED | CMDB_COMMITTED | STATE_CHANGE | TEMPLATE
	Visibility   string `json:"visibility"`   // PUBLIC | INTERNAL
	Content      string `json:"content"`
	CreatedAtUTC string `json:"createdAtUtc"`
}

// UpdateChangeInlineInput updates editable BMC Helix fields on an open Change Request.
type UpdateChangeInlineInput struct {
	Title              *string `json:"title,omitempty"`
	Description        *string `json:"description,omitempty"`
	Impact             *string `json:"impact,omitempty"`
	Urgency            *string `json:"urgency,omitempty"`
	Priority           *string `json:"priority,omitempty"`
	ChangeReason       *string `json:"changeReason,omitempty"`
	LocationCompany    *string `json:"locationCompany,omitempty"`
	LocationSite       *string `json:"locationSite,omitempty"`
	CustomerName       *string `json:"customerName,omitempty"`
	ServiceName        *string `json:"serviceName,omitempty"`
	CoordinatorGroup   *string `json:"coordinatorGroup,omitempty"`
	ImplementationPlan *string `json:"implementationPlan,omitempty"`
	RollbackPlan       *string `json:"rollbackPlan,omitempty"`
	PlannedStartUTC    *string `json:"plannedStartUtc,omitempty"`
	PlannedEndUTC      *string `json:"plannedEndUtc,omitempty"`
}

type dbTemplateRow struct {
	ID                  int64     `db:"id"`
	TenantID            int64     `db:"tenant_id"`
	Name                string    `db:"name"`
	Description         string    `db:"description"`
	Scope               string    `db:"scope"`
	OwnerUserID         int64     `db:"owner_user_id"`
	OwnerName           string    `db:"owner_name"`
	Category            string    `db:"category"`
	SummaryTemplate     string    `db:"summary_template"`
	DescriptionTemplate string    `db:"description_template"`
	Impact              string    `db:"impact"`
	Urgency             string    `db:"urgency"`
	Priority            string    `db:"priority"`
	ChangeReason        string    `db:"change_reason"`
	LocationCompany     string    `db:"location_company"`
	LocationSite        string    `db:"location_site"`
	ServiceName         string    `db:"service_name"`
	CoordinatorGroup    string    `db:"coordinator_group"`
	ImplementationPlan  string    `db:"implementation_plan"`
	RollbackPlan        string    `db:"rollback_plan"`
	DefaultCIIDsJSON    string    `db:"default_ci_ids_json"`
	CreatedAtUTC        time.Time `db:"created_at_utc"`
	UpdatedAtUTC        time.Time `db:"updated_at_utc"`
}

type dbChangeActivityRow struct {
	ID           int64     `db:"id"`
	ChangeID     int64     `db:"change_id"`
	ActorName    string    `db:"actor_name"`
	ActivityType string    `db:"activity_type"`
	Visibility   string    `db:"visibility"`
	Content      string    `db:"content"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

func normalizeTemplateScope(s string) string {
	if strings.EqualFold(strings.TrimSpace(s), TemplateScopePersonal) {
		return TemplateScopePersonal
	}
	return TemplateScopePublic
}

func hydrateTemplate(r dbTemplateRow) ChangeTemplate {
	ciIDs := make([]int64, 0)
	_ = json.Unmarshal([]byte(r.DefaultCIIDsJSON), &ciIDs)
	if ciIDs == nil {
		ciIDs = make([]int64, 0)
	}
	return ChangeTemplate{
		ID: r.ID, TenantID: r.TenantID, Name: r.Name, Description: r.Description,
		Scope: r.Scope, OwnerUserID: r.OwnerUserID, OwnerName: r.OwnerName,
		Category: r.Category, SummaryTemplate: r.SummaryTemplate, DescriptionTemplate: r.DescriptionTemplate,
		Impact: r.Impact, Urgency: r.Urgency, Priority: r.Priority, ChangeReason: r.ChangeReason,
		LocationCompany: r.LocationCompany, LocationSite: r.LocationSite,
		ServiceName: r.ServiceName, CoordinatorGroup: r.CoordinatorGroup,
		ImplementationPlan: r.ImplementationPlan, RollbackPlan: r.RollbackPlan,
		DefaultCIIDs: ciIDs,
		CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
		UpdatedAtUTC: r.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}
}

// ListTemplates returns all PUBLIC templates plus the caller's own PERSONAL templates.
func (s *Service) ListTemplates(ctx context.Context, callerUserID int64, scopeFilter string) ([]ChangeTemplate, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	qb := s.db.Builder().
		Select(
			"id", "tenant_id", "name", "description", "scope", "owner_user_id", "owner_name",
			"category", "summary_template", "description_template", "impact", "urgency", "priority",
			"change_reason", "location_company", "location_site", "service_name", "coordinator_group",
			"implementation_plan", "rollback_plan", "default_ci_ids_json", "created_at_utc", "updated_at_utc",
		).
		From("chg_template").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("scope ASC", "updated_at_utc DESC", "id DESC")

	sf := strings.ToUpper(strings.TrimSpace(scopeFilter))
	switch sf {
	case TemplateScopePersonal:
		qb = qb.Where(sq.Eq{"scope": TemplateScopePersonal, "owner_user_id": callerUserID})
	case TemplateScopePublic:
		qb = qb.Where(sq.Eq{"scope": TemplateScopePublic})
	default:
		qb = qb.Where(sq.Or{
			sq.Eq{"scope": TemplateScopePublic},
			sq.Eq{"scope": TemplateScopePersonal, "owner_user_id": callerUserID},
		})
	}
	q, a, _ := qb.ToSql()
	var rows []dbTemplateRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]ChangeTemplate, 0, len(rows))
	for _, r := range rows {
		out = append(out, hydrateTemplate(r))
	}
	return out, nil
}

// CreateTemplate creates a new reusable Personal or Public Change Template.
func (s *Service) CreateTemplate(ctx context.Context, in CreateTemplateInput, ownerUserID int64, ownerName string, nowUTC time.Time) (*ChangeTemplate, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.Name) == "" {
		return nil, errors.New("template name is required")
	}
	cat, err := normalizeCategory(in.Category)
	if err != nil {
		cat = CategoryNormal
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	scope := normalizeTemplateScope(in.Scope)
	ciIDs := in.DefaultCIIDs
	if ciIDs == nil {
		ciIDs = make([]int64, 0)
	}
	ciB, _ := json.Marshal(ciIDs)
	impact := defaultIfEmpty(in.Impact, "3-Moderate")
	urgency := defaultIfEmpty(in.Urgency, "3-Medium")
	prio := defaultIfEmpty(in.Priority, "P3")
	company := defaultIfEmpty(in.LocationCompany, "Apex Global")
	site := defaultIfEmpty(in.LocationSite, "CN-East / Shanghai")
	coord := defaultIfEmpty(in.CoordinatorGroup, "IT Change Advisory Board")
	if strings.TrimSpace(ownerName) == "" {
		ownerName = "admin"
	}

	id := s.db.NextID()
	q, a, _ := s.db.Builder().
		Insert("chg_template").
		Columns(
			"id", "tenant_id", "name", "description", "scope", "owner_user_id", "owner_name",
			"category", "summary_template", "description_template", "impact", "urgency", "priority",
			"change_reason", "location_company", "location_site", "service_name", "coordinator_group",
			"implementation_plan", "rollback_plan", "default_ci_ids_json", "created_at_utc", "updated_at_utc",
		).
		Values(
			id, tc.TenantID, strings.TrimSpace(in.Name), strings.TrimSpace(in.Description), scope,
			ownerUserID, ownerName, cat, strings.TrimSpace(in.SummaryTemplate), strings.TrimSpace(in.DescriptionTemplate),
			impact, urgency, prio, strings.TrimSpace(in.ChangeReason), company, site,
			strings.TrimSpace(in.ServiceName), coord, strings.TrimSpace(in.ImplementationPlan),
			strings.TrimSpace(in.RollbackPlan), string(ciB), nowUTC, nowUTC,
		).ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	tpl := hydrateTemplate(dbTemplateRow{
		ID: id, TenantID: tc.TenantID, Name: strings.TrimSpace(in.Name), Description: strings.TrimSpace(in.Description),
		Scope: scope, OwnerUserID: ownerUserID, OwnerName: ownerName, Category: cat,
		SummaryTemplate: strings.TrimSpace(in.SummaryTemplate), DescriptionTemplate: strings.TrimSpace(in.DescriptionTemplate),
		Impact: impact, Urgency: urgency, Priority: prio, ChangeReason: strings.TrimSpace(in.ChangeReason),
		LocationCompany: company, LocationSite: site, ServiceName: strings.TrimSpace(in.ServiceName),
		CoordinatorGroup: coord, ImplementationPlan: strings.TrimSpace(in.ImplementationPlan),
		RollbackPlan: strings.TrimSpace(in.RollbackPlan), DefaultCIIDsJSON: string(ciB),
		CreatedAtUTC: nowUTC, UpdatedAtUTC: nowUTC,
	})
	return &tpl, nil
}

// SaveChangeAsTemplate snapshots an existing Change Request (including all its associated CI IDs)
// into a Personal or Public Change Template.
func (s *Service) SaveChangeAsTemplate(ctx context.Context, changeID int64, in SaveAsTemplateInput, ownerUserID int64, ownerName string, nowUTC time.Time) (*ChangeTemplate, error) {
	det, err := s.GetChangeDetail(ctx, changeID)
	if err != nil {
		return nil, err
	}
	ciIDs := make([]int64, 0, len(det.StagedCIs))
	for _, st := range det.StagedCIs {
		ciIDs = append(ciIDs, st.CIID)
	}
	tplName := strings.TrimSpace(in.Name)
	if tplName == "" {
		tplName = det.Change.Title + " (模板)"
	}
	tpl, err := s.CreateTemplate(ctx, CreateTemplateInput{
		Name:                tplName,
		Description:         defaultIfEmpty(in.Description, fmt.Sprintf("由变更单 %s 一键保存生成", det.Change.ChangeNo)),
		Scope:               in.Scope,
		Category:            det.Change.Category,
		SummaryTemplate:     det.Change.Title,
		DescriptionTemplate: det.Change.Description,
		Impact:              det.Change.Impact,
		Urgency:             det.Change.Urgency,
		Priority:            det.Change.Priority,
		ChangeReason:        det.Change.ChangeReason,
		LocationCompany:     det.Change.LocationCompany,
		LocationSite:        det.Change.LocationSite,
		ServiceName:         det.Change.ServiceName,
		CoordinatorGroup:    det.Change.CoordinatorGroup,
		ImplementationPlan:  det.Change.ImplementationPlan,
		RollbackPlan:        det.Change.RollbackPlan,
		DefaultCIIDs:        ciIDs,
	}, ownerUserID, ownerName, nowUTC)
	if err != nil {
		return nil, err
	}
	_, _ = s.AddActivity(ctx, changeID, ownerName, "TEMPLATE", "INTERNAL",
		fmt.Sprintf("已将当前变更单保存为%s「%s」（含 %d 条关联 CI）。", map[bool]string{true: "公共模板", false: "个人模板"}[tpl.Scope == TemplateScopePublic], tpl.Name, len(ciIDs)),
		nowUTC)
	return tpl, nil
}

// DeleteTemplate deletes a template if owned by caller or if caller is an admin.
func (s *Service) DeleteTemplate(ctx context.Context, templateID, callerUserID int64, isAdmin bool) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	qb := s.db.Builder().Delete("chg_template").Where(sq.Eq{"tenant_id": tc.TenantID, "id": templateID})
	if !isAdmin {
		qb = qb.Where(sq.Eq{"owner_user_id": callerUserID})
	}
	q, a, _ := qb.ToSql()
	return s.db.ExecTenant(ctx, q, a...)
}

// BatchStageCIs associates multiple CIs with a Change Request at once into chg_ci_attr_staging
// without touching production cmdb_ci_instance.
func (s *Service) BatchStageCIs(ctx context.Context, changeID int64, ciIDs []int64, actor string, nowUTC time.Time) (*ChangeDetail, error) {
	if len(ciIDs) == 0 {
		return nil, errors.New("at least one ciId is required")
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	addedCodes := make([]string, 0, len(ciIDs))
	for _, ciID := range ciIDs {
		if ciID <= 0 {
			continue
		}
		st, err := s.StageCIAttributes(ctx, changeID, StageCIAttributesInput{CIID: ciID}, actor, nowUTC)
		if err != nil {
			return nil, err
		}
		addedCodes = append(addedCodes, st.CICode)
	}
	if len(addedCodes) > 0 {
		_, _ = s.AddActivity(ctx, changeID, actor, "CI_STAGED", "PUBLIC",
			fmt.Sprintf("已批量关联 %d 条配置项至变更暂存表（不直接修改生产 CMDB）：%s", len(addedCodes), strings.Join(addedCodes, ", ")),
			nowUTC)
	}
	return s.GetChangeDetail(ctx, changeID)
}

// UpdateChangeInline updates editable BMC fields on an open Change Request.
func (s *Service) UpdateChangeInline(ctx context.Context, changeID int64, in UpdateChangeInlineInput, actor string, nowUTC time.Time) (*ChangeDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	chg, err := s.getChangeRow(ctx, changeID)
	if err != nil {
		return nil, err
	}
	if chg.State == StateClosed || chg.State == StateCancelled || chg.State == StateRolledBack {
		return nil, ErrChangeLocked
	}
	ub := s.db.Builder().Update("chg_request").Set("updated_at_utc", nowUTC).Where(sq.Eq{"tenant_id": tc.TenantID, "id": changeID})
	if in.Title != nil && strings.TrimSpace(*in.Title) != "" {
		ub = ub.Set("title", strings.TrimSpace(*in.Title))
	}
	if in.Description != nil {
		ub = ub.Set("description", strings.TrimSpace(*in.Description))
	}
	if in.Impact != nil {
		ub = ub.Set("impact", strings.TrimSpace(*in.Impact))
	}
	if in.Urgency != nil {
		ub = ub.Set("urgency", strings.TrimSpace(*in.Urgency))
	}
	if in.Priority != nil {
		ub = ub.Set("priority", strings.TrimSpace(*in.Priority))
	}
	if in.ChangeReason != nil {
		ub = ub.Set("change_reason", strings.TrimSpace(*in.ChangeReason))
	}
	if in.LocationCompany != nil {
		ub = ub.Set("location_company", strings.TrimSpace(*in.LocationCompany))
	}
	if in.LocationSite != nil {
		ub = ub.Set("location_site", strings.TrimSpace(*in.LocationSite))
	}
	if in.CustomerName != nil {
		ub = ub.Set("customer_name", strings.TrimSpace(*in.CustomerName))
	}
	if in.ServiceName != nil {
		ub = ub.Set("service_name", strings.TrimSpace(*in.ServiceName))
	}
	if in.CoordinatorGroup != nil {
		ub = ub.Set("coordinator_group", strings.TrimSpace(*in.CoordinatorGroup))
	}
	if in.ImplementationPlan != nil {
		ub = ub.Set("implementation_plan", strings.TrimSpace(*in.ImplementationPlan))
	}
	if in.RollbackPlan != nil {
		ub = ub.Set("rollback_plan", strings.TrimSpace(*in.RollbackPlan))
	}
	if in.PlannedStartUTC != nil {
		ub = ub.Set("planned_start_utc", parseWindowTime(*in.PlannedStartUTC, chg.PlannedStartUTC))
	}
	if in.PlannedEndUTC != nil {
		ub = ub.Set("planned_end_utc", parseWindowTime(*in.PlannedEndUTC, chg.PlannedEndUTC))
	}
	q, a, _ := ub.ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	_, _ = s.AddActivity(ctx, changeID, actor, "SYSTEM", "INTERNAL", "更新了变更单属性信息。", nowUTC)
	return s.GetChangeDetail(ctx, changeID)
}

// AddActivity appends a work note or system audit entry to chg_activity.
func (s *Service) AddActivity(ctx context.Context, changeID int64, actorName, actType, visibility, content string, nowUTC time.Time) (*ChangeActivity, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	msg := strings.TrimSpace(content)
	if msg == "" {
		return nil, errors.New("activity content is required")
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	if strings.TrimSpace(actorName) == "" {
		actorName = "system"
	}
	if strings.TrimSpace(actType) == "" {
		actType = "NOTE"
	}
	vis := "PUBLIC"
	if strings.EqualFold(strings.TrimSpace(visibility), "INTERNAL") {
		vis = "INTERNAL"
	}
	id := s.db.NextID()
	q, a, _ := s.db.Builder().
		Insert("chg_activity").
		Columns("id", "tenant_id", "change_id", "actor_name", "activity_type", "visibility", "content", "created_at_utc").
		Values(id, tc.TenantID, changeID, actorName, actType, vis, msg, nowUTC).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	return &ChangeActivity{
		ID: id, ChangeID: changeID, ActorName: actorName, ActivityType: actType,
		Visibility: vis, Content: msg, CreatedAtUTC: nowUTC.Format(time.RFC3339),
	}, nil
}

// ListActivities lists chronological work notes & audit events for a Change Request.
func (s *Service) ListActivities(ctx context.Context, changeID int64) ([]ChangeActivity, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, a, _ := s.db.Builder().
		Select("id", "change_id", "actor_name", "activity_type", "visibility", "content", "created_at_utc").
		From("chg_activity").
		Where(sq.Eq{"tenant_id": tc.TenantID, "change_id": changeID}).
		OrderBy("created_at_utc DESC", "id DESC").
		ToSql()
	var rows []dbChangeActivityRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]ChangeActivity, 0, len(rows))
	for _, r := range rows {
		out = append(out, ChangeActivity{
			ID: r.ID, ChangeID: r.ChangeID, ActorName: r.ActorName,
			ActivityType: r.ActivityType, Visibility: r.Visibility,
			Content: r.Content, CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
		})
	}
	return out, nil
}

func defaultIfEmpty(val, fallback string) string {
	if strings.TrimSpace(val) == "" {
		return fallback
	}
	return strings.TrimSpace(val)
}
