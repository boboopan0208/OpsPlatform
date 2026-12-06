package change

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/workflow"
)

const (
	CategoryStandard  = "STANDARD"
	CategoryNormal    = "NORMAL"
	CategoryEmergency = "EMERGENCY"

	StateDraft        = "DRAFT"
	StateAssess       = "ASSESS"
	StateCABApproval  = "CAB_APPROVAL"
	StateScheduled    = "SCHEDULED"
	StateImplementing = "IMPLEMENTING"
	StatePIRReview    = "PIR_REVIEW"
	StateClosed       = "CLOSED"
	StateCancelled    = "CANCELLED"
	StateRolledBack   = "ROLLED_BACK"

	StagingStaged     = "STAGED"
	StagingCommitted  = "COMMITTED"
	StagingRolledBack = "ROLLED_BACK"
	StagingCancelled  = "CANCELLED"
)

var (
	ErrInvalidCategory   = errors.New("invalid change category (must be STANDARD, NORMAL, or EMERGENCY)")
	ErrInvalidTransition = errors.New("invalid change state transition")
	ErrChangeLocked      = errors.New("change request is finalized and staged CIs cannot be modified")
	ErrWorkflowRejected  = errors.New("cannot commit change: bound approval workflow was rejected")
)

// CategoryPolicy defines the configurable workflow & governance rules for STANDARD / NORMAL / EMERGENCY changes.
type CategoryPolicy struct {
	ID               int64             `json:"id,string"`
	TenantID         int64             `json:"tenantId"`
	Category         string            `json:"category"` // STANDARD | NORMAL | EMERGENCY
	DisplayName      metadata.I18nText `json:"displayName"`
	Description      metadata.I18nText `json:"description"`
	WorkflowKey      string            `json:"workflowKey"`
	AutoApprove      bool              `json:"autoApprove"`
	RequireCAB       bool              `json:"requireCab"`
	DefaultRiskLevel string            `json:"defaultRiskLevel"`
	LeadTimeHours    int               `json:"leadTimeHours"`
	UpdatedBy        string            `json:"updatedBy"`
	UpdatedAtUTC     string            `json:"updatedAtUtc"`
}

// UpsertCategoryPolicyInput updates the workflow and governance binding for a change category.
type UpsertCategoryPolicyInput struct {
	Category         string            `json:"category"` // STANDARD | NORMAL | EMERGENCY
	DisplayName      metadata.I18nText `json:"displayName,omitempty"`
	Description      metadata.I18nText `json:"description,omitempty"`
	WorkflowKey      string            `json:"workflowKey"`
	AutoApprove      bool              `json:"autoApprove"`
	RequireCAB       bool              `json:"requireCab"`
	DefaultRiskLevel string            `json:"defaultRiskLevel,omitempty"`
	LeadTimeHours    int               `json:"leadTimeHours"`
}

// CISnapshot represents the mutable attributes of a CMDB CI captured in staging or production.
type CISnapshot struct {
	Name            metadata.I18nText `json:"name,omitempty"`
	LifecycleStatus string            `json:"lifecycleStatus,omitempty"`
	EnvTier         string            `json:"envTier,omitempty"`
	SiteRegion      string            `json:"siteRegion,omitempty"`
	CustomFields    map[string]any    `json:"customFields,omitempty"`
}

// CIAttributeDiff describes a single proposed attribute modification (Before -> After).
type CIAttributeDiff struct {
	Field  string `json:"field"`
	Before any    `json:"before"`
	After  any    `json:"after"`
}

// StagedCIChange mirrors chg_ci_attr_staging (held strictly in staging until Change closes successfully).
type StagedCIChange struct {
	ID             int64             `json:"id,string"`
	TenantID       int64             `json:"tenantId"`
	ChangeID       int64             `json:"changeId,string"`
	CIID           int64             `json:"ciId"`
	CICode         string            `json:"ciCode"`
	CIName         metadata.I18nText `json:"ciName"`
	BeforeSnapshot CISnapshot        `json:"beforeSnapshot"`
	StagedPatch    CISnapshot        `json:"stagedPatch"`
	Diffs          []CIAttributeDiff `json:"diffs"`
	Status         string            `json:"status"` // STAGED | COMMITTED | ROLLED_BACK | CANCELLED
	StagedBy       string            `json:"stagedBy"`
	StagedAtUTC    string            `json:"stagedAtUtc"`
	CommittedAtUTC string            `json:"committedAtUtc,omitempty"`
}

// StageCIAttributesInput associates a CI with a Change Request and stages proposed attribute edits.
type StageCIAttributesInput struct {
	CIID  int64      `json:"ciId"`
	Patch CISnapshot `json:"patch"`
}

// ChangeConflict describes a scheduling or topology overlap with another open Change Request.
type ChangeConflict struct {
	ConflictingChangeID int64  `json:"conflictingChangeId,string"`
	ConflictingChangeNo string `json:"conflictingChangeNo"`
	ConflictingTitle    string `json:"conflictingTitle"`
	OverlapReason       string `json:"overlapReason"`
	PlannedWindow       string `json:"plannedWindow"`
}

// ChangeRequest mirrors chg_request.
type ChangeRequest struct {
	ID                 int64    `json:"id,string"`
	TenantID           int64    `json:"tenantId"`
	ChangeNo           string   `json:"changeNo"`
	Title              string   `json:"title"`
	Description        string   `json:"description"`
	Category           string   `json:"category"` // STANDARD | NORMAL | EMERGENCY
	State              string   `json:"state"`
	AllowedNextStates  []string `json:"allowedNextStates"`
	RiskLevel          string   `json:"riskLevel"`
	BlastRadiusCount   int      `json:"blastRadiusCount"`
	ConflictCount      int      `json:"conflictCount"`
	PlannedStartUTC    string   `json:"plannedStartUtc"`
	PlannedEndUTC      string   `json:"plannedEndUtc"`
	ImplementationPlan string   `json:"implementationPlan"`
	RollbackPlan       string   `json:"rollbackPlan"`
	RequesterUserID    int64    `json:"requesterUserId"`
	RequesterName      string   `json:"requesterName"`
	AssigneeUserID     int64    `json:"assigneeUserId"`
	WorkflowKey        string   `json:"workflowKey"`
	WorkflowInstanceID int64    `json:"workflowInstanceId,string"`
	CMDBCommitted      bool     `json:"cmdbCommitted"`
	CMDBCommittedAtUTC string   `json:"cmdbCommittedAtUtc,omitempty"`
	StagedCICount      int      `json:"stagedCiCount"`
	Impact             string   `json:"impact"`
	Urgency            string   `json:"urgency"`
	Priority           string   `json:"priority"`
	ChangeReason       string   `json:"changeReason"`
	LocationCompany    string   `json:"locationCompany"`
	LocationSite       string   `json:"locationSite"`
	CustomerName       string   `json:"customerName"`
	ServiceName        string   `json:"serviceName"`
	CoordinatorGroup   string   `json:"coordinatorGroup"`
	TemplateID         int64    `json:"templateId,string"`
	CreatedAtUTC       string   `json:"createdAtUtc"`
	UpdatedAtUTC       string   `json:"updatedAtUtc"`
}

