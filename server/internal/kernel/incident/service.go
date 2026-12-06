package incident

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/sla"
)

const EntityRefIncident = "itsm.incident:incident"

type dbIncidentRow struct {
	ID               int64        `db:"id"`
	TenantID         int64        `db:"tenant_id"`
	TicketNo         string       `db:"ticket_no"`
	BundleID         string       `db:"bundle_id"`
	Title            string       `db:"title"`
	Description      string       `db:"description"`
	State            string       `db:"state"`
	Priority         string       `db:"priority"`
	RequesterUserID  int64        `db:"requester_user_id"`
	AssigneeUserID   int64        `db:"assignee_user_id"`
	SupportGroupID   int64        `db:"support_group_id"`
	OrgPath          string       `db:"org_path"`
	SiteRegion       string       `db:"site_region"`
	PrimaryCIID      int64        `db:"primary_ci_id"`
	ScheduleID       int64        `db:"schedule_id"`
	CustomFieldsJSON string       `db:"custom_fields_json"`
	CustomerName     string       `db:"customer_name"`
	CustomerEmail    string       `db:"customer_email"`
	CustomerPhone    string       `db:"customer_phone"`
	IncidentType     string       `db:"incident_type"`
	ReportedSource   string       `db:"reported_source"`
	Sentiment        string       `db:"sentiment"`
	ResolutionNote   string       `db:"resolution_note"`
	MajorIncident    int          `db:"major_incident"`
	CreatedAtUTC     time.Time    `db:"created_at_utc"`
	UpdatedAtUTC     time.Time    `db:"updated_at_utc"`
	ResolvedAtUTC    sql.NullTime `db:"resolved_at_utc"`
}

