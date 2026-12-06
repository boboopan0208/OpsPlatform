package catalog

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/incident"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/sla"
	"ops-platform/server/internal/kernel/workflow"
)

const EntityRefServiceRequest = "itsm.incident:service_request"

// QuestionOption represents one choice in a select question.
type QuestionOption struct {
	Value string            `json:"value"`
	Label metadata.I18nText `json:"label"`
}

// ShowWhenRule controls dynamic conditional visibility of a questionnaire field.
type ShowWhenRule struct {
	Field  string `json:"field"`
	Equals any    `json:"equals"`
}

// QuestionSpec defines one field in a BMC DWPC-style dynamic service questionnaire (including richtext).
type QuestionSpec struct {
	Key          string            `json:"key"`
	Type         string            `json:"type"` // text | textarea | richtext | select | number | boolean | ci_picker
	Label        metadata.I18nText `json:"label"`
	Placeholder  metadata.I18nText `json:"placeholder,omitempty"`
	Required     bool              `json:"required"`
	DefaultValue any               `json:"defaultValue,omitempty"`
	Options      []QuestionOption  `json:"options,omitempty"`
	ShowWhen     *ShowWhenRule     `json:"showWhen,omitempty"`
}

// CatalogItem mirrors srv_catalog_item (DWPC bilingual service card + dynamic questionnaire + admin visibility config).
type CatalogItem struct {
	ID                int64             `json:"id,string"`
	TenantID          int64             `json:"tenantId"`
	Code              string            `json:"code"`
	BundleID          string            `json:"bundleId"`
	Category          string            `json:"category"`
	SectionGroup      string            `json:"sectionGroup"`    // QUICK_ACTION | FAVORITE | TRENDING | ASSET | INFRA
	IconKey           string            `json:"iconKey"`
	Name              metadata.I18nText `json:"name"`
	Description       metadata.I18nText `json:"description"`
	Questions         []QuestionSpec    `json:"questions"`
	WorkflowKey       string            `json:"workflowKey"`
	DefaultPriority   string            `json:"defaultPriority"`
	SLAHint           metadata.I18nText `json:"slaHint"`
	SLAPolicyCode     string            `json:"slaPolicyCode"`
	TriggerTargetType string            `json:"triggerTargetType"` // WORKFLOW_ONLY | WORKFLOW_AND_INCIDENT | SUB_WORKFLOW
	VisibilityScope   string            `json:"visibilityScope"`   // ALL_USERS | END_USERS_ONLY | IT_ONLY | SPECIFIC_ROLES
	VisibleRoles      []string          `json:"visibleRoles"`
	SortOrder         int               `json:"sortOrder"`
	SpawnIncident     bool              `json:"spawnIncident"`
	Enabled           bool              `json:"enabled"`
	CreatedAtUTC      time.Time         `json:"createdAtUtc"`
}

// RequestActivity mirrors srv_request_activity (PUBLIC replies shown to End Users; INTERNAL shown to IT Engineers).
type RequestActivity struct {
	ID           int64     `json:"id,string"`
	RequestID    int64     `json:"requestId,string"`
	ActorID      string    `json:"actorId"`
	ActorName    string    `json:"actorName"`
	Visibility   string    `json:"visibility"` // PUBLIC | INTERNAL
	Content      string    `json:"content"`
	CreatedAtUTC time.Time `json:"createdAtUtc"`
}

// ServiceRequest mirrors srv_request enriched with requester profile, IT routing, live SLA & workflow state.
type ServiceRequest struct {
	ID                  int64             `json:"id,string"`
	TenantID            int64             `json:"tenantId"`
	RequestNo           string            `json:"requestNo"`
	CatalogItemID       int64             `json:"catalogItemId,string"`
	CatalogItemName     metadata.I18nText `json:"catalogItemName"`
	Category            string            `json:"category"`
	RequesterUserID     int64             `json:"requesterUserId"`
	RequesterName       string            `json:"requesterName"`
	RequesterEmail      string            `json:"requesterEmail"`
	RequesterPhone      string            `json:"requesterPhone"`
	RequesterOrgPath    string            `json:"requesterOrgPath"`
	RequesterSiteRegion string            `json:"requesterSiteRegion"`
	AssigneeUserID      int64             `json:"assigneeUserId"`
	AssigneeName        metadata.I18nText `json:"assigneeName"`
	SupportGroupID      int64             `json:"supportGroupId"`
	SupportGroupName    metadata.I18nText `json:"supportGroupName"`
	Title               string            `json:"title"`
	State               string            `json:"state"` // SUBMITTED | IN_PROGRESS | PENDING | FULFILLED | CLOSED | REJECTED
	Priority            string            `json:"priority"`
	PrimaryCIID         int64             `json:"primaryCiId"`
	Answers             map[string]any    `json:"answers"`
	ResolutionNote      string            `json:"resolutionNote"`
	EnrichedMeta        map[string]any    `json:"enrichedMeta"`
	IncidentID          int64             `json:"incidentId,string"`
	WorkflowInstanceID  int64             `json:"workflowInstanceId,string"`
	WorkflowState       string            `json:"workflowState"`
	SLA                 *sla.Tracker      `json:"sla,omitempty"`
	CreatedAtUTC        time.Time         `json:"createdAtUtc"`
	UpdatedAtUTC        time.Time         `json:"updatedAtUtc"`
}

// RequestDetail aggregates the full IT Engineer Fulfillment Workbench (BMC 65/35 style) or End User tracker payload.
type RequestDetail struct {
	Request          ServiceRequest           `json:"request"`
	CatalogItem      *CatalogItem             `json:"catalogItem,omitempty"`
	Activities       []RequestActivity        `json:"activities"`
	Triggers         []sla.DelayTrigger       `json:"triggers"`
	WorkflowInstance *workflow.InstanceDetail `json:"workflowInstance,omitempty"`
}