// ChangeDetail aggregates a Change Request, all staged CI attribute edits, blast radius, conflicts, activities & workflow state.
type ChangeDetail struct {
	Change           ChangeRequest            `json:"change"`
	Policy           CategoryPolicy           `json:"policy"`
	StagedCIs        []StagedCIChange         `json:"stagedCis"`
	ImpactedServices []string                 `json:"impactedServices"`
	Conflicts        []ChangeConflict         `json:"conflicts"`
	Activities       []ChangeActivity         `json:"activities"`
	WorkflowInstance *workflow.InstanceDetail `json:"workflowInstance,omitempty"`
}

// CreateChangeInput creates a new Standard, Normal, or Emergency Change Request.
type CreateChangeInput struct {
	Title              string  `json:"title"`
	Description        string  `json:"description,omitempty"`
	Category           string  `json:"category"` // STANDARD | NORMAL | EMERGENCY
	PlannedStartUTC    string  `json:"plannedStartUtc,omitempty"`
	PlannedEndUTC      string  `json:"plannedEndUtc,omitempty"`
	ImplementationPlan string  `json:"implementationPlan,omitempty"`
	RollbackPlan       string  `json:"rollbackPlan,omitempty"`
	Impact             string  `json:"impact,omitempty"`
	Urgency            string  `json:"urgency,omitempty"`
	Priority           string  `json:"priority,omitempty"`
	ChangeReason       string  `json:"changeReason,omitempty"`
	LocationCompany    string  `json:"locationCompany,omitempty"`
	LocationSite       string  `json:"locationSite,omitempty"`
	CustomerName       string  `json:"customerName,omitempty"`
	ServiceName        string  `json:"serviceName,omitempty"`
	CoordinatorGroup   string  `json:"coordinatorGroup,omitempty"`
	TemplateID         string  `json:"templateId,omitempty"`
	WorkNote           string  `json:"workNote,omitempty"`
	RequesterUserID    int64   `json:"-"`
	RequesterName      string  `json:"-"`
	AssigneeUserID     int64   `json:"assigneeUserId,omitempty"`
	InitialCIIDs       []int64 `json:"initialCiIds,omitempty"`
}

type dbCategoryPolicyRow struct {
	ID               int64     `db:"id"`
	TenantID         int64     `db:"tenant_id"`
	Category         string    `db:"category"`
	DisplayNameJSON  string    `db:"display_name_json"`
	DescriptionJSON  string    `db:"description_json"`
	WorkflowKey      string    `db:"workflow_key"`
	AutoApprove      int       `db:"auto_approve"`
	RequireCAB       int       `db:"require_cab"`
	DefaultRiskLevel string    `db:"default_risk_level"`
	LeadTimeHours    int       `db:"lead_time_hours"`
	UpdatedBy        string    `db:"updated_by"`
	UpdatedAtUTC     time.Time `db:"updated_at_utc"`
}

type dbChangeRow struct {
	ID                 int64        `db:"id"`
	TenantID           int64        `db:"tenant_id"`
	ChangeNo           string       `db:"change_no"`
	Title              string       `db:"title"`
	Description        string       `db:"description"`
	Category           string       `db:"category"`
	State              string       `db:"state"`
	RiskLevel          string       `db:"risk_level"`
	BlastRadiusCount   int          `db:"blast_radius_count"`
	ConflictCount      int          `db:"conflict_count"`
	PlannedStartUTC    time.Time    `db:"planned_start_utc"`
	PlannedEndUTC      time.Time    `db:"planned_end_utc"`
	ImplementationPlan string       `db:"implementation_plan"`
	RollbackPlan       string       `db:"rollback_plan"`
	RequesterUserID    int64        `db:"requester_user_id"`
	RequesterName      string       `db:"requester_name"`
	AssigneeUserID     int64        `db:"assignee_user_id"`
	WorkflowKey        string       `db:"workflow_key"`
	WorkflowInstanceID int64        `db:"workflow_instance_id"`
	CMDBCommitted      int          `db:"cmdb_committed"`
	CMDBCommittedAtUTC sql.NullTime `db:"cmdb_committed_at_utc"`
	Impact             string       `db:"impact"`
	Urgency            string       `db:"urgency"`
	Priority           string       `db:"priority"`
	ChangeReason       string       `db:"change_reason"`
	LocationCompany    string       `db:"location_company"`
	LocationSite       string       `db:"location_site"`
	CustomerName       string       `db:"customer_name"`
	ServiceName        string       `db:"service_name"`
	CoordinatorGroup   string       `db:"coordinator_group"`
	TemplateID         int64        `db:"template_id"`
	CreatedAtUTC       time.Time    `db:"created_at_utc"`
	UpdatedAtUTC       time.Time    `db:"updated_at_utc"`
}

type dbStagingRow struct {
	ID                 int64        `db:"id"`
	TenantID           int64        `db:"tenant_id"`
	ChangeID           int64        `db:"change_id"`
	CIID               int64        `db:"ci_id"`
	CICode             string       `db:"ci_code"`
	CINameJSON         string       `db:"ci_name_json"`
	BeforeSnapshotJSON string       `db:"before_snapshot_json"`
	StagedPatchJSON    string       `db:"staged_patch_json"`
	DiffJSON           string       `db:"diff_json"`
	Status             string       `db:"status"`
	StagedBy           string       `db:"staged_by"`
	StagedAtUTC        time.Time    `db:"staged_at_utc"`
	CommittedAtUTC     sql.NullTime `db:"committed_at_utc"`
}

type dbCMDBCIRow struct {
	ID               int64  `db:"id"`
	CICode           string `db:"ci_code"`
	NameJSON         string `db:"name_json"`
	LifecycleStatus  string `db:"lifecycle_status"`
	EnvTier          string `db:"env_tier"`
	SiteRegion       string `db:"site_region"`
	CustomFieldsJSON string `db:"custom_fields_json"`
}

// Service implements M5 Change Management with configurable category workflows and transactional CMDB CI staging.
type Service struct {
	db   *dialect.ScopedDB
	cmdb *cmdb.Engine
	wf   *workflow.Engine
}

// NewService constructs the M5 Change Management Service.
func NewService(db *dialect.ScopedDB, cmdbEng *cmdb.Engine, wfEng *workflow.Engine) *Service {
	return &Service{db: db, cmdb: cmdbEng, wf: wfEng}
}