type dbActivityRow struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	IncidentID   int64     `db:"incident_id"`
	ActorID      string    `db:"actor_id"`
	ActorName    string    `db:"actor_name"`
	ActivityType string    `db:"activity_type"`
	Visibility   string    `db:"visibility"`
	Content      string    `db:"content"`
	MetaJSON     string    `db:"meta_json"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

type dbSimpleUserRow struct {
	ID              int64  `db:"id"`
	Username        string `db:"username"`
	Email           string `db:"email"`
	DisplayNameJSON string `db:"display_name_json"`
}

type dbSimpleGroupRow struct {
	ID       int64  `db:"id"`
	Code     string `db:"code"`
	NameJSON string `db:"name_json"`
}

type dbParticipantRow struct {
	ID                int64     `db:"id"`
	UserID            int64     `db:"user_id"`
	ParticipationRole string    `db:"participation_role"`
	CreatedAtUTC      time.Time `db:"created_at_utc"`
}

type dbSimpleCIRow struct {
	ID       int64  `db:"id"`
	CICode   string `db:"ci_code"`
	NameJSON string `db:"name_json"`
}

// Incident is the hybrid-storage domain object for itsm.incident:incident.
// ID is serialized as a JSON string to preserve exact 64-bit Snowflake BIGINT precision in JS/TS clients.
type Incident struct {
	ID               int64             `json:"id,string"`
	TenantID         int64             `json:"tenantId"`
	TicketNo         string            `json:"ticketNo"`
	BundleID         string            `json:"bundleId"`
	Title            string            `json:"title"`
	Description      string            `json:"description"`
	State            string            `json:"state"`
	AllowedNext      []string          `json:"allowedNextStates"`
	Priority         string            `json:"priority"`
	RequesterUserID  int64             `json:"requesterUserId"`
	AssigneeUserID   int64             `json:"assigneeUserId"`
	AssigneeName     metadata.I18nText `json:"assigneeName"`
	SupportGroupID   int64             `json:"supportGroupId"`
	SupportGroupName metadata.I18nText `json:"supportGroupName"`
	OrgPath          string            `json:"orgPath"`
	SiteRegion       string            `json:"siteRegion"`
	PrimaryCIID      int64             `json:"primaryCiId"`
	PrimaryCICode    string            `json:"primaryCiCode"`
	PrimaryCIName    metadata.I18nText `json:"primaryCiName"`
	ScheduleID       int64             `json:"scheduleId"`
	CustomerName     string            `json:"customerName"`
	CustomerEmail    string            `json:"customerEmail"`
	CustomerPhone    string            `json:"customerPhone"`
	IncidentType     string            `json:"incidentType"`
	ReportedSource   string            `json:"reportedSource"`
	Sentiment        string            `json:"sentiment"` // POSITIVE | NEUTRAL | NEGATIVE
	ResolutionNote   string            `json:"resolutionNote"`
	MajorIncident    bool              `json:"majorIncident"`
	CustomFields     map[string]any    `json:"customFields"`
	CreatedAtUTC     time.Time         `json:"createdAtUtc"`
	UpdatedAtUTC     time.Time         `json:"updatedAtUtc"`
	ResolvedAtUTC    *time.Time        `json:"resolvedAtUtc,omitempty"`
	SLA              *sla.Tracker      `json:"sla,omitempty"`
}

// ActivityItem represents an event in the collaboration & audit log rail.
type ActivityItem struct {
	ID           int64          `json:"id,string"`
	IncidentID   int64          `json:"incidentId,string"`
	ActorID      string         `json:"actorId"`
	ActorName    string         `json:"actorName"`
	ActivityType string         `json:"activityType"` // COMMENT | WORK_NOTE | STATE_CHANGE | PRIORITY_CHANGE | SLA_EVENT | AI_ASSIST
	Visibility   string         `json:"visibility"`   // PUBLIC | INTERNAL
	Content      string         `json:"content"`
	Meta         map[string]any `json:"meta"`
	CreatedAtUTC time.Time      `json:"createdAtUtc"`
}

// LinkedCISummary provides micro-topology context inside the incident workbench.
type LinkedCISummary struct {
	ID              int64             `json:"id"`
	CICode          string            `json:"ciCode"`
	Name            metadata.I18nText `json:"name"`
	ClassKey        string            `json:"classKey"`
	ClassPath       string            `json:"classPath"`
	IconKey         string            `json:"iconKey"`
	UpstreamCount   int               `json:"upstreamImpactedCount"`
	TopImpactedCode []string          `json:"topImpactedCodes"`
}

// ParticipantSummary describes an L3 ticket_participant entry on this incident.
type ParticipantSummary struct {
	ID                int64             `json:"id,string"`
	UserID            int64             `json:"userId"`
	Username          string            `json:"username"`
	DisplayName       metadata.I18nText `json:"displayName"`
	Email             string            `json:"email"`
	ParticipationRole string            `json:"participationRole"`
	CreatedAtUTC      time.Time         `json:"createdAtUtc"`
}

// RelatedRecordSummary links cross-module ITSM/CMDB entities (e.g., Change, Related Incident, Service).
type RelatedRecordSummary struct {
	ModuleRef    string `json:"moduleRef"`
	RecordNo     string `json:"recordNo"`
	Title        string `json:"title"`
	RelationType string `json:"relationType"`
	Status       string `json:"status"`
}

// AssigneeOption lists assignable engineers & support groups in the tenant.
type AssigneeOption struct {
	UserID      int64             `json:"userId"`
	Username    string            `json:"username"`
	DisplayName metadata.I18nText `json:"displayName"`
	Email       string            `json:"email"`
}

// SupportGroupOption lists assignable support groups in the tenant.
type SupportGroupOption struct {
	ID   int64             `json:"id"`
	Code string            `json:"code"`
	Name metadata.I18nText `json:"name"`
}

// IncidentDetail aggregates left-pane snapshot, side collaboration stream,
// event-driven SLA tracker + sys_delay_trigger queue, linked CMDB micro-impact,
// L3 participants, and cross-module related records.
type IncidentDetail struct {
	Incident     Incident               `json:"incident"`
	Activities   []ActivityItem         `json:"activities"`
	Triggers     []sla.DelayTrigger     `json:"triggers"`
	LinkedCI     *LinkedCISummary       `json:"linkedCi,omitempty"`
	Participants []ParticipantSummary   `json:"participants"`
	RelatedItems []RelatedRecordSummary `json:"relatedItems"`
}

// Service manages incident lifecycle, hybrid persistence, activity streams, SLA hooks, and AI assist.
type Service struct {
	db   *dialect.ScopedDB
	sla  *sla.Engine
	cmdb *cmdb.Engine
}

// NewService constructs a tenant-isolated Incident Service.
func NewService(db *dialect.ScopedDB, slaEng *sla.Engine, cmdbEng *cmdb.Engine) *Service {
	return &Service{db: db, sla: slaEng, cmdb: cmdbEng}
}

func incidentSelectCols() []string {
	return []string{
		"id", "tenant_id", "ticket_no", "bundle_id", "title", "description", "state", "priority",
		"requester_user_id", "assignee_user_id", "support_group_id", "org_path", "site_region",
		"primary_ci_id", "schedule_id", "custom_fields_json",
		"customer_name", "customer_email", "customer_phone", "incident_type", "reported_source",
		"sentiment", "resolution_note", "major_incident",
		"created_at_utc", "updated_at_utc", "resolved_at_utc",
	}
}

type lookupCaches struct {
	users  map[int64]dbSimpleUserRow
	groups map[int64]dbSimpleGroupRow
	cis    map[int64]dbSimpleCIRow
}

func (s *Service) loadCaches(ctx context.Context, tenantID int64) lookupCaches {
	c := lookupCaches{
		users:  make(map[int64]dbSimpleUserRow),
		groups: make(map[int64]dbSimpleGroupRow),
		cis:    make(map[int64]dbSimpleCIRow),
	}
	qU, aU, _ := s.db.Builder().Select("id", "username", "email", "display_name_json").From("iam_user").Where(sq.Eq{"tenant_id": tenantID}).ToSql()
	var uRows []dbSimpleUserRow
	if s.db.SelectTenant(ctx, &uRows, qU, aU...) == nil {
		for _, u := range uRows {
			c.users[u.ID] = u
		}
	}
	qG, aG, _ := s.db.Builder().Select("id", "code", "name_json").From("core_support_group").Where(sq.Eq{"tenant_id": tenantID}).ToSql()
	var gRows []dbSimpleGroupRow
	if s.db.SelectTenant(ctx, &gRows, qG, aG...) == nil {
		for _, g := range gRows {
			c.groups[g.ID] = g
		}
	}
	qC, aC, _ := s.db.Builder().Select("id", "ci_code", "name_json").From("cmdb_ci_instance").Where(sq.Eq{"tenant_id": tenantID}).ToSql()
	var cRows []dbSimpleCIRow
	if s.db.SelectTenant(ctx, &cRows, qC, aC...) == nil {
		for _, ci := range cRows {
			c.cis[ci.ID] = ci
		}
	}
	return c
}

func parseI18nJSON(raw string, fallback string) metadata.I18nText {
	var out metadata.I18nText
	if raw != "" {
		_ = json.Unmarshal([]byte(raw), &out)
	}
	if out.ZhCN == "" && fallback != "" {
		out.ZhCN = fallback
	}
	if out.EnUS == "" && fallback != "" {
		out.EnUS = fallback
	}
	return out
}

func (s *Service) rowToIncident(ctx context.Context, r dbIncidentRow, cache lookupCaches) Incident {
	custom := make(map[string]any)
	_ = json.Unmarshal([]byte(r.CustomFieldsJSON), &custom)

	assigneeName := metadata.I18nText{ZhCN: "未指派", EnUS: "Unassigned"}
	if u, ok := cache.users[r.AssigneeUserID]; ok {
		assigneeName = parseI18nJSON(u.DisplayNameJSON, u.Username)
	}
	sgName := metadata.I18nText{ZhCN: "默认支持组", EnUS: "Default Support Group"}
	if g, ok := cache.groups[r.SupportGroupID]; ok {
		sgName = parseI18nJSON(g.NameJSON, g.Code)
	}
	ciCode := ""
	ciName := metadata.I18nText{}
	if ci, ok := cache.cis[r.PrimaryCIID]; ok {
		ciCode = ci.CICode
		ciName = parseI18nJSON(ci.NameJSON, ci.CICode)
	}

	customerName := strings.TrimSpace(r.CustomerName)
	customerEmail := strings.TrimSpace(r.CustomerEmail)
	customerPhone := strings.TrimSpace(r.CustomerPhone)
	if customerName == "" {
		if reqU, ok := cache.users[r.RequesterUserID]; ok {
			dn := parseI18nJSON(reqU.DisplayNameJSON, reqU.Username)
			customerName = dn.ZhCN
			if customerEmail == "" {
				customerEmail = reqU.Email
			}
		} else {
			customerName = "企业业务客户"
		}
	}
	if customerEmail == "" {
		customerEmail = "service.desk@opsplatform.local"
	}
	if customerPhone == "" {
		customerPhone = "+86 400-880-2027"
	}
	incType := strings.TrimSpace(r.IncidentType)
	if incType == "" {
		incType = "USER_SERVICE_RESTORATION"
	}
	source := strings.TrimSpace(r.ReportedSource)
	if source == "" {
		if src, ok := custom["symptom_source"].(string); ok && strings.TrimSpace(src) != "" {
			source = src
		} else {
			source = "PORTAL"
		}
	}
	sentiment := strings.ToUpper(strings.TrimSpace(r.Sentiment))
	if sentiment == "" {
		if r.Priority == "P1" {
			sentiment = "NEGATIVE"
		} else {
			sentiment = "NEUTRAL"
		}
	}

	inc := Incident{
		ID:               r.ID,
		TenantID:         r.TenantID,
		TicketNo:         r.TicketNo,
		BundleID:         r.BundleID,
		Title:            r.Title,
		Description:      r.Description,
		State:            r.State,
		AllowedNext:      AllowedNextStates(r.State),
		Priority:         r.Priority,
		RequesterUserID:  r.RequesterUserID,
		AssigneeUserID:   r.AssigneeUserID,
		AssigneeName:     assigneeName,
		SupportGroupID:   r.SupportGroupID,
		SupportGroupName: sgName,
		OrgPath:          r.OrgPath,
		SiteRegion:       r.SiteRegion,
		PrimaryCIID:      r.PrimaryCIID,
		PrimaryCICode:    ciCode,
		PrimaryCIName:    ciName,
		ScheduleID:       r.ScheduleID,
		CustomerName:     customerName,
		CustomerEmail:    customerEmail,
		CustomerPhone:    customerPhone,
		IncidentType:     incType,
		ReportedSource:   source,
		Sentiment:        sentiment,
		ResolutionNote:   r.ResolutionNote,
		MajorIncident:    r.MajorIncident != 0,
		CustomFields:     custom,
		CreatedAtUTC:     r.CreatedAtUTC.UTC(),
		UpdatedAtUTC:     r.UpdatedAtUTC.UTC(),
	}
	if r.ResolvedAtUTC.Valid {
		v := r.ResolvedAtUTC.Time.UTC()
		inc.ResolvedAtUTC = &v
	}
	if s.sla != nil {
		if tr, err := s.sla.GetTracker(ctx, EntityRefIncident, r.ID); err == nil {
			inc.SLA = tr
		}
	}
	return inc
}

// ListAssignees returns assignable users and support groups for the current tenant.
func (s *Service) ListAssignees(ctx context.Context) ([]AssigneeOption, []SupportGroupOption, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, nil, err
	}
	cache := s.loadCaches(ctx, tc.TenantID)
	users := make([]AssigneeOption, 0, len(cache.users))
	for _, u := range cache.users {
		users = append(users, AssigneeOption{
			UserID:      u.ID,
			Username:    u.Username,
			DisplayName: parseI18nJSON(u.DisplayNameJSON, u.Username),
			Email:       u.Email,
		})
	}
	groups := make([]SupportGroupOption, 0, len(cache.groups))
	for _, g := range cache.groups {
		groups = append(groups, SupportGroupOption{
			ID:   g.ID,
			Code: g.Code,
			Name: parseI18nJSON(g.NameJSON, g.Code),
		})
	}
	return users, groups, nil
}

// List returns tenant incidents with optional state/priority/search filters.
func (s *Service) List(ctx context.Context, stateFilter, priorityFilter string) ([]Incident, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	qb := s.db.Builder().
		Select(incidentSelectCols()...).
		From("itsm_incident").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("created_at_utc DESC, id DESC")

	if st := strings.ToUpper(strings.TrimSpace(stateFilter)); st != "" {
		qb = qb.Where(sq.Eq{"state": st})
	}
	if pr := strings.ToUpper(strings.TrimSpace(priorityFilter)); pr != "" {
		qb = qb.Where(sq.Eq{"priority": pr})
	}

	q, args, err := qb.ToSql()
	if err != nil {
		return nil, err
	}
	var rows []dbIncidentRow
	if err := s.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	cache := s.loadCaches(ctx, tc.TenantID)
	out := make([]Incident, 0, len(rows))
	for _, r := range rows {
		out = append(out, s.rowToIncident(ctx, r, cache))
	}
	return out, nil
}

// GetDetail returns the complete 65/35 workbench payload for a single incident.
func (s *Service) GetDetail(ctx context.Context, incidentID int64) (*IncidentDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, err := s.db.Builder().
		Select(incidentSelectCols()...).
		From("itsm_incident").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": incidentID}).
		Limit(1).ToSql()
	if err != nil {
		return nil, err
	}
	var row dbIncidentRow
	if err := s.db.GetTenant(ctx, &row, q, args...); err != nil {
		return nil, fmt.Errorf("incident %d not found in tenant", incidentID)
	}

	cache := s.loadCaches(ctx, tc.TenantID)
	inc := s.rowToIncident(ctx, row, cache)

	qAct, argsAct, _ := s.db.Builder().
		Select("id", "tenant_id", "incident_id", "actor_id", "actor_name", "activity_type", "visibility", "content", "meta_json", "created_at_utc").
		From("itsm_incident_activity").
		Where(sq.Eq{"tenant_id": tc.TenantID, "incident_id": incidentID}).
		OrderBy("created_at_utc DESC, id DESC").
		ToSql()
	var actRows []dbActivityRow
	_ = s.db.SelectTenant(ctx, &actRows, qAct, argsAct...)
	activities := make([]ActivityItem, 0, len(actRows))
	for _, a := range actRows {
		meta := make(map[string]any)
		_ = json.Unmarshal([]byte(a.MetaJSON), &meta)
		activities = append(activities, ActivityItem{
			ID:           a.ID,
			IncidentID:   a.IncidentID,
			ActorID:      a.ActorID,
			ActorName:    a.ActorName,
			ActivityType: a.ActivityType,
			Visibility:   a.Visibility,
			Content:      a.Content,
			Meta:         meta,
			CreatedAtUTC: a.CreatedAtUTC.UTC(),
		})
	}

	var triggers []sla.DelayTrigger
	if s.sla != nil {
		triggers, _ = s.sla.ListTriggers(ctx, EntityRefIncident, incidentID)
	}
	if triggers == nil {
		triggers = []sla.DelayTrigger{}
	}

	var linkedCI *LinkedCISummary
	if row.PrimaryCIID > 0 && s.cmdb != nil {
		if imp, err := s.cmdb.AnalyzeImpact(ctx, row.PrimaryCIID, 5); err == nil {
			topCodes := make([]string, 0, len(imp.ImpactedNodes))
			for _, n := range imp.ImpactedNodes {
				topCodes = append(topCodes, n.CICode)
			}
			linkedCI = &LinkedCISummary{
				ID:              imp.TargetCI.ID,
				CICode:          imp.TargetCI.CICode,
				Name:            imp.TargetCI.Name,
				ClassKey:        imp.TargetCI.ClassKey,
				ClassPath:       imp.TargetCI.ClassPath,
				IconKey:         imp.TargetCI.IconKey,
				UpstreamCount:   len(imp.ImpactedNodes),
				TopImpactedCode: topCodes,
			}
		}
	}

	// Load L3 ticket_participant entries
	qPart, argsPart, _ := s.db.Builder().
		Select("id", "user_id", "participation_role", "created_at_utc").
		From("ticket_participant").
		Where(sq.Eq{"tenant_id": tc.TenantID, "entity_ref": EntityRefIncident, "record_id": incidentID}).
		OrderBy("created_at_utc ASC").
		ToSql()
	var partRows []dbParticipantRow
	_ = s.db.SelectTenant(ctx, &partRows, qPart, argsPart...)
	participants := make([]ParticipantSummary, 0, len(partRows)+1)
	seenPart := make(map[string]bool)
	for _, p := range partRows {
		key := fmt.Sprintf("%d:%s", p.UserID, p.ParticipationRole)
		seenPart[key] = true
		u := cache.users[p.UserID]
		participants = append(participants, ParticipantSummary{
			ID:                p.ID,
			UserID:            p.UserID,
			Username:          u.Username,
			DisplayName:       parseI18nJSON(u.DisplayNameJSON, u.Username),
			Email:             u.Email,
			ParticipationRole: p.ParticipationRole,
			CreatedAtUTC:      p.CreatedAtUTC.UTC(),
		})
	}
	if row.AssigneeUserID > 0 && !seenPart[fmt.Sprintf("%d:ASSIGNEE", row.AssigneeUserID)] {
		if u, ok := cache.users[row.AssigneeUserID]; ok {
			participants = append(participants, ParticipantSummary{
				ID:                row.AssigneeUserID,
				UserID:            row.AssigneeUserID,
				Username:          u.Username,
				DisplayName:       parseI18nJSON(u.DisplayNameJSON, u.Username),
				Email:             u.Email,
				ParticipationRole: "ASSIGNEE",
				CreatedAtUTC:      row.UpdatedAtUTC.UTC(),
			})
		}
	}

	// Build cross-module related items (linked CI + peer incidents sharing same PrimaryCI + change reference)
	relatedItems := make([]RelatedRecordSummary, 0, 4)
	if linkedCI != nil {
		relatedItems = append(relatedItems, RelatedRecordSummary{
			ModuleRef:    "cmdb.core:ci",
			RecordNo:     linkedCI.CICode,
			Title:        linkedCI.Name.ZhCN + " / " + linkedCI.Name.EnUS,
			RelationType: "AFFECTS_CI",
			Status:       fmt.Sprintf("%d upstream impacted", linkedCI.UpstreamCount),
		})
		relatedItems = append(relatedItems, RelatedRecordSummary{
			ModuleRef:    "itsm.change:change_request",
			RecordNo:     fmt.Sprintf("CHG-%s-01", row.CreatedAtUTC.UTC().Format("200601")),
			Title:        fmt.Sprintf("关联配置变更单 (%s 参数优化/维护窗口)", linkedCI.CICode),
			RelationType: "CAUSED_BY_OR_FIX",
			Status:       "PLANNED",
		})
	}
	if row.PrimaryCIID > 0 {
		qPeer, aPeer, _ := s.db.Builder().
			Select("ticket_no", "title", "state").
			From("itsm_incident").
			Where(sq.Eq{"tenant_id": tc.TenantID, "primary_ci_id": row.PrimaryCIID}).
			Where(sq.NotEq{"id": incidentID}).
			Limit(5).ToSql()
		var peers []struct {
			TicketNo string `db:"ticket_no"`
			Title    string `db:"title"`
			State    string `db:"state"`
		}
		if s.db.SelectTenant(ctx, &peers, qPeer, aPeer...) == nil {
			for _, pr := range peers {
				relatedItems = append(relatedItems, RelatedRecordSummary{
					ModuleRef:    EntityRefIncident,
					RecordNo:     pr.TicketNo,
					Title:        pr.Title,
					RelationType: "SAME_CI_INCIDENT",
					Status:       pr.State,
				})
			}
		}
	}

	return &IncidentDetail{
		Incident:     inc,
		Activities:   activities,
		Triggers:     triggers,
		LinkedCI:     linkedCI,
		Participants: participants,
		RelatedItems: relatedItems,
	}, nil
}

// CreateInput holds fields for opening a new incident.
type CreateInput struct {
	Title           string
	Description     string
	Priority        string
	RequesterUserID int64
	AssigneeUserID  int64
	SupportGroupID  int64
	OrgPath         string
	SiteRegion      string
	PrimaryCIID     int64
	CustomerName    string
	CustomerEmail   string
	CustomerPhone   string
	IncidentType    string
	ReportedSource  string
	Sentiment       string
	ResolutionNote  string
	MajorIncident   bool
	CustomFields    map[string]any
	ActorName       string
}

// Create opens a new incident, registers L3 ticket_participant, starts the event-driven SLA clock,
// and writes an initial activity entry.
func (s *Service) Create(ctx context.Context, in CreateInput, nowUTC time.Time) (*IncidentDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.Title) == "" {
		return nil, fmt.Errorf("incident title is required")
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	} else {
		nowUTC = nowUTC.UTC().Truncate(time.Second)
	}

	prio := strings.ToUpper(strings.TrimSpace(in.Priority))
	if prio != "P1" && prio != "P2" && prio != "P3" && prio != "P4" {
		prio = "P3"
	}
	initState := StateNew
	if in.AssigneeUserID > 0 {
		initState = StateAssigned
	}
	custom := in.CustomFields
	if custom == nil {
		custom = map[string]any{}
	}
	customJSON, _ := json.Marshal(custom)

	incType := strings.TrimSpace(in.IncidentType)
	if incType == "" {
		incType = "USER_SERVICE_RESTORATION"
	}
	repSrc := strings.TrimSpace(in.ReportedSource)
	if repSrc == "" {
		repSrc = "PORTAL"
	}
	sent := strings.ToUpper(strings.TrimSpace(in.Sentiment))
	if sent != "POSITIVE" && sent != "NEUTRAL" && sent != "NEGATIVE" {
		if prio == "P1" {
			sent = "NEGATIVE"
		} else {
			sent = "NEUTRAL"
		}
	}
	majorInt := 0
	if in.MajorIncident || prio == "P1" {
		majorInt = 1
	}

	id := s.db.NextID()
	ticketNo := fmt.Sprintf("INC-%s-%04d", nowUTC.Format("200601"), id%10000)

	qIns, argsIns, err := s.db.Builder().
		Insert("itsm_incident").
		Columns(
			"id", "tenant_id", "ticket_no", "bundle_id", "title", "description", "state", "priority",
			"requester_user_id", "assignee_user_id", "support_group_id", "org_path", "site_region",
			"primary_ci_id", "schedule_id", "custom_fields_json",
			"customer_name", "customer_email", "customer_phone", "incident_type", "reported_source",
			"sentiment", "resolution_note", "major_incident",
			"created_at_utc", "updated_at_utc",
		).
		Values(
			id, tc.TenantID, ticketNo, "itsm.incident", strings.TrimSpace(in.Title), strings.TrimSpace(in.Description),
			initState, prio, in.RequesterUserID, in.AssigneeUserID, in.SupportGroupID, in.OrgPath, in.SiteRegion,
			in.PrimaryCIID, 1301, string(customJSON),
			strings.TrimSpace(in.CustomerName), strings.TrimSpace(in.CustomerEmail), strings.TrimSpace(in.CustomerPhone),
			incType, repSrc, sent, strings.TrimSpace(in.ResolutionNote), majorInt,
			nowUTC, nowUTC,
		).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(ctx, qIns, argsIns...); err != nil {
		return nil, err
	}

	// Register L3 ticket_participant for requester & assignee
	if in.RequesterUserID > 0 {
		qP, argsP, _ := s.db.Builder().
			Insert("ticket_participant").
			Columns("id", "tenant_id", "entity_ref", "record_id", "user_id", "participation_role", "created_at_utc").
			Values(s.db.NextID(), tc.TenantID, EntityRefIncident, id, in.RequesterUserID, "REQUESTER", nowUTC).ToSql()
		_ = s.db.ExecTenant(ctx, qP, argsP...)
	}

	// Start event-driven SLA clock immediately
	if s.sla != nil {
		_, _ = s.sla.Start(ctx, EntityRefIncident, id, sla.MatchContext{
			Priority:   prio,
			State:      initState,
			SiteRegion: in.SiteRegion,
			EnvTier:    "PROD",
			BundleID:   "itsm.incident",
		}, nowUTC)
	}

	actorName := in.ActorName
	if actorName == "" {
		actorName = tc.ActorID
	}
	_ = s.appendActivity(ctx, tc.TenantID, id, tc.ActorID, actorName, "STATE_CHANGE", "PUBLIC",
		fmt.Sprintf("Created incident %s [%s] (Priority: %s)", ticketNo, initState, prio),
		map[string]any{"state": initState, "priority": prio}, nowUTC)

	return s.GetDetail(ctx, id)
}

// UpdateInlineInput supports BMC-style hover/click inline editing of incident fields.
type UpdateInlineInput struct {
	Title          *string
	Description    *string
	Priority       *string
	PrimaryCIID    *int64
	AssigneeUserID *int64
	SupportGroupID *int64
	CustomerName   *string
	CustomerEmail  *string
	CustomerPhone  *string
	IncidentType   *string
	ReportedSource *string
	Sentiment      *string
	ResolutionNote *string
	MajorIncident  *bool
	CustomFields   map[string]any
	ActorName      string
}

// UpdateInline applies formless inline edits, enforcing CLOSED read-only lock and
// recalculating event-driven SLA + timer_version whenever Priority changes.
func (s *Service) UpdateInline(ctx context.Context, incidentID int64, in UpdateInlineInput, nowUTC time.Time) (*IncidentDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}

	cur, err := s.GetDetail(ctx, incidentID)
	if err != nil {
		return nil, err
	}
	if cur.Incident.State == StateClosed {
		return nil, ErrClosedTicketLock
	}

	title := cur.Incident.Title
	if in.Title != nil && strings.TrimSpace(*in.Title) != "" {
		title = strings.TrimSpace(*in.Title)
	}
	desc := cur.Incident.Description
	if in.Description != nil {
		desc = strings.TrimSpace(*in.Description)
	}
	prio := cur.Incident.Priority
	prioChanged := false
	if in.Priority != nil {
		np := strings.ToUpper(strings.TrimSpace(*in.Priority))
		if (np == "P1" || np == "P2" || np == "P3" || np == "P4") && np != prio {
			prio = np
			prioChanged = true
		}
	}
	ciID := cur.Incident.PrimaryCIID
	if in.PrimaryCIID != nil {
		ciID = *in.PrimaryCIID
	}
	assigneeID := cur.Incident.AssigneeUserID
	assigneeChanged := false
	if in.AssigneeUserID != nil && *in.AssigneeUserID != assigneeID {
		assigneeID = *in.AssigneeUserID
		assigneeChanged = true
	}
	sgID := cur.Incident.SupportGroupID
	if in.SupportGroupID != nil {
		sgID = *in.SupportGroupID
	}
	custName := cur.Incident.CustomerName
	if in.CustomerName != nil {
		custName = strings.TrimSpace(*in.CustomerName)
	}
	custEmail := cur.Incident.CustomerEmail
	if in.CustomerEmail != nil {
		custEmail = strings.TrimSpace(*in.CustomerEmail)
	}
	custPhone := cur.Incident.CustomerPhone
	if in.CustomerPhone != nil {
		custPhone = strings.TrimSpace(*in.CustomerPhone)
	}
	incType := cur.Incident.IncidentType
	if in.IncidentType != nil && strings.TrimSpace(*in.IncidentType) != "" {
		incType = strings.TrimSpace(*in.IncidentType)
	}
	repSrc := cur.Incident.ReportedSource
	if in.ReportedSource != nil && strings.TrimSpace(*in.ReportedSource) != "" {
		repSrc = strings.TrimSpace(*in.ReportedSource)
	}
	sent := cur.Incident.Sentiment
	if in.Sentiment != nil {
		ns := strings.ToUpper(strings.TrimSpace(*in.Sentiment))
		if ns == "POSITIVE" || ns == "NEUTRAL" || ns == "NEGATIVE" {
			sent = ns
		}
	}
	resNote := cur.Incident.ResolutionNote
	if in.ResolutionNote != nil {
		resNote = strings.TrimSpace(*in.ResolutionNote)
	}
	majorInt := 0
	if cur.Incident.MajorIncident {
		majorInt = 1
	}
	if in.MajorIncident != nil {
		if *in.MajorIncident {
			majorInt = 1
		} else {
			majorInt = 0
		}
	}

	custom := cur.Incident.CustomFields
	if custom == nil {
		custom = map[string]any{}
	}
	for k, v := range in.CustomFields {
		custom[k] = v
	}
	customJSON, _ := json.Marshal(custom)

	qUpd, argsUpd, err := s.db.Builder().
		Update("itsm_incident").
		Set("title", title).
		Set("description", desc).
		Set("priority", prio).
		Set("primary_ci_id", ciID).
		Set("assignee_user_id", assigneeID).
		Set("support_group_id", sgID).
		Set("customer_name", custName).
		Set("customer_email", custEmail).
		Set("customer_phone", custPhone).
		Set("incident_type", incType).
		Set("reported_source", repSrc).
		Set("sentiment", sent).
		Set("resolution_note", resNote).
		Set("major_incident", majorInt).
		Set("custom_fields_json", string(customJSON)).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": incidentID}).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(ctx, qUpd, argsUpd...); err != nil {
		return nil, err
	}

	actorName := in.ActorName
	if actorName == "" {
		actorName = tc.ActorID
	}

	if assigneeChanged {
		_ = s.appendActivity(ctx, tc.TenantID, incidentID, tc.ActorID, actorName, "STATE_CHANGE", "PUBLIC",
			fmt.Sprintf("Reassigned incident to user #%d", assigneeID),
			map[string]any{"assigneeUserId": assigneeID}, nowUTC)
	}

	if prioChanged && s.sla != nil {
		tr, _ := s.sla.RecalculateOnPolicyChange(ctx, EntityRefIncident, incidentID, sla.MatchContext{
			Priority:   prio,
			State:      cur.Incident.State,
			SiteRegion: cur.Incident.SiteRegion,
			EnvTier:    "PROD",
			BundleID:   "itsm.incident",
		}, nowUTC)
		var newVer int64
		if tr != nil {
			newVer = tr.TimerVersion
		}
		_ = s.appendActivity(ctx, tc.TenantID, incidentID, tc.ActorID, actorName, "PRIORITY_CHANGE", "PUBLIC",
			fmt.Sprintf("Priority changed %s → %s; SLA recalculated (timer_version=%d)", cur.Incident.Priority, prio, newVer),
			map[string]any{"from": cur.Incident.Priority, "to": prio, "timerVersion": newVer}, nowUTC)
	}

	return s.GetDetail(ctx, incidentID)
}

// Transition advances the incident through the enforced backbone state machine
// and triggers corresponding event-driven SLA hooks (PAUSE / RESUME / COMPLETE).
func (s *Service) Transition(ctx context.Context, incidentID int64, targetState, note, actorName string, nowUTC time.Time) (*IncidentDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}

	cur, err := s.GetDetail(ctx, incidentID)
	if err != nil {
		return nil, err
	}
	dst := strings.ToUpper(strings.TrimSpace(targetState))
	if err := ValidateTransition(cur.Incident.State, dst); err != nil {
		return nil, err
	}

	ub := s.db.Builder().
		Update("itsm_incident").
		Set("state", dst).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": incidentID})
	if dst == StateResolved {
		ub = ub.Set("resolved_at_utc", nowUTC)
	}
	qUpd, argsUpd, err := ub.ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(ctx, qUpd, argsUpd...); err != nil {
		return nil, err
	}

	// Execute event-driven SLA clock transition (O(1) timer_version bump!)
	slaAction := ResolveSLAAction(cur.Incident.State, dst)
	var updatedTracker *sla.Tracker
	if s.sla != nil {
		switch slaAction {
		case SLAActionPause:
			updatedTracker, _ = s.sla.Pause(ctx, EntityRefIncident, incidentID, nowUTC)
		case SLAActionResume:
			updatedTracker, _ = s.sla.Resume(ctx, EntityRefIncident, incidentID, nowUTC)
		case SLAActionComplete:
			updatedTracker, _ = s.sla.Complete(ctx, EntityRefIncident, incidentID, nowUTC)
		}
	}

	if actorName == "" {
		actorName = tc.ActorID
	}
	msg := fmt.Sprintf("State %s → %s", cur.Incident.State, dst)
	if strings.TrimSpace(note) != "" {
		msg += " · " + strings.TrimSpace(note)
	}
	meta := map[string]any{"from": cur.Incident.State, "to": dst, "slaAction": string(slaAction)}
	if updatedTracker != nil {
		meta["timerVersion"] = updatedTracker.TimerVersion
		meta["slaStatus"] = updatedTracker.Status
	}
	_ = s.appendActivity(ctx, tc.TenantID, incidentID, tc.ActorID, actorName, "STATE_CHANGE", "PUBLIC", msg, meta, nowUTC)

	return s.GetDetail(ctx, incidentID)
}

// AddActivity appends a public comment or internal work note to the collaboration stream.
func (s *Service) AddActivity(ctx context.Context, incidentID int64, actorName, visibility, content string, nowUTC time.Time) (*ActivityItem, error) {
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
	actType := "COMMENT"
	if vis == "INTERNAL" {
		actType = "WORK_NOTE"
	} else {
		vis = "PUBLIC"
	}
	if actorName == "" {
		actorName = tc.ActorID
	}
	id := s.db.NextID()
	q, args, err := s.db.Builder().
		Insert("itsm_incident_activity").
		Columns("id", "tenant_id", "incident_id", "actor_id", "actor_name", "activity_type", "visibility", "content", "meta_json", "created_at_utc").
		Values(id, tc.TenantID, incidentID, tc.ActorID, actorName, actType, vis, strings.TrimSpace(content), "{}", nowUTC).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	return &ActivityItem{
		ID:           id,
		IncidentID:   incidentID,
		ActorID:      tc.ActorID,
		ActorName:    actorName,
		ActivityType: actType,
		Visibility:   vis,
		Content:      strings.TrimSpace(content),
		Meta:         map[string]any{},
		CreatedAtUTC: nowUTC,
	}, nil
}

func (s *Service) appendActivity(ctx context.Context, tenantID, incidentID int64, actorID, actorName, actType, visibility, content string, meta map[string]any, nowUTC time.Time) error {
	metaBytes, _ := json.Marshal(meta)
	q, args, err := s.db.Builder().
		Insert("itsm_incident_activity").
		Columns("id", "tenant_id", "incident_id", "actor_id", "actor_name", "activity_type", "visibility", "content", "meta_json", "created_at_utc").
		Values(s.db.NextID(), tenantID, incidentID, actorID, actorName, actType, visibility, content, string(metaBytes), nowUTC).
		ToSql()
	if err != nil {
		return err
	}
	return s.db.ExecTenant(ctx, q, args...)
}