type dbCatalogRow struct {
	ID                int64     `db:"id"`
	TenantID          int64     `db:"tenant_id"`
	Code              string    `db:"code"`
	BundleID          string    `db:"bundle_id"`
	Category          string    `db:"category"`
	SectionGroup      string    `db:"section_group"`
	IconKey           string    `db:"icon_key"`
	NameJSON          string    `db:"name_json"`
	DescriptionJSON   string    `db:"description_json"`
	QuestionnaireJSON string    `db:"questionnaire_json"`
	WorkflowKey       string    `db:"workflow_key"`
	DefaultPriority   string    `db:"default_priority"`
	SLAHintJSON       string    `db:"sla_hint_json"`
	SLAPolicyCode     string    `db:"sla_policy_code"`
	TriggerTargetType string    `db:"trigger_target_type"`
	VisibilityScope   string    `db:"visibility_scope"`
	VisibleRolesJSON  string    `db:"visible_roles_json"`
	SortOrder         int       `db:"sort_order"`
	SpawnIncident     int       `db:"spawn_incident"`
	Enabled           int       `db:"enabled"`
	CreatedAtUTC      time.Time `db:"created_at_utc"`
}

type dbRequestRow struct {
	ID                  int64     `db:"id"`
	TenantID            int64     `db:"tenant_id"`
	RequestNo           string    `db:"request_no"`
	CatalogItemID       int64     `db:"catalog_item_id"`
	RequesterUserID     int64     `db:"requester_user_id"`
	RequesterName       string    `db:"requester_name"`
	RequesterEmail      string    `db:"requester_email"`
	RequesterPhone      string    `db:"requester_phone"`
	RequesterOrgPath    string    `db:"requester_org_path"`
	RequesterSiteRegion string    `db:"requester_site_region"`
	Category            string    `db:"category"`
	AssigneeUserID      int64     `db:"assignee_user_id"`
	SupportGroupID      int64     `db:"support_group_id"`
	Title               string    `db:"title"`
	State               string    `db:"state"`
	Priority            string    `db:"priority"`
	PrimaryCIID         int64     `db:"primary_ci_id"`
	AnswersJSON         string    `db:"answers_json"`
	ResolutionNote      string    `db:"resolution_note"`
	EnrichedMetaJSON    string    `db:"enriched_meta_json"`
	IncidentID          int64     `db:"incident_id"`
	WorkflowInstanceID  int64     `db:"workflow_instance_id"`
	CreatedAtUTC        time.Time `db:"created_at_utc"`
	UpdatedAtUTC        time.Time `db:"updated_at_utc"`
}