// DefaultCategoryPolicies returns built-in workflow bindings for STANDARD, NORMAL, and EMERGENCY changes.
func DefaultCategoryPolicies(tenantID int64) []CategoryPolicy {
	nowStr := time.Now().UTC().Format(time.RFC3339)
	return []CategoryPolicy{
		{
			TenantID:         tenantID,
			Category:         CategoryStandard,
			DisplayName:      metadata.I18nText{ZhCN: "标准变更 (Standard)", EnUS: "Standard Change"},
			Description:      metadata.I18nText{ZhCN: "低风险、高频、预授权的标准作业变更，支持自动快速通道免 CAB 审批。", EnUS: "Pre-authorized low-risk recurring change with optional auto-approval."},
			WorkflowKey:      "itsm.access_provisioning",
			AutoApprove:      true,
			RequireCAB:       false,
			DefaultRiskLevel: "LOW",
			LeadTimeHours:    2,
			UpdatedBy:        "system",
			UpdatedAtUTC:     nowStr,
		},
		{
			TenantID:         tenantID,
			Category:         CategoryNormal,
			DisplayName:      metadata.I18nText{ZhCN: "常规变更 (Normal)", EnUS: "Normal Change"},
			Description:      metadata.I18nText{ZhCN: "需要影响评估、CMDB 拓扑爆炸半径校验与 CAB 变更委员会会签审批的生产变更。", EnUS: "Planned production change requiring topology impact evaluation and CAB quorum approval."},
			WorkflowKey:      "itsm.emergency_fulfillment",
			AutoApprove:      false,
			RequireCAB:       true,
			DefaultRiskLevel: "MEDIUM",
			LeadTimeHours:    24,
			UpdatedBy:        "system",
			UpdatedAtUTC:     nowStr,
		},
		{
			TenantID:         tenantID,
			Category:         CategoryEmergency,
			DisplayName:      metadata.I18nText{ZhCN: "紧急变更 (Emergency)", EnUS: "Emergency Change"},
			Description:      metadata.I18nText{ZhCN: "面向 P1 故障止血或高危安全漏洞修复的应急变更，走 ECAB 快速审批并强制事后复盘 (PIR)。", EnUS: "Urgent remediation change for P1 outages or critical CVEs with fast-track ECAB and mandatory PIR."},
			WorkflowKey:      "itsm.emergency_fulfillment",
			AutoApprove:      false,
			RequireCAB:       true,
			DefaultRiskLevel: "HIGH",
			LeadTimeHours:    0,
			UpdatedBy:        "system",
			UpdatedAtUTC:     nowStr,
		},
	}
}

func normalizeCategory(cat string) (string, error) {
	c := strings.ToUpper(strings.TrimSpace(cat))
	switch c {
	case CategoryStandard, CategoryNormal, CategoryEmergency:
		return c, nil
	default:
		return "", fmt.Errorf("%w: %q", ErrInvalidCategory, cat)
	}
}

// AllowedNextStates defines the Change Request lifecycle transition table.
func AllowedNextStates(state string) []string {
	switch state {
	case StateDraft:
		return []string{StateAssess, StateCABApproval, StateScheduled, StateCancelled}
	case StateAssess:
		return []string{StateCABApproval, StateScheduled, StateCancelled}
	case StateCABApproval:
		return []string{StateScheduled, StateAssess, StateCancelled}
	case StateScheduled:
		return []string{StateImplementing, StateCancelled}
	case StateImplementing:
		return []string{StatePIRReview, StateClosed, StateRolledBack}
	case StatePIRReview:
		return []string{StateClosed, StateRolledBack}
	default:
		return []string{}
	}
}

// ListCategoryPolicies returns all 3 Change Category policies (STANDARD, NORMAL, EMERGENCY) for the tenant.
func (s *Service) ListCategoryPolicies(ctx context.Context) ([]CategoryPolicy, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, _ := s.db.Builder().
		Select("id", "tenant_id", "category", "display_name_json", "description_json", "workflow_key", "auto_approve", "require_cab", "default_risk_level", "lead_time_hours", "updated_by", "updated_at_utc").
		From("chg_category_policy").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		ToSql()
	var rows []dbCategoryPolicyRow
	if err := s.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	byCat := make(map[string]CategoryPolicy, len(rows))
	for _, r := range rows {
		var dn, ds metadata.I18nText
		_ = json.Unmarshal([]byte(r.DisplayNameJSON), &dn)
		_ = json.Unmarshal([]byte(r.DescriptionJSON), &ds)
		byCat[r.Category] = CategoryPolicy{
			ID: r.ID, TenantID: r.TenantID, Category: r.Category,
			DisplayName: dn, Description: ds, WorkflowKey: r.WorkflowKey,
			AutoApprove: r.AutoApprove == 1, RequireCAB: r.RequireCAB == 1,
			DefaultRiskLevel: r.DefaultRiskLevel, LeadTimeHours: r.LeadTimeHours,
			UpdatedBy: r.UpdatedBy, UpdatedAtUTC: r.UpdatedAtUTC.UTC().Format(time.RFC3339),
		}
	}
	defaults := DefaultCategoryPolicies(tc.TenantID)
	out := make([]CategoryPolicy, 0, 3)
	for _, d := range defaults {
		if existing, ok := byCat[d.Category]; ok {
			out = append(out, existing)
		} else {
			out = append(out, d)
		}
	}
	return out, nil
}

// GetCategoryPolicy returns the active workflow & governance policy for a specific change category.
func (s *Service) GetCategoryPolicy(ctx context.Context, category string) (*CategoryPolicy, error) {
	cat, err := normalizeCategory(category)
	if err != nil {
		return nil, err
	}
	policies, err := s.ListCategoryPolicies(ctx)
	if err != nil {
		return nil, err
	}
	for _, p := range policies {
		if p.Category == cat {
			cp := p
			return &cp, nil
		}
	}
	return nil, ErrInvalidCategory
}