type dbReqActivityRow struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	RequestID    int64     `db:"request_id"`
	ActorID      string    `db:"actor_id"`
	ActorName    string    `db:"actor_name"`
	Visibility   string    `db:"visibility"`
	Content      string    `db:"content"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

type dbUserMini struct {
	ID              int64  `db:"id"`
	Username        string `db:"username"`
	Email           string `db:"email"`
	DisplayNameJSON string `db:"display_name_json"`
	OrgUnitID       int64  `db:"org_unit_id"`
	SiteID          int64  `db:"site_id"`
}

type dbGroupMini struct {
	ID       int64  `db:"id"`
	Code     string `db:"code"`
	NameJSON string `db:"name_json"`
}

// Service manages the DWPC-style bilingual service catalog, admin CRUD, role visibility,
// auto-enriched IT service request fulfillment, live SLA tracking, and workflow launching.
type Service struct {
	db          *dialect.ScopedDB
	wf          *workflow.Engine
	incidentSvc *incident.Service
	slaEng      *sla.Engine
}

// NewService constructs a tenant-isolated Service Catalog & Fulfillment Service.
func NewService(db *dialect.ScopedDB, wf *workflow.Engine, incSvc *incident.Service, slaEng *sla.Engine) *Service {
	return &Service{db: db, wf: wf, incidentSvc: incSvc, slaEng: slaEng}
}

func catalogSelectCols() []string {
	return []string{
		"id", "tenant_id", "code", "bundle_id", "category", "section_group", "icon_key",
		"name_json", "description_json", "questionnaire_json", "workflow_key", "default_priority",
		"sla_hint_json", "sla_policy_code", "trigger_target_type", "visibility_scope",
		"visible_roles_json", "sort_order", "spawn_incident", "enabled", "created_at_utc",
	}
}

func requestSelectCols() []string {
	return []string{
		"id", "tenant_id", "request_no", "catalog_item_id", "requester_user_id", "requester_name",
		"requester_email", "requester_phone", "requester_org_path", "requester_site_region",
		"category", "assignee_user_id", "support_group_id", "title", "state", "priority",
		"primary_ci_id", "answers_json", "resolution_note", "enriched_meta_json",
		"incident_id", "workflow_instance_id", "created_at_utc", "updated_at_utc",
	}
}

func rowToCatalogItem(r dbCatalogRow) CatalogItem {
	var name, desc, slaHint metadata.I18nText
	var qs []QuestionSpec
	var roles []string
	_ = json.Unmarshal([]byte(r.NameJSON), &name)
	_ = json.Unmarshal([]byte(r.DescriptionJSON), &desc)
	_ = json.Unmarshal([]byte(r.SLAHintJSON), &slaHint)
	_ = json.Unmarshal([]byte(r.QuestionnaireJSON), &qs)
	_ = json.Unmarshal([]byte(r.VisibleRolesJSON), &roles)
	if qs == nil {
		qs = []QuestionSpec{}
	}
	if len(roles) == 0 {
		roles = []string{"REQUESTER", "OPS_ENGINEER", "TENANT_ADMIN", "SUPER_ADMIN"}
	}
	sec := r.SectionGroup
	if sec == "" {
		sec = "FAVORITE"
	}
	vis := r.VisibilityScope
	if vis == "" {
		vis = "ALL_USERS"
	}
	trig := r.TriggerTargetType
	if trig == "" {
		if r.SpawnIncident != 0 {
			trig = "WORKFLOW_AND_INCIDENT"
		} else {
			trig = "WORKFLOW_ONLY"
		}
	}
	return CatalogItem{
		ID: r.ID, TenantID: r.TenantID, Code: r.Code, BundleID: r.BundleID,
		Category: r.Category, SectionGroup: sec, IconKey: r.IconKey,
		Name: name, Description: desc, Questions: qs, WorkflowKey: r.WorkflowKey,
		DefaultPriority: r.DefaultPriority, SLAHint: slaHint, SLAPolicyCode: r.SLAPolicyCode,
		TriggerTargetType: trig, VisibilityScope: vis, VisibleRoles: roles,
		SortOrder: r.SortOrder, SpawnIncident: r.SpawnIncident != 0, Enabled: r.Enabled != 0,
		CreatedAtUTC: r.CreatedAtUTC.UTC(),
	}
}

// IsVisibleToRoles checks whether a catalog item is visible to a user holding callerRoles.
func IsVisibleToRoles(item CatalogItem, callerRoles []string) bool {
	if !item.Enabled {
		return false
	}
	if len(callerRoles) == 0 {
		return item.VisibilityScope == "ALL_USERS"
	}
	roleSet := make(map[string]bool, len(callerRoles))
	for _, r := range callerRoles {
		roleSet[strings.ToUpper(strings.TrimSpace(r))] = true
	}
	// Admins & Super Admins can preview ALL_USERS, IT_ONLY, SPECIFIC_ROLES
	switch strings.ToUpper(item.VisibilityScope) {
	case "ALL_USERS":
		return true
	case "END_USERS_ONLY":
		return roleSet["REQUESTER"] || roleSet["TENANT_ADMIN"] || roleSet["SUPER_ADMIN"]
	case "IT_ONLY":
		return roleSet["OPS_ENGINEER"] || roleSet["TENANT_ADMIN"] || roleSet["SUPER_ADMIN"] || roleSet["SITE_AUDITOR"]
	case "SPECIFIC_ROLES":
		for _, allowed := range item.VisibleRoles {
			if roleSet[strings.ToUpper(strings.TrimSpace(allowed))] {
				return true
			}
		}
		return false
	default:
		return true
	}
}

// ListItems returns enabled catalog items visible to callerRoles (optionally filtered by category).
func (s *Service) ListItems(ctx context.Context, category string, callerRoles ...string) ([]CatalogItem, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	qb := s.db.Builder().
		Select(catalogSelectCols()...).
		From("srv_catalog_item").
		Where(sq.Eq{"tenant_id": tc.TenantID, "enabled": 1}).
		OrderBy("sort_order ASC, id ASC")
	if cat := strings.TrimSpace(category); cat != "" {
		qb = qb.Where(sq.Eq{"category": cat})
	}
	q, a, _ := qb.ToSql()
	var rows []dbCatalogRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]CatalogItem, 0, len(rows))
	for _, r := range rows {
		it := rowToCatalogItem(r)
		if len(callerRoles) == 0 || IsVisibleToRoles(it, callerRoles) {
			out = append(out, it)
		}
	}
	return out, nil
}

// ListAllItemsAdmin returns ALL catalog items (including disabled & hidden) for Admin Catalog Management.
func (s *Service) ListAllItemsAdmin(ctx context.Context) ([]CatalogItem, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, a, _ := s.db.Builder().
		Select(catalogSelectCols()...).
		From("srv_catalog_item").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("sort_order ASC, id ASC").ToSql()
	var rows []dbCatalogRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]CatalogItem, 0, len(rows))
	for _, r := range rows {
		out = append(out, rowToCatalogItem(r))
	}
	return out, nil
}

// UpsertItemInput configures creating or updating a Service Catalog item from the Admin Console.
type UpsertItemInput struct {
	Code              string
	Category          string
	SectionGroup      string
	IconKey           string
	Name              metadata.I18nText
	Description       metadata.I18nText
	Questions         []QuestionSpec
	WorkflowKey       string
	DefaultPriority   string
	SLAHint           metadata.I18nText
	SLAPolicyCode     string
	TriggerTargetType string
	VisibilityScope   string
	VisibleRoles      []string
	SortOrder         int
	SpawnIncident     bool
	Enabled           bool
}

// CreateItem creates a new configurable Service Catalog item.
func (s *Service) CreateItem(ctx context.Context, in UpsertItemInput, nowUTC time.Time) (*CatalogItem, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.Name.ZhCN) == "" {
		return nil, fmt.Errorf("catalog item zh-CN name is required")
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	norm := normalizeUpsertInput(in)
	id := s.db.NextID()
	if norm.Code == "" {
		norm.Code = fmt.Sprintf("CAT_%d", id%100000)
	}

	nameB, _ := json.Marshal(norm.Name)
	descB, _ := json.Marshal(norm.Description)
	qsB, _ := json.Marshal(norm.Questions)
	slaB, _ := json.Marshal(norm.SLAHint)
	rolesB, _ := json.Marshal(norm.VisibleRoles)

	enInt := 0
	if norm.Enabled {
		enInt = 1
	}
	spInt := 0
	if norm.SpawnIncident {
		spInt = 1
	}

	qIns, aIns, err := s.db.Builder().
		Insert("srv_catalog_item").
		Columns(
			"id", "tenant_id", "code", "bundle_id", "category", "section_group", "icon_key",
			"name_json", "description_json", "questionnaire_json", "workflow_key", "default_priority",
			"sla_hint_json", "sla_policy_code", "trigger_target_type", "visibility_scope",
			"visible_roles_json", "sort_order", "spawn_incident", "enabled", "created_at_utc",
		).
		Values(
			id, tc.TenantID, norm.Code, "itsm.incident", norm.Category, norm.SectionGroup, norm.IconKey,
			string(nameB), string(descB), string(qsB), norm.WorkflowKey, norm.DefaultPriority,
			string(slaB), norm.SLAPolicyCode, norm.TriggerTargetType, norm.VisibilityScope,
			string(rolesB), norm.SortOrder, spInt, enInt, nowUTC,
		).ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(ctx, qIns, aIns...); err != nil {
		return nil, err
	}
	return s.GetItem(ctx, id)
}

// UpdateItem updates an existing Service Catalog item's metadata, fields (incl. richtext), workflow, icon, and visibility.
func (s *Service) UpdateItem(ctx context.Context, itemID int64, in UpsertItemInput) (*CatalogItem, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := s.GetItem(ctx, itemID); err != nil {
		return nil, err
	}
	norm := normalizeUpsertInput(in)
	nameB, _ := json.Marshal(norm.Name)
	descB, _ := json.Marshal(norm.Description)
	qsB, _ := json.Marshal(norm.Questions)
	slaB, _ := json.Marshal(norm.SLAHint)
	rolesB, _ := json.Marshal(norm.VisibleRoles)

	enInt := 0
	if norm.Enabled {
		enInt = 1
	}
	spInt := 0
	if norm.SpawnIncident {
		spInt = 1
	}

	qUpd, aUpd, err := s.db.Builder().
		Update("srv_catalog_item").
		Set("category", norm.Category).
		Set("section_group", norm.SectionGroup).
		Set("icon_key", norm.IconKey).
		Set("name_json", string(nameB)).
		Set("description_json", string(descB)).
		Set("questionnaire_json", string(qsB)).
		Set("workflow_key", norm.WorkflowKey).
		Set("default_priority", norm.DefaultPriority).
		Set("sla_hint_json", string(slaB)).
		Set("sla_policy_code", norm.SLAPolicyCode).
		Set("trigger_target_type", norm.TriggerTargetType).
		Set("visibility_scope", norm.VisibilityScope).
		Set("visible_roles_json", string(rolesB)).
		Set("sort_order", norm.SortOrder).
		Set("spawn_incident", spInt).
		Set("enabled", enInt).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": itemID}).ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
		return nil, err
	}
	return s.GetItem(ctx, itemID)
}

// DeleteItem removes a catalog item by ID.
func (s *Service) DeleteItem(ctx context.Context, itemID int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	q, a, _ := s.db.Builder().Delete("srv_catalog_item").Where(sq.Eq{"tenant_id": tc.TenantID, "id": itemID}).ToSql()
	return s.db.ExecTenant(ctx, q, a...)
}

func normalizeUpsertInput(in UpsertItemInput) UpsertItemInput {
	if in.Name.EnUS == "" {
		in.Name.EnUS = in.Name.ZhCN
	}
	if in.Description.ZhCN == "" {
		in.Description.ZhCN = in.Name.ZhCN
	}
	if in.Description.EnUS == "" {
		in.Description.EnUS = in.Description.ZhCN
	}
	if in.Category == "" {
		in.Category = "IT_SUPPORT"
	}
	if in.SectionGroup == "" {
		in.SectionGroup = "FAVORITE"
	}
	if in.IconKey == "" {
		in.IconKey = "laptop"
	}
	if in.DefaultPriority == "" {
		in.DefaultPriority = "P3"
	}
	if in.SLAHint.ZhCN == "" {
		in.SLAHint = metadata.I18nText{ZhCN: "预计履约：4 工作小时", EnUS: "Est. Fulfillment: 4 Work Hours"}
	}
	if in.VisibilityScope == "" {
		in.VisibilityScope = "ALL_USERS"
	}
	if len(in.VisibleRoles) == 0 {
		in.VisibleRoles = []string{"REQUESTER", "OPS_ENGINEER", "TENANT_ADMIN", "SUPER_ADMIN"}
	}
	if in.TriggerTargetType == "" {
		in.TriggerTargetType = "WORKFLOW_ONLY"
	}
	if in.TriggerTargetType == "WORKFLOW_AND_INCIDENT" {
		in.SpawnIncident = true
	}
	if in.Questions == nil {
		in.Questions = []QuestionSpec{}
	}
	if in.SortOrder <= 0 {
		in.SortOrder = 100
	}
	return in
}

// GetItem fetches a single catalog item by ID.
func (s *Service) GetItem(ctx context.Context, itemID int64) (*CatalogItem, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, a, _ := s.db.Builder().
		Select(catalogSelectCols()...).
		From("srv_catalog_item").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": itemID}).
		Limit(1).ToSql()
	var r dbCatalogRow
	if err := s.db.GetTenant(ctx, &r, q, a...); err != nil {
		return nil, fmt.Errorf("catalog item %d not found", itemID)
	}
	it := rowToCatalogItem(r)
	return &it, nil
}

// SubmitInput captures End User answers to a dynamic catalog questionnaire.
type SubmitInput struct {
	CatalogItemID   int64
	Title           string
	Priority        string
	PrimaryCIID     int64
	Answers         map[string]any
	RequesterUserID int64
	RequesterName   string
	OrgPath         string
	SiteRegion      string
}

// SubmitResult bundles the auto-enriched service request and live workflow instance.
type SubmitResult struct {
	Request          ServiceRequest           `json:"request"`
	WorkflowInstance *workflow.InstanceDetail `json:"workflowInstance,omitempty"`
}

// EvaluateShowWhen determines whether a conditional questionnaire field is visible for current answers.
func EvaluateShowWhen(rule *ShowWhenRule, answers map[string]any) bool {
	if rule == nil {
		return true
	}
	val, ok := answers[rule.Field]
	if !ok {
		return false
	}
	return fmt.Sprintf("%v", val) == fmt.Sprintf("%v", rule.Equals)
}

func (s *Service) loadLookupMaps(ctx context.Context, tenantID int64) (map[int64]dbUserMini, map[int64]dbGroupMini) {
	users := make(map[int64]dbUserMini)
	groups := make(map[int64]dbGroupMini)
	qU, aU, _ := s.db.Builder().Select("id", "username", "email", "display_name_json", "org_unit_id", "site_id").From("iam_user").Where(sq.Eq{"tenant_id": tenantID}).ToSql()
	var uRows []dbUserMini
	if s.db.SelectTenant(ctx, &uRows, qU, aU...) == nil {
		for _, u := range uRows {
			users[u.ID] = u
		}
	}
	qG, aG, _ := s.db.Builder().Select("id", "code", "name_json").From("core_support_group").Where(sq.Eq{"tenant_id": tenantID}).ToSql()
	var gRows []dbGroupMini
	if s.db.SelectTenant(ctx, &gRows, qG, aG...) == nil {
		for _, g := range gRows {
			groups[g.ID] = g
		}
	}
	return users, groups
}

func decodeMiniI18n(raw, fallback string) metadata.I18nText {
	var out metadata.I18nText
	_ = json.Unmarshal([]byte(raw), &out)
	if out.ZhCN == "" {
		out.ZhCN = fallback
	}
	if out.EnUS == "" {
		out.EnUS = fallback
	}
	return out
}

func autoRouteByCategory(category string) (assigneeID int64, sgID int64, routingRule string) {
	switch strings.ToUpper(strings.TrimSpace(category)) {
	case "NETWORK", "ASSET":
		return 1501, 1402, "Category[" + category + "] -> 华北基础架构支持组 (SG_NORTH_INFRA)"
	case "ACCESS":
		return 1501, 1401, "Category[ACCESS] -> 华东安全与二线支持组 (SG_EAST_L2)"
	default:
		return 1502, 1401, "Category[" + category + "] -> 华东二线应用支持组 (SG_EAST_L2)"
	}
}

// SubmitRequest validates visible required questionnaire fields, AUTO-ENRICHES requester profile,
// category IT routing & event-driven SLA clock, persists srv_request, optionally spawns linked Incident,
// and launches the bound immutable 7-node workflow.
func (s *Service) SubmitRequest(ctx context.Context, in SubmitInput, nowUTC time.Time) (*SubmitResult, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	item, err := s.GetItem(ctx, in.CatalogItemID)
	if err != nil {
		return nil, err
	}
	answers := in.Answers
	if answers == nil {
		answers = map[string]any{}
	}

	// Validate required visible dynamic questionnaire fields
	for _, qSpec := range item.Questions {
		if !EvaluateShowWhen(qSpec.ShowWhen, answers) {
			continue
		}
		if qSpec.Required {
			v, exists := answers[qSpec.Key]
			if !exists || strings.TrimSpace(fmt.Sprintf("%v", v)) == "" {
				return nil, fmt.Errorf("required questionnaire field %q (%s) is missing", qSpec.Key, qSpec.Label.ZhCN)
			}
		}
	}

	prio := strings.ToUpper(strings.TrimSpace(in.Priority))
	if prio != "P1" && prio != "P2" && prio != "P3" && prio != "P4" {
		if ap, ok := answers["urgency"].(string); ok && (ap == "P1" || ap == "P2" || ap == "P3" || ap == "P4") {
			prio = ap
		} else {
			prio = item.DefaultPriority
		}
	}
	if prio == "" {
		prio = "P3"
	}

	title := strings.TrimSpace(in.Title)
	if title == "" {
		title = item.Name.ZhCN
		if summary, ok := answers["summary"].(string); ok && strings.TrimSpace(summary) != "" {
			title = fmt.Sprintf("%s - %s", item.Name.ZhCN, strings.TrimSpace(summary))
		}
	}

	// 1. Auto-Enrich Requester Profile from IAM
	users, groups := s.loadLookupMaps(ctx, tc.TenantID)
	reqName := strings.TrimSpace(in.RequesterName)
	reqEmail := "employee@apexglobal.cn"
	reqPhone := "+86 138-0021-9000"
	if u, ok := users[in.RequesterUserID]; ok {
		dn := decodeMiniI18n(u.DisplayNameJSON, u.Username)
		reqName = dn.ZhCN
		if u.Email != "" {
			reqEmail = u.Email
		}
	}
	if reqName == "" {
		reqName = tc.ActorID
	}
	orgPath := strings.TrimSpace(in.OrgPath)
	if orgPath == "" {
		orgPath = "/1001/1201/1202/"
	}
	siteRegion := strings.TrimSpace(in.SiteRegion)
	if siteRegion == "" {
		siteRegion = "CN-EAST"
	}

	// 2. Auto-Enrich IT Routing (Support Group & Engineer) by Category
	assigneeID, sgID, routingRule := autoRouteByCategory(item.Category)

	reqID := s.db.NextID()
	reqNo := fmt.Sprintf("REQ-%s-%04d", nowUTC.Format("200601"), reqID%10000)

	// 3. Optionally spawn linked Incident
	var incidentID int64
	if (item.SpawnIncident || item.TriggerTargetType == "WORKFLOW_AND_INCIDENT") && s.incidentSvc != nil {
		ansPretty, _ := json.Marshal(answers)
		incDetail, incErr := s.incidentSvc.Create(ctx, incident.CreateInput{
			Title:           fmt.Sprintf("[%s] %s", reqNo, title),
			Description:     fmt.Sprintf("由最终用户自助服务门户「%s」提交并自动丰富生成。\n申请人：%s (%s)\n问卷内容：%s", item.Name.ZhCN, reqName, reqEmail, string(ansPretty)),
			Priority:        prio,
			RequesterUserID: in.RequesterUserID,
			AssigneeUserID:  assigneeID,
			SupportGroupID:  sgID,
			OrgPath:         orgPath,
			SiteRegion:      siteRegion,
			PrimaryCIID:     in.PrimaryCIID,
			CustomerName:    reqName,
			CustomerEmail:   reqEmail,
			CustomerPhone:   reqPhone,
			IncidentType:    "USER_SERVICE_REQUEST",
			ReportedSource:  "End-User DWP Portal",
			CustomFields: map[string]any{
				"catalog_code": item.Code,
				"request_no":   reqNo,
				"category":     item.Category,
				"answers":      answers,
			},
			ActorName: reqName,
		}, nowUTC)
		if incErr == nil && incDetail != nil {
			incidentID = incDetail.Incident.ID
		}
	}

	// 4. Start bound immutable 7-node workflow instance
	var wfDetail *workflow.InstanceDetail
	var wfInstID int64
	wfState := "COMPLETED"
	if s.wf != nil && strings.TrimSpace(item.WorkflowKey) != "" {
		wfCtx := map[string]any{
			"requestNo":     reqNo,
			"catalogCode":   item.Code,
			"category":      item.Category,
			"priority":      prio,
			"primaryCiId":   in.PrimaryCIID,
			"incidentId":    incidentID,
			"requesterName": reqName,
			"answers":       answers,
		}
		for k, v := range answers {
			wfCtx[k] = v
		}
		det, wfErr := s.wf.StartInstance(ctx, workflow.StartInput{
			DefKey:          item.WorkflowKey,
			EntityRef:       EntityRefServiceRequest,
			RecordID:        reqID,
			Title:           fmt.Sprintf("%s · %s", reqNo, title),
			Context:         wfCtx,
			InitiatorUserID: in.RequesterUserID,
			InitiatorName:   reqName,
		}, nowUTC)
		if wfErr != nil {
			return nil, fmt.Errorf("start catalog workflow %q: %w", item.WorkflowKey, wfErr)
		}
		wfDetail = det
		wfInstID = det.Instance.ID
		wfState = det.Instance.State
	}

	// 5. Start live event-driven SLA Tracker directly on the Service Request!
	var reqSLA *sla.Tracker
	matchedPolicy := item.SLAPolicyCode
	if s.slaEng != nil {
		if tr, sErr := s.slaEng.Start(ctx, EntityRefServiceRequest, reqID, sla.MatchContext{
			Priority:   prio,
			State:      "IN_PROGRESS",
			SiteRegion: siteRegion,
			EnvTier:    "PROD",
			BundleID:   "itsm.incident",
		}, nowUTC); sErr == nil && tr != nil {
			reqSLA = tr
			matchedPolicy = tr.PolicyCode
		}
	}

	reqState := "IN_PROGRESS"
	if wfState == workflow.InstanceCompleted && item.WorkflowKey != "" {
		reqState = "FULFILLED"
	}

	enrichedMeta := map[string]any{
		"autoRoutingRule":   routingRule,
		"matchedSlaPolicy":  matchedPolicy,
		"triggerTargetType": item.TriggerTargetType,
		"catalogCode":       item.Code,
		"workflowKey":       item.WorkflowKey,
		"requesterDept":     orgPath,
		"enrichedAtUtc":     nowUTC.Format(time.RFC3339),
	}
	ansBytes, _ := json.Marshal(answers)
	metaBytes, _ := json.Marshal(enrichedMeta)

	qIns, aIns, err := s.db.Builder().
		Insert("srv_request").
		Columns(
			"id", "tenant_id", "request_no", "catalog_item_id", "requester_user_id", "requester_name",
			"requester_email", "requester_phone", "requester_org_path", "requester_site_region",
			"category", "assignee_user_id", "support_group_id", "title", "state", "priority",
			"primary_ci_id", "answers_json", "resolution_note", "enriched_meta_json",
			"incident_id", "workflow_instance_id", "created_at_utc", "updated_at_utc",
		).
		Values(
			reqID, tc.TenantID, reqNo, item.ID, in.RequesterUserID, reqName,
			reqEmail, reqPhone, orgPath, siteRegion,
			item.Category, assigneeID, sgID, title, reqState, prio,
			in.PrimaryCIID, string(ansBytes), "", string(metaBytes),
			incidentID, wfInstID, nowUTC, nowUTC,
		).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(ctx, qIns, aIns...); err != nil {
		return nil, err
	}

	// Write initial public & internal enrichment activities
	_, _ = s.AddRequestActivity(ctx, reqID, reqName, "PUBLIC",
		fmt.Sprintf("通过自助服务门户提交服务请求 %s（服务目录：%s）。", reqNo, item.Name.ZhCN), nowUTC)
	_, _ = s.AddRequestActivity(ctx, reqID, "System-AutoEnrich", "INTERNAL",
		fmt.Sprintf("系统自动丰富完成：%s；自动匹配 SLA 策略：%s；关联流程实例：%d。", routingRule, matchedPolicy, wfInstID), nowUTC)

	assigneeName := metadata.I18nText{ZhCN: "未指派", EnUS: "Unassigned"}
	if u, ok := users[assigneeID]; ok {
		assigneeName = decodeMiniI18n(u.DisplayNameJSON, u.Username)
	}
	sgName := metadata.I18nText{ZhCN: "默认支持组", EnUS: "Default Support Group"}
	if g, ok := groups[sgID]; ok {
		sgName = decodeMiniI18n(g.NameJSON, g.Code)
	}

	return &SubmitResult{
		Request: ServiceRequest{
			ID: reqID, TenantID: tc.TenantID, RequestNo: reqNo,
			CatalogItemID: item.ID, CatalogItemName: item.Name, Category: item.Category,
			RequesterUserID: in.RequesterUserID, RequesterName: reqName,
			RequesterEmail: reqEmail, RequesterPhone: reqPhone,
			RequesterOrgPath: orgPath, RequesterSiteRegion: siteRegion,
			AssigneeUserID: assigneeID, AssigneeName: assigneeName,
			SupportGroupID: sgID, SupportGroupName: sgName,
			Title: title, State: reqState, Priority: prio, PrimaryCIID: in.PrimaryCIID,
			Answers: answers, EnrichedMeta: enrichedMeta,
			IncidentID: incidentID, WorkflowInstanceID: wfInstID, WorkflowState: wfState,
			SLA: reqSLA, CreatedAtUTC: nowUTC, UpdatedAtUTC: nowUTC,
		},
		WorkflowInstance: wfDetail,
	}, nil
}

// ListRequests lists service requests (strictly filtered by requesterUserID > 0 for End Users,
// or full enriched tenant queue for IT Engineers / Admins).
func (s *Service) ListRequests(ctx context.Context, requesterOnlyUserID int64) ([]ServiceRequest, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	items, _ := s.ListAllItemsAdmin(ctx)
	itemNames := make(map[int64]metadata.I18nText, len(items))
	for _, it := range items {
		itemNames[it.ID] = it.Name
	}

	wfStates := make(map[int64]string)
	if s.wf != nil {
		if insts, err := s.wf.ListInstances(ctx); err == nil {
			for _, ins := range insts {
				wfStates[ins.ID] = ins.State
			}
		}
	}
	users, groups := s.loadLookupMaps(ctx, tc.TenantID)

	qb := s.db.Builder().
		Select(requestSelectCols()...).
		From("srv_request").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("created_at_utc DESC, id DESC")
	if requesterOnlyUserID > 0 {
		qb = qb.Where(sq.Eq{"requester_user_id": requesterOnlyUserID})
	}
	q, a, _ := qb.ToSql()
	var rows []dbRequestRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]ServiceRequest, 0, len(rows))
	for _, r := range rows {
		out = append(out, s.rowToRequest(ctx, r, itemNames, wfStates, users, groups))
	}
	return out, nil
}

func (s *Service) rowToRequest(
	ctx context.Context,
	r dbRequestRow,
	itemNames map[int64]metadata.I18nText,
	wfStates map[int64]string,
	users map[int64]dbUserMini,
	groups map[int64]dbGroupMini,
) ServiceRequest {
	ans := map[string]any{}
	_ = json.Unmarshal([]byte(r.AnswersJSON), &ans)
	meta := map[string]any{}
	_ = json.Unmarshal([]byte(r.EnrichedMetaJSON), &meta)
	wSt := wfStates[r.WorkflowInstanceID]
	st := r.State
	if st == "IN_FULFILLMENT" {
		st = "IN_PROGRESS"
	}
	if wSt == workflow.InstanceCompleted && st != "CLOSED" {
		st = "FULFILLED"
	} else if wSt == workflow.InstanceRejected {
		st = "REJECTED"
	}
	assigneeName := metadata.I18nText{ZhCN: "未指派", EnUS: "Unassigned"}
	if u, ok := users[r.AssigneeUserID]; ok {
		assigneeName = decodeMiniI18n(u.DisplayNameJSON, u.Username)
	}
	sgName := metadata.I18nText{ZhCN: "默认支持组", EnUS: "Default Support Group"}
	if g, ok := groups[r.SupportGroupID]; ok {
		sgName = decodeMiniI18n(g.NameJSON, g.Code)
	}
	var tr *sla.Tracker
	if s.slaEng != nil {
		if t, err := s.slaEng.GetTracker(ctx, EntityRefServiceRequest, r.ID); err == nil {
			tr = t
		}
	}
	return ServiceRequest{
		ID: r.ID, TenantID: r.TenantID, RequestNo: r.RequestNo,
		CatalogItemID: r.CatalogItemID, CatalogItemName: itemNames[r.CatalogItemID],
		Category: r.Category, RequesterUserID: r.RequesterUserID,
		RequesterName: r.RequesterName, RequesterEmail: r.RequesterEmail,
		RequesterPhone: r.RequesterPhone, RequesterOrgPath: r.RequesterOrgPath,
		RequesterSiteRegion: r.RequesterSiteRegion,
		AssigneeUserID: r.AssigneeUserID, AssigneeName: assigneeName,
		SupportGroupID: r.SupportGroupID, SupportGroupName: sgName,
		Title: r.Title, State: st, Priority: r.Priority, PrimaryCIID: r.PrimaryCIID,
		Answers: ans, ResolutionNote: r.ResolutionNote, EnrichedMeta: meta,
		IncidentID: r.IncidentID, WorkflowInstanceID: r.WorkflowInstanceID, WorkflowState: wSt,
		SLA: tr, CreatedAtUTC: r.CreatedAtUTC.UTC(), UpdatedAtUTC: r.UpdatedAtUTC.UTC(),
	}
}

// GetRequestDetail returns the complete IT Engineer Fulfillment detail or End User self-service tracker detail.
func (s *Service) GetRequestDetail(ctx context.Context, requestID int64, includeInternal bool) (*RequestDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, a, _ := s.db.Builder().
		Select(requestSelectCols()...).
		From("srv_request").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": requestID}).
		Limit(1).ToSql()
	var r dbRequestRow
	if err := s.db.GetTenant(ctx, &r, q, a...); err != nil {
		return nil, fmt.Errorf("service request %d not found", requestID)
	}

	items, _ := s.ListAllItemsAdmin(ctx)
	itemNames := make(map[int64]metadata.I18nText, len(items))
	var matchedItem *CatalogItem
	for i := range items {
		itemNames[items[i].ID] = items[i].Name
		if items[i].ID == r.CatalogItemID {
			cp := items[i]
			matchedItem = &cp
		}
	}
	wfStates := map[int64]string{}
	var wfDetail *workflow.InstanceDetail
	if s.wf != nil && r.WorkflowInstanceID > 0 {
		if det, err := s.wf.GetInstanceDetail(ctx, r.WorkflowInstanceID); err == nil {
			wfDetail = det
			wfStates[r.WorkflowInstanceID] = det.Instance.State
		}
	}
	users, groups := s.loadLookupMaps(ctx, tc.TenantID)
	reqDTO := s.rowToRequest(ctx, r, itemNames, wfStates, users, groups)

	qbAct := s.db.Builder().
		Select("id", "tenant_id", "request_id", "actor_id", "actor_name", "visibility", "content", "created_at_utc").
		From("srv_request_activity").
		Where(sq.Eq{"tenant_id": tc.TenantID, "request_id": requestID}).
		OrderBy("created_at_utc DESC, id DESC")
	if !includeInternal {
		qbAct = qbAct.Where(sq.Eq{"visibility": "PUBLIC"})
	}
	qAct, aAct, _ := qbAct.ToSql()
	var actRows []dbReqActivityRow
	_ = s.db.SelectTenant(ctx, &actRows, qAct, aAct...)
	acts := make([]RequestActivity, 0, len(actRows))
	for _, ar := range actRows {
		acts = append(acts, RequestActivity{
			ID: ar.ID, RequestID: ar.RequestID, ActorID: ar.ActorID,
			ActorName: ar.ActorName, Visibility: ar.Visibility, Content: ar.Content,
			CreatedAtUTC: ar.CreatedAtUTC.UTC(),
		})
	}

	var triggers []sla.DelayTrigger
	if s.slaEng != nil {
		triggers, _ = s.slaEng.ListTriggers(ctx, EntityRefServiceRequest, requestID)
	}
	if triggers == nil {
		triggers = []sla.DelayTrigger{}
	}

	return &RequestDetail{
		Request:          reqDTO,
		CatalogItem:      matchedItem,
		Activities:       acts,
		Triggers:         triggers,
		WorkflowInstance: wfDetail,
	}, nil
}

// UpdateRequestITInput allows IT Engineers to manage request fulfillment state, assignee, priority, and resolution.
type UpdateRequestITInput struct {
	State          *string
	Priority       *string
	AssigneeUserID *int64
	SupportGroupID *int64
	ResolutionNote *string
	ActorName      string
}

// UpdateRequestIT applies IT Engineer fulfillment updates and triggers event-driven SLA transitions.
func (s *Service) UpdateRequestIT(ctx context.Context, requestID int64, in UpdateRequestITInput, nowUTC time.Time) (*RequestDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	cur, err := s.GetRequestDetail(ctx, requestID, true)
	if err != nil {
		return nil, err
	}

	state := cur.Request.State
	stateChanged := false
	if in.State != nil {
		ns := strings.ToUpper(strings.TrimSpace(*in.State))
		if ns != "" && ns != state {
			state = ns
			stateChanged = true
		}
	}
	prio := cur.Request.Priority
	prioChanged := false
	if in.Priority != nil {
		np := strings.ToUpper(strings.TrimSpace(*in.Priority))
		if (np == "P1" || np == "P2" || np == "P3" || np == "P4") && np != prio {
			prio = np
			prioChanged = true
		}
	}
	assigneeID := cur.Request.AssigneeUserID
	if in.AssigneeUserID != nil {
		assigneeID = *in.AssigneeUserID
	}
	sgID := cur.Request.SupportGroupID
	if in.SupportGroupID != nil {
		sgID = *in.SupportGroupID
	}
	resNote := cur.Request.ResolutionNote
	if in.ResolutionNote != nil {
		resNote = strings.TrimSpace(*in.ResolutionNote)
	}

	qUpd, aUpd, _ := s.db.Builder().
		Update("srv_request").
		Set("state", state).
		Set("priority", prio).
		Set("assignee_user_id", assigneeID).
		Set("support_group_id", sgID).
		Set("resolution_note", resNote).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": requestID}).ToSql()
	if err := s.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
		return nil, err
	}

	actor := in.ActorName
	if actor == "" {
		actor = tc.ActorID
	}
	if s.slaEng != nil {
		if prioChanged {
			_, _ = s.slaEng.RecalculateOnPolicyChange(ctx, EntityRefServiceRequest, requestID, sla.MatchContext{
				Priority: prio, State: state, SiteRegion: cur.Request.RequesterSiteRegion, EnvTier: "PROD", BundleID: "itsm.incident",
			}, nowUTC)
		}
		if stateChanged {
			switch state {
			case "PENDING":
				_, _ = s.slaEng.Pause(ctx, EntityRefServiceRequest, requestID, nowUTC)
			case "IN_PROGRESS":
				_, _ = s.slaEng.Resume(ctx, EntityRefServiceRequest, requestID, nowUTC)
			case "FULFILLED", "CLOSED":
				_, _ = s.slaEng.Complete(ctx, EntityRefServiceRequest, requestID, nowUTC)
			}
			_, _ = s.AddRequestActivity(ctx, requestID, actor, "PUBLIC",
				fmt.Sprintf("请求单状态更新：%s → %s", cur.Request.State, state), nowUTC)
		}
	}
	return s.GetRequestDetail(ctx, requestID, true)
}

// AddRequestActivity appends a PUBLIC reply (visible to End User) or INTERNAL work note (IT only).
func (s *Service) AddRequestActivity(ctx context.Context, requestID int64, actorName, visibility, content string, nowUTC time.Time) (*RequestActivity, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(content) == "" {
		return nil, fmt.Errorf("activity content is required")
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	vis := strings.ToUpper(strings.TrimSpace(visibility))
	if vis != "INTERNAL" {
		vis = "PUBLIC"
	}
	if actorName == "" {
		actorName = tc.ActorID
	}
	id := s.db.NextID()
	q, a, err := s.db.Builder().
		Insert("srv_request_activity").
		Columns("id", "tenant_id", "request_id", "actor_id", "actor_name", "visibility", "content", "created_at_utc").
		Values(id, tc.TenantID, requestID, tc.ActorID, actorName, vis, strings.TrimSpace(content), nowUTC).ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	return &RequestActivity{
		ID: id, RequestID: requestID, ActorID: tc.ActorID,
		ActorName: actorName, Visibility: vis, Content: strings.TrimSpace(content),
		CreatedAtUTC: nowUTC,
	}, nil
}