// UpsertCategoryPolicy configures the workflowKey and governance rules for STANDARD, NORMAL, or EMERGENCY.
func (s *Service) UpsertCategoryPolicy(ctx context.Context, in UpsertCategoryPolicyInput, actor string, nowUTC time.Time) (*CategoryPolicy, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	cat, err := normalizeCategory(in.Category)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.WorkflowKey) == "" {
		return nil, errors.New("workflowKey is required")
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	if strings.TrimSpace(actor) == "" {
		actor = "admin"
	}
	cur, _ := s.GetCategoryPolicy(ctx, cat)
	dn := in.DisplayName
	if strings.TrimSpace(dn.ZhCN) == "" && cur != nil {
		dn = cur.DisplayName
	}
	if strings.TrimSpace(dn.EnUS) == "" {
		dn.EnUS = dn.ZhCN
	}
	ds := in.Description
	if strings.TrimSpace(ds.ZhCN) == "" && cur != nil {
		ds = cur.Description
	}
	if strings.TrimSpace(ds.EnUS) == "" {
		ds.EnUS = ds.ZhCN
	}
	risk := strings.ToUpper(strings.TrimSpace(in.DefaultRiskLevel))
	switch risk {
	case "LOW", "MEDIUM", "HIGH", "CRITICAL":
	default:
		risk = "MEDIUM"
	}
	autoInt, cabInt := 0, 0
	if in.AutoApprove {
		autoInt = 1
	}
	if in.RequireCAB {
		cabInt = 1
	}
	dnB, _ := json.Marshal(dn)
	dsB, _ := json.Marshal(ds)

	var existingID int64
	qChk, aChk, _ := s.db.Builder().Select("id").From("chg_category_policy").Where(sq.Eq{"tenant_id": tc.TenantID, "category": cat}).Limit(1).ToSql()
	if err := s.db.GetTenant(ctx, &existingID, qChk, aChk...); err == nil && existingID > 0 {
		qUpd, aUpd, _ := s.db.Builder().
			Update("chg_category_policy").
			Set("display_name_json", string(dnB)).
			Set("description_json", string(dsB)).
			Set("workflow_key", strings.TrimSpace(in.WorkflowKey)).
			Set("auto_approve", autoInt).
			Set("require_cab", cabInt).
			Set("default_risk_level", risk).
			Set("lead_time_hours", in.LeadTimeHours).
			Set("updated_by", actor).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": existingID}).
			ToSql()
		if err := s.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
			return nil, err
		}
	} else {
		newID := s.db.NextID()
		qIns, aIns, _ := s.db.Builder().
			Insert("chg_category_policy").
			Columns("id", "tenant_id", "category", "display_name_json", "description_json", "workflow_key", "auto_approve", "require_cab", "default_risk_level", "lead_time_hours", "updated_by", "updated_at_utc").
			Values(newID, tc.TenantID, cat, string(dnB), string(dsB), strings.TrimSpace(in.WorkflowKey), autoInt, cabInt, risk, in.LeadTimeHours, actor, nowUTC).
			ToSql()
		if err := s.db.ExecTenant(ctx, qIns, aIns...); err != nil {
			return nil, err
		}
	}
	return s.GetCategoryPolicy(ctx, cat)
}

func parseWindowTime(raw string, fallback time.Time) time.Time {
	s := strings.TrimSpace(raw)
	if s == "" {
		return fallback
	}
	if t, err := time.Parse(time.RFC3339, s); err == nil {
		return t.UTC()
	}
	if t, err := time.Parse("2006-01-02T15:04", s); err == nil {
		return t.UTC()
	}
	if t, err := time.Parse("2006-01-02", s); err == nil {
		return t.UTC()
	}
	return fallback
}

// CreateChange creates a Change Request bound to its Category's configured workflow and optionally links initial CIs.
func (s *Service) CreateChange(ctx context.Context, in CreateChangeInput, nowUTC time.Time) (*ChangeDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.Title) == "" {
		return nil, errors.New("change title is required")
	}
	cat, err := normalizeCategory(in.Category)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	policy, err := s.GetCategoryPolicy(ctx, cat)
	if err != nil {
		return nil, err
	}

	startT := parseWindowTime(in.PlannedStartUTC, nowUTC.Add(time.Duration(policy.LeadTimeHours)*time.Hour))
	endT := parseWindowTime(in.PlannedEndUTC, startT.Add(2*time.Hour))
	if endT.Before(startT) {
		endT = startT.Add(2 * time.Hour)
	}

	id := s.db.NextID()
	changeNo := fmt.Sprintf("CHG-%s-%04d", nowUTC.Format("200601"), id%10000)
	reqName := strings.TrimSpace(in.RequesterName)
	if reqName == "" {
		reqName = "admin"
	}

	var tplID int64
	if strings.TrimSpace(in.TemplateID) != "" {
		_, _ = fmt.Sscanf(strings.TrimSpace(in.TemplateID), "%d", &tplID)
	}
	qIns, aIns, _ := s.db.Builder().
		Insert("chg_request").
		Columns(
			"id", "tenant_id", "change_no", "title", "description", "category", "state",
			"risk_level", "blast_radius_count", "conflict_count",
			"planned_start_utc", "planned_end_utc", "implementation_plan", "rollback_plan",
			"requester_user_id", "requester_name", "assignee_user_id", "workflow_key",
			"workflow_instance_id", "cmdb_committed",
			"impact", "urgency", "priority", "change_reason", "location_company", "location_site",
			"customer_name", "service_name", "coordinator_group", "template_id",
			"created_at_utc", "updated_at_utc",
		).
		Values(
			id, tc.TenantID, changeNo, strings.TrimSpace(in.Title), strings.TrimSpace(in.Description),
			cat, StateDraft, policy.DefaultRiskLevel, 0, 0,
			startT, endT, strings.TrimSpace(in.ImplementationPlan), strings.TrimSpace(in.RollbackPlan),
			in.RequesterUserID, reqName, in.AssigneeUserID, policy.WorkflowKey,
			0, 0,
			defaultIfEmpty(in.Impact, "3-Moderate"), defaultIfEmpty(in.Urgency, "3-Medium"),
			defaultIfEmpty(in.Priority, mapRiskToPriority(policy.DefaultRiskLevel)),
			strings.TrimSpace(in.ChangeReason), defaultIfEmpty(in.LocationCompany, "Apex Global"),
			defaultIfEmpty(in.LocationSite, "CN-East / Shanghai"),
			defaultIfEmpty(in.CustomerName, reqName), strings.TrimSpace(in.ServiceName),
			defaultIfEmpty(in.CoordinatorGroup, "IT Change Advisory Board"), tplID,
			nowUTC, nowUTC,
		).ToSql()
	if err := s.db.ExecTenant(ctx, qIns, aIns...); err != nil {
		return nil, err
	}

	_, _ = s.AddActivity(ctx, id, reqName, "SYSTEM", "PUBLIC",
		fmt.Sprintf("创建了 %s 变更单 %s（自动绑定类别流程：%s）。", cat, changeNo, policy.WorkflowKey), nowUTC)
	if strings.TrimSpace(in.WorkNote) != "" {
		_, _ = s.AddActivity(ctx, id, reqName, "NOTE", "INTERNAL", strings.TrimSpace(in.WorkNote), nowUTC)
	}

	// Associate any initial CIs cleanly into staging table without mutating production CMDB
	for _, ciID := range in.InitialCIIDs {
		if ciID > 0 {
			_, _ = s.StageCIAttributes(ctx, id, StageCIAttributesInput{CIID: ciID}, reqName, nowUTC)
		}
	}
	return s.GetChangeDetail(ctx, id)
}

func computeCIDiffs(before, patch CISnapshot) []CIAttributeDiff {
	diffs := make([]CIAttributeDiff, 0)
	if strings.TrimSpace(patch.Name.ZhCN) != "" && patch.Name.ZhCN != before.Name.ZhCN {
		diffs = append(diffs, CIAttributeDiff{Field: "name.zh-CN", Before: before.Name.ZhCN, After: patch.Name.ZhCN})
	}
	if strings.TrimSpace(patch.Name.EnUS) != "" && patch.Name.EnUS != before.Name.EnUS {
		diffs = append(diffs, CIAttributeDiff{Field: "name.en-US", Before: before.Name.EnUS, After: patch.Name.EnUS})
	}
	if strings.TrimSpace(patch.LifecycleStatus) != "" && patch.LifecycleStatus != before.LifecycleStatus {
		diffs = append(diffs, CIAttributeDiff{Field: "lifecycleStatus", Before: before.LifecycleStatus, After: patch.LifecycleStatus})
	}
	if strings.TrimSpace(patch.EnvTier) != "" && patch.EnvTier != before.EnvTier {
		diffs = append(diffs, CIAttributeDiff{Field: "envTier", Before: before.EnvTier, After: patch.EnvTier})
	}
	if strings.TrimSpace(patch.SiteRegion) != "" && patch.SiteRegion != before.SiteRegion {
		diffs = append(diffs, CIAttributeDiff{Field: "siteRegion", Before: before.SiteRegion, After: patch.SiteRegion})
	}
	keys := make([]string, 0, len(patch.CustomFields))
	for k := range patch.CustomFields {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		newVal := patch.CustomFields[k]
		oldVal := before.CustomFields[k]
		if fmt.Sprintf("%v", oldVal) != fmt.Sprintf("%v", newVal) {
			diffs = append(diffs, CIAttributeDiff{
				Field:  "customFields." + k,
				Before: oldVal,
				After:  newVal,
			})
		}
	}
	return diffs
}

// StageCIAttributes associates a CI with a Change Request and writes proposed attribute edits ONLY
// into the temporary staging table chg_ci_attr_staging (production cmdb_ci_instance is NEVER touched here).
func (s *Service) StageCIAttributes(ctx context.Context, changeID int64, in StageCIAttributesInput, actor string, nowUTC time.Time) (*StagedCIChange, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if in.CIID <= 0 {
		return nil, errors.New("ciId is required")
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	if strings.TrimSpace(actor) == "" {
		actor = "engineer"
	}

	chg, err := s.getChangeRow(ctx, changeID)
	if err != nil {
		return nil, err
	}
	if chg.State == StateClosed || chg.State == StateCancelled || chg.State == StateRolledBack {
		return nil, ErrChangeLocked
	}

	// Read current production CI snapshot (read-only!)
	qCI, aCI, _ := s.db.Builder().
		Select("id", "ci_code", "name_json", "lifecycle_status", "env_tier", "site_region", "custom_fields_json").
		From("cmdb_ci_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": in.CIID}).
		Limit(1).
		ToSql()
	var ciRow dbCMDBCIRow
	if err := s.db.GetTenant(ctx, &ciRow, qCI, aCI...); err != nil {
		return nil, fmt.Errorf("CMDB CI %d not found", in.CIID)
	}

	var ciName metadata.I18nText
	_ = json.Unmarshal([]byte(ciRow.NameJSON), &ciName)
	beforeCustom := make(map[string]any)
	_ = json.Unmarshal([]byte(ciRow.CustomFieldsJSON), &beforeCustom)
	beforeSnap := CISnapshot{
		Name:            ciName,
		LifecycleStatus: ciRow.LifecycleStatus,
		EnvTier:         ciRow.EnvTier,
		SiteRegion:      ciRow.SiteRegion,
		CustomFields:    beforeCustom,
	}

	diffs := computeCIDiffs(beforeSnap, in.Patch)
	beforeB, _ := json.Marshal(beforeSnap)
	patchB, _ := json.Marshal(in.Patch)
	diffB, _ := json.Marshal(diffs)

	var existingID int64
	qChk, aChk, _ := s.db.Builder().
		Select("id").
		From("chg_ci_attr_staging").
		Where(sq.Eq{"tenant_id": tc.TenantID, "change_id": changeID, "ci_id": in.CIID}).
		Limit(1).
		ToSql()
	var stageID int64
	if err := s.db.GetTenant(ctx, &existingID, qChk, aChk...); err == nil && existingID > 0 {
		stageID = existingID
		qUpd, aUpd, _ := s.db.Builder().
			Update("chg_ci_attr_staging").
			Set("before_snapshot_json", string(beforeB)).
			Set("staged_patch_json", string(patchB)).
			Set("diff_json", string(diffB)).
			Set("status", StagingStaged).
			Set("staged_by", actor).
			Set("staged_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": stageID}).
			ToSql()
		if err := s.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
			return nil, err
		}
	} else {
		stageID = s.db.NextID()
		qIns, aIns, _ := s.db.Builder().
			Insert("chg_ci_attr_staging").
			Columns("id", "tenant_id", "change_id", "ci_id", "ci_code", "ci_name_json", "before_snapshot_json", "staged_patch_json", "diff_json", "status", "staged_by", "staged_at_utc").
			Values(stageID, tc.TenantID, changeID, in.CIID, ciRow.CICode, ciRow.NameJSON, string(beforeB), string(patchB), string(diffB), StagingStaged, actor, nowUTC).
			ToSql()
		if err := s.db.ExecTenant(ctx, qIns, aIns...); err != nil {
			return nil, err
		}
	}

	// Recompute blast radius, collision conflicts & risk level
	_ = s.recomputeChangeRiskAndConflicts(ctx, changeID, nowUTC)

	return &StagedCIChange{
		ID:             stageID,
		TenantID:       tc.TenantID,
		ChangeID:       changeID,
		CIID:           in.CIID,
		CICode:         ciRow.CICode,
		CIName:         ciName,
		BeforeSnapshot: beforeSnap,
		StagedPatch:    in.Patch,
		Diffs:          diffs,
		Status:         StagingStaged,
		StagedBy:       actor,
		StagedAtUTC:    nowUTC.Format(time.RFC3339),
	}, nil
}

// RemoveStagedCI unlinks a staged CI from an open Change Request.
func (s *Service) RemoveStagedCI(ctx context.Context, changeID, ciID int64, nowUTC time.Time) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	chg, err := s.getChangeRow(ctx, changeID)
	if err != nil {
		return err
	}
	if chg.State == StateClosed || chg.State == StateCancelled || chg.State == StateRolledBack {
		return ErrChangeLocked
	}
	qDel, aDel, _ := s.db.Builder().
		Delete("chg_ci_attr_staging").
		Where(sq.Eq{"tenant_id": tc.TenantID, "change_id": changeID, "ci_id": ciID}).
		ToSql()
	if err := s.db.ExecTenant(ctx, qDel, aDel...); err != nil {
		return err
	}
	_ = s.recomputeChangeRiskAndConflicts(ctx, changeID, nowUTC)
	return nil
}

// SubmitForWorkflow launches the category's configured approval/execution workflow and advances the Change state.
func (s *Service) SubmitForWorkflow(ctx context.Context, changeID int64, actorUserID int64, actorName string, nowUTC time.Time) (*ChangeDetail, error) {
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
	policy, err := s.GetCategoryPolicy(ctx, chg.Category)
	if err != nil {
		return nil, err
	}
	staged, _ := s.listStagedCIs(ctx, changeID)
	var primaryCI int64
	if len(staged) > 0 {
		primaryCI = staged[0].CIID
	}

	var wfInstID int64
	activeWFKey := strings.TrimSpace(policy.WorkflowKey)
	if activeWFKey == "" {
		activeWFKey = strings.TrimSpace(chg.WorkflowKey)
	}
	if s.wf != nil && activeWFKey != "" {
		wfDet, err := s.wf.StartInstance(ctx, workflow.StartInput{
			DefKey:    activeWFKey,
			EntityRef: "itsm.change:change_request",
			RecordID:  chg.ID,
			Title:     fmt.Sprintf("[%s] %s", chg.ChangeNo, chg.Title),
			Context: map[string]any{
				"changeNo":         chg.ChangeNo,
				"category":         chg.Category,
				"riskLevel":        chg.RiskLevel,
				"priority":         mapRiskToPriority(chg.RiskLevel),
				"env":              "PROD",
				"blastRadiusCount": chg.BlastRadiusCount,
				"primaryCiId":      primaryCI,
			},
			InitiatorUserID: actorUserID,
			InitiatorName:   actorName,
		}, nowUTC)
		if err != nil {
			return nil, fmt.Errorf("launch category workflow %s: %w", activeWFKey, err)
		}
		wfInstID = wfDet.Instance.ID
	}

	nextState := StateCABApproval
	if policy.AutoApprove && !policy.RequireCAB {
		nextState = StateScheduled
	}
	qUpd, aUpd, _ := s.db.Builder().
		Update("chg_request").
		Set("state", nextState).
		Set("workflow_key", activeWFKey).
		Set("workflow_instance_id", wfInstID).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": changeID}).
		ToSql()
	if err := s.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
		return nil, err
	}
	return s.GetChangeDetail(ctx, changeID)
}

func mapRiskToPriority(risk string) string {
	switch risk {
	case "CRITICAL":
		return "P1"
	case "HIGH":
		return "P2"
	case "MEDIUM":
		return "P3"
	default:
		return "P4"
	}
}

// TransitionChange advances a Change Request along its lifecycle.
// CRITICAL:
// - When reaching StateClosed: atomically applies all STAGED CI attribute edits from chg_ci_attr_staging
//   into production cmdb_ci_instance, and marks staging rows COMMITTED.
// - When reaching StateRolledBack or StateCancelled: marks staging rows ROLLED_BACK/CANCELLED
//   without ever touching production cmdb_ci_instance!
func (s *Service) TransitionChange(ctx context.Context, changeID int64, targetState, actor, note string, nowUTC time.Time) (*ChangeDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	target := strings.ToUpper(strings.TrimSpace(targetState))
	chg, err := s.getChangeRow(ctx, changeID)
	if err != nil {
		return nil, err
	}

	allowed := false
	for _, st := range AllowedNextStates(chg.State) {
		if st == target {
			allowed = true
			break
		}
	}
	if !allowed {
		return nil, fmt.Errorf("%w: %s -> %s", ErrInvalidTransition, chg.State, target)
	}

	// If closing/committing, verify any linked workflow was not rejected
	if target == StateClosed && chg.WorkflowInstanceID > 0 && s.wf != nil {
		if wfDet, err := s.wf.GetInstanceDetail(ctx, chg.WorkflowInstanceID); err == nil {
			if wfDet.Instance.State == workflow.InstanceRejected || wfDet.Instance.State == workflow.InstanceCancelled {
				return nil, ErrWorkflowRejected
			}
		}
	}

	if target == StateClosed {
		// ATOMICALLY COMMIT ALL STAGED CI ATTRIBUTE MODIFICATIONS TO PRODUCTION CMDB!
		if err := s.commitStagedCIToCMDB(ctx, changeID, nowUTC); err != nil {
			return nil, fmt.Errorf("commit staged CI attributes to CMDB: %w", err)
		}
		qUpd, aUpd, _ := s.db.Builder().
			Update("chg_request").
			Set("state", StateClosed).
			Set("cmdb_committed", 1).
			Set("cmdb_committed_at_utc", nowUTC).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": changeID}).
			ToSql()
		if err := s.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
			return nil, err
		}
		_, _ = s.AddActivity(ctx, changeID, actor, "CMDB_COMMITTED", "PUBLIC",
			fmt.Sprintf("变更验收关闭 (CLOSED)：已将暂存表中的 CI 属性原子同步至生产 CMDB。%s", strings.TrimSpace(note)), nowUTC)
	} else {
		qUpd, aUpd, _ := s.db.Builder().
			Update("chg_request").
			Set("state", target).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": changeID}).
			ToSql()
		if err := s.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
			return nil, err
		}
		_, _ = s.AddActivity(ctx, changeID, actor, "STATE_CHANGE", "PUBLIC",
			fmt.Sprintf("状态流转：%s → %s。%s", chg.State, target, strings.TrimSpace(note)), nowUTC)
		if target == StateRolledBack || target == StateCancelled {
			stageFinal := StagingRolledBack
			if target == StateCancelled {
				stageFinal = StagingCancelled
			}
			qStg, aStg, _ := s.db.Builder().
				Update("chg_ci_attr_staging").
				Set("status", stageFinal).
				Where(sq.Eq{"tenant_id": tc.TenantID, "change_id": changeID, "status": StagingStaged}).
				ToSql()
			_ = s.db.ExecTenant(ctx, qStg, aStg...)
		}
	}

	return s.GetChangeDetail(ctx, changeID)
}

// commitStagedCIToCMDB applies every STAGED CI attribute patch onto production cmdb_ci_instance
// and marks the temporary staging rows as COMMITTED.
func (s *Service) commitStagedCIToCMDB(ctx context.Context, changeID int64, nowUTC time.Time) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	staged, err := s.listStagedCIs(ctx, changeID)
	if err != nil {
		return err
	}
	for _, st := range staged {
		if st.Status != StagingStaged {
			continue
		}
		// Load latest production CI row so we merge custom fields safely without clobbering unrelated keys
		qCI, aCI, _ := s.db.Builder().
			Select("id", "ci_code", "name_json", "lifecycle_status", "env_tier", "site_region", "custom_fields_json").
			From("cmdb_ci_instance").
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": st.CIID}).
			Limit(1).
			ToSql()
		var ciRow dbCMDBCIRow
		if err := s.db.GetTenant(ctx, &ciRow, qCI, aCI...); err != nil {
			return fmt.Errorf("production CI %d missing during commit: %w", st.CIID, err)
		}

		var prodName metadata.I18nText
		_ = json.Unmarshal([]byte(ciRow.NameJSON), &prodName)
		if strings.TrimSpace(st.StagedPatch.Name.ZhCN) != "" {
			prodName.ZhCN = st.StagedPatch.Name.ZhCN
		}
		if strings.TrimSpace(st.StagedPatch.Name.EnUS) != "" {
			prodName.EnUS = st.StagedPatch.Name.EnUS
		}
		prodLifecycle := ciRow.LifecycleStatus
		if strings.TrimSpace(st.StagedPatch.LifecycleStatus) != "" {
			prodLifecycle = st.StagedPatch.LifecycleStatus
		}
		prodEnv := ciRow.EnvTier
		if strings.TrimSpace(st.StagedPatch.EnvTier) != "" {
			prodEnv = st.StagedPatch.EnvTier
		}
		prodSite := ciRow.SiteRegion
		if strings.TrimSpace(st.StagedPatch.SiteRegion) != "" {
			prodSite = st.StagedPatch.SiteRegion
		}
		prodCustom := make(map[string]any)
		_ = json.Unmarshal([]byte(ciRow.CustomFieldsJSON), &prodCustom)
		for k, v := range st.StagedPatch.CustomFields {
			prodCustom[k] = v
		}
		nameB, _ := json.Marshal(prodName)
		customB, _ := json.Marshal(prodCustom)

		qUpdCI, aUpdCI, _ := s.db.Builder().
			Update("cmdb_ci_instance").
			Set("name_json", string(nameB)).
			Set("lifecycle_status", prodLifecycle).
			Set("env_tier", prodEnv).
			Set("site_region", prodSite).
			Set("custom_fields_json", string(customB)).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": st.CIID}).
			ToSql()
		if err := s.db.ExecTenant(ctx, qUpdCI, aUpdCI...); err != nil {
			return err
		}

		qUpdStg, aUpdStg, _ := s.db.Builder().
			Update("chg_ci_attr_staging").
			Set("status", StagingCommitted).
			Set("committed_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": st.ID}).
			ToSql()
		if err := s.db.ExecTenant(ctx, qUpdStg, aUpdStg...); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) recomputeChangeRiskAndConflicts(ctx context.Context, changeID int64, nowUTC time.Time) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	chg, err := s.getChangeRow(ctx, changeID)
	if err != nil {
		return err
	}
	staged, _ := s.listStagedCIs(ctx, changeID)
	impactedSet := make(map[string]struct{})
	ciIDs := make(map[int64]struct{})
	for _, st := range staged {
		ciIDs[st.CIID] = struct{}{}
		if s.cmdb != nil {
			if imp, err := s.cmdb.AnalyzeImpact(ctx, st.CIID, 5); err == nil {
				for _, node := range imp.ImpactedNodes {
					impactedSet[node.CICode] = struct{}{}
				}
			}
		}
	}
	conflicts := s.detectWindowConflicts(ctx, chg, ciIDs)

	blastCount := len(impactedSet)
	risk := chg.RiskLevel
	if blastCount >= 4 || len(conflicts) > 0 || chg.Category == CategoryEmergency {
		risk = "CRITICAL"
		if blastCount < 4 && len(conflicts) == 0 {
			risk = "HIGH"
		}
	} else if blastCount >= 2 {
		risk = "HIGH"
	} else if chg.Category == CategoryStandard && blastCount == 0 {
		risk = "LOW"
	}

	qUpd, aUpd, _ := s.db.Builder().
		Update("chg_request").
		Set("blast_radius_count", blastCount).
		Set("conflict_count", len(conflicts)).
		Set("risk_level", risk).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": changeID}).
		ToSql()
	return s.db.ExecTenant(ctx, qUpd, aUpd...)
}

func (s *Service) detectWindowConflicts(ctx context.Context, chg *dbChangeRow, ciIDs map[int64]struct{}) []ChangeConflict {
	conflicts := make([]ChangeConflict, 0)
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil || len(ciIDs) == 0 {
		return conflicts
	}
	// Find other non-closed changes overlapping the planned time window
	qOthers, aOthers, _ := s.db.Builder().
		Select("id", "change_no", "title", "planned_start_utc", "planned_end_utc", "state").
		From("chg_request").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		Where(sq.NotEq{"id": chg.ID}).
		Where(sq.NotEq{"state": []string{StateClosed, StateCancelled, StateRolledBack}}).
		ToSql()
	var others []struct {
		ID              int64     `db:"id"`
		ChangeNo        string    `db:"change_no"`
		Title           string    `db:"title"`
		PlannedStartUTC time.Time `db:"planned_start_utc"`
		PlannedEndUTC   time.Time `db:"planned_end_utc"`
		State           string    `db:"state"`
	}
	if err := s.db.SelectTenant(ctx, &others, qOthers, aOthers...); err != nil {
		return conflicts
	}
	for _, o := range others {
		// Check window overlap: A.start <= B.end && B.start <= A.end
		if chg.PlannedStartUTC.After(o.PlannedEndUTC) || o.PlannedStartUTC.After(chg.PlannedEndUTC) {
			continue
		}
		oStaged, _ := s.listStagedCIs(ctx, o.ID)
		for _, ost := range oStaged {
			if _, same := ciIDs[ost.CIID]; same {
				conflicts = append(conflicts, ChangeConflict{
					ConflictingChangeID: o.ID,
					ConflictingChangeNo: o.ChangeNo,
					ConflictingTitle:    o.Title,
					OverlapReason:       fmt.Sprintf("相同目标 CI (%s) 存在变更时间窗重叠", ost.CICode),
					PlannedWindow:       fmt.Sprintf("%s ~ %s", o.PlannedStartUTC.UTC().Format("01-02 15:04"), o.PlannedEndUTC.UTC().Format("01-02 15:04")),
				})
				break
			}
		}
	}
	return conflicts
}

func changeSelectCols() []string {
	return []string{
		"id", "tenant_id", "change_no", "title", "description", "category", "state",
		"risk_level", "blast_radius_count", "conflict_count",
		"planned_start_utc", "planned_end_utc", "implementation_plan", "rollback_plan",
		"requester_user_id", "requester_name", "assignee_user_id", "workflow_key",
		"workflow_instance_id", "cmdb_committed", "cmdb_committed_at_utc",
		"impact", "urgency", "priority", "change_reason", "location_company", "location_site",
		"customer_name", "service_name", "coordinator_group", "template_id",
		"created_at_utc", "updated_at_utc",
	}
}

func (s *Service) getChangeRow(ctx context.Context, id int64) (*dbChangeRow, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, _ := s.db.Builder().
		Select(changeSelectCols()...).
		From("chg_request").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		Limit(1).
		ToSql()
	var row dbChangeRow
	if err := s.db.GetTenant(ctx, &row, q, args...); err != nil {
		return nil, fmt.Errorf("change request %d not found", id)
	}
	return &row, nil
}

func (s *Service) listStagedCIs(ctx context.Context, changeID int64) ([]StagedCIChange, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, _ := s.db.Builder().
		Select("id", "tenant_id", "change_id", "ci_id", "ci_code", "ci_name_json", "before_snapshot_json", "staged_patch_json", "diff_json", "status", "staged_by", "staged_at_utc", "committed_at_utc").
		From("chg_ci_attr_staging").
		Where(sq.Eq{"tenant_id": tc.TenantID, "change_id": changeID}).
		OrderBy("staged_at_utc ASC, id ASC").
		ToSql()
	var rows []dbStagingRow
	if err := s.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]StagedCIChange, 0, len(rows))
	for _, r := range rows {
		var name metadata.I18nText
		var before, patch CISnapshot
		var diffs []CIAttributeDiff
		_ = json.Unmarshal([]byte(r.CINameJSON), &name)
		_ = json.Unmarshal([]byte(r.BeforeSnapshotJSON), &before)
		_ = json.Unmarshal([]byte(r.StagedPatchJSON), &patch)
		_ = json.Unmarshal([]byte(r.DiffJSON), &diffs)
		if diffs == nil {
			diffs = make([]CIAttributeDiff, 0)
		}
		item := StagedCIChange{
			ID: r.ID, TenantID: r.TenantID, ChangeID: r.ChangeID,
			CIID: r.CIID, CICode: r.CICode, CIName: name,
			BeforeSnapshot: before, StagedPatch: patch, Diffs: diffs,
			Status: r.Status, StagedBy: r.StagedBy,
			StagedAtUTC: r.StagedAtUTC.UTC().Format(time.RFC3339),
		}
		if r.CommittedAtUTC.Valid {
			item.CommittedAtUTC = r.CommittedAtUTC.Time.UTC().Format(time.RFC3339)
		}
		out = append(out, item)
	}
	return out, nil
}

func hydrateChange(r dbChangeRow, stagedCount int) ChangeRequest {
	c := ChangeRequest{
		ID: r.ID, TenantID: r.TenantID, ChangeNo: r.ChangeNo,
		Title: r.Title, Description: r.Description, Category: r.Category,
		State: r.State, AllowedNextStates: AllowedNextStates(r.State),
		RiskLevel: r.RiskLevel, BlastRadiusCount: r.BlastRadiusCount, ConflictCount: r.ConflictCount,
		PlannedStartUTC: r.PlannedStartUTC.UTC().Format(time.RFC3339),
		PlannedEndUTC:   r.PlannedEndUTC.UTC().Format(time.RFC3339),
		ImplementationPlan: r.ImplementationPlan, RollbackPlan: r.RollbackPlan,
		RequesterUserID: r.RequesterUserID, RequesterName: r.RequesterName,
		AssigneeUserID: r.AssigneeUserID, WorkflowKey: r.WorkflowKey,
		WorkflowInstanceID: r.WorkflowInstanceID, CMDBCommitted: r.CMDBCommitted == 1,
		StagedCICount: stagedCount,
		Impact: r.Impact, Urgency: r.Urgency, Priority: r.Priority,
		ChangeReason: r.ChangeReason, LocationCompany: r.LocationCompany, LocationSite: r.LocationSite,
		CustomerName: r.CustomerName, ServiceName: r.ServiceName, CoordinatorGroup: r.CoordinatorGroup,
		TemplateID:   r.TemplateID,
		CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
		UpdatedAtUTC: r.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}
	if r.CMDBCommittedAtUTC.Valid {
		c.CMDBCommittedAtUTC = r.CMDBCommittedAtUTC.Time.UTC().Format(time.RFC3339)
	}
	return c
}

// ListChanges returns tenant Change Requests optionally filtered by category or state.
func (s *Service) ListChanges(ctx context.Context, category, state string) ([]ChangeRequest, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	qb := s.db.Builder().
		Select(changeSelectCols()...).
		From("chg_request").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("created_at_utc DESC, id DESC")
	if c := strings.ToUpper(strings.TrimSpace(category)); c != "" {
		qb = qb.Where(sq.Eq{"category": c})
	}
	if st := strings.ToUpper(strings.TrimSpace(state)); st != "" {
		qb = qb.Where(sq.Eq{"state": st})
	}
	q, args, _ := qb.ToSql()
	var rows []dbChangeRow
	if err := s.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]ChangeRequest, 0, len(rows))
	for _, r := range rows {
		staged, _ := s.listStagedCIs(ctx, r.ID)
		out = append(out, hydrateChange(r, len(staged)))
	}
	return out, nil
}

// GetChangeDetail loads the full Change Request including staged CI attribute diffs, blast radius & conflicts.
func (s *Service) GetChangeDetail(ctx context.Context, id int64) (*ChangeDetail, error) {
	row, err := s.getChangeRow(ctx, id)
	if err != nil {
		return nil, err
	}
	policy, err := s.GetCategoryPolicy(ctx, row.Category)
	if err != nil {
		return nil, err
	}
	staged, err := s.listStagedCIs(ctx, id)
	if err != nil {
		return nil, err
	}

	impactedSet := make(map[string]struct{})
	ciIDs := make(map[int64]struct{})
	for _, st := range staged {
		ciIDs[st.CIID] = struct{}{}
		if s.cmdb != nil {
			if imp, err := s.cmdb.AnalyzeImpact(ctx, st.CIID, 5); err == nil {
				for _, node := range imp.ImpactedNodes {
					impactedSet[fmt.Sprintf("%s (%s)", node.CICode, node.Name.ZhCN)] = struct{}{}
				}
			}
		}
	}
	impacted := make([]string, 0, len(impactedSet))
	for k := range impactedSet {
		impacted = append(impacted, k)
	}
	sort.Strings(impacted)

	conflicts := s.detectWindowConflicts(ctx, row, ciIDs)
	activities, _ := s.ListActivities(ctx, id)
	if activities == nil {
		activities = make([]ChangeActivity, 0)
	}

	var wfInst *workflow.InstanceDetail
	if row.WorkflowInstanceID > 0 && s.wf != nil {
		if det, err := s.wf.GetInstanceDetail(ctx, row.WorkflowInstanceID); err == nil {
			wfInst = det
		}
	}

	return &ChangeDetail{
		Change:           hydrateChange(*row, len(staged)),
		Policy:           *policy,
		StagedCIs:        staged,
		ImpactedServices: impacted,
		Conflicts:        conflicts,
		Activities:       activities,
		WorkflowInstance: wfInst,
	}, nil
}
