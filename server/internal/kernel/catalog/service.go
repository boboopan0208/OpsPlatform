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
	"ops-platform/server/internal/kernel/workflow"
)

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

// QuestionSpec defines one field in a BMC DWPC-style dynamic service questionnaire.
type QuestionSpec struct {
	Key          string            `json:"key"`
	Type         string            `json:"type"` // text | textarea | select | number | boolean | ci_picker
	Label        metadata.I18nText `json:"label"`
	Placeholder  metadata.I18nText `json:"placeholder,omitempty"`
	Required     bool              `json:"required"`
	DefaultValue any               `json:"defaultValue,omitempty"`
	Options      []QuestionOption  `json:"options,omitempty"`
	ShowWhen     *ShowWhenRule     `json:"showWhen,omitempty"`
}

// CatalogItem mirrors srv_catalog_item (DWPC bilingual service card + dynamic questionnaire).
type CatalogItem struct {
	ID              int64             `json:"id,string"`
	TenantID        int64             `json:"tenantId"`
	Code            string            `json:"code"`
	BundleID        string            `json:"bundleId"`
	Category        string            `json:"category"`
	IconKey         string            `json:"iconKey"`
	Name            metadata.I18nText `json:"name"`
	Description     metadata.I18nText `json:"description"`
	Questions       []QuestionSpec    `json:"questions"`
	WorkflowKey     string            `json:"workflowKey"`
	DefaultPriority string            `json:"defaultPriority"`
	SLAHint         metadata.I18nText `json:"slaHint"`
	SpawnIncident   bool              `json:"spawnIncident"`
	Enabled         bool              `json:"enabled"`
	CreatedAtUTC    time.Time         `json:"createdAtUtc"`
}

// ServiceRequest mirrors srv_request (submitted questionnaire linked to incident + workflow instance).
type ServiceRequest struct {
	ID                 int64          `json:"id,string"`
	TenantID           int64          `json:"tenantId"`
	RequestNo          string         `json:"requestNo"`
	CatalogItemID      int64          `json:"catalogItemId,string"`
	CatalogItemName    metadata.I18nText `json:"catalogItemName"`
	RequesterUserID    int64          `json:"requesterUserId"`
	RequesterName      string         `json:"requesterName"`
	Title              string         `json:"title"`
	State              string         `json:"state"`
	Priority           string         `json:"priority"`
	PrimaryCIID        int64          `json:"primaryCiId"`
	Answers            map[string]any `json:"answers"`
	IncidentID         int64          `json:"incidentId,string"`
	WorkflowInstanceID int64          `json:"workflowInstanceId,string"`
	WorkflowState      string         `json:"workflowState"`
	CreatedAtUTC       time.Time      `json:"createdAtUtc"`
	UpdatedAtUTC       time.Time      `json:"updatedAtUtc"`
}

type dbCatalogRow struct {
	ID                int64     `db:"id"`
	TenantID          int64     `db:"tenant_id"`
	Code              string    `db:"code"`
	BundleID          string    `db:"bundle_id"`
	Category          string    `db:"category"`
	IconKey           string    `db:"icon_key"`
	NameJSON          string    `db:"name_json"`
	DescriptionJSON   string    `db:"description_json"`
	QuestionnaireJSON string    `db:"questionnaire_json"`
	WorkflowKey       string    `db:"workflow_key"`
	DefaultPriority   string    `db:"default_priority"`
	SLAHintJSON       string    `db:"sla_hint_json"`
	SpawnIncident     int       `db:"spawn_incident"`
	Enabled           int       `db:"enabled"`
	CreatedAtUTC      time.Time `db:"created_at_utc"`
}

type dbRequestRow struct {
	ID                 int64     `db:"id"`
	TenantID           int64     `db:"tenant_id"`
	RequestNo          string    `db:"request_no"`
	CatalogItemID      int64     `db:"catalog_item_id"`
	RequesterUserID    int64     `db:"requester_user_id"`
	RequesterName      string    `db:"requester_name"`
	Title              string    `db:"title"`
	State              string    `db:"state"`
	Priority           string    `db:"priority"`
	PrimaryCIID        int64     `db:"primary_ci_id"`
	AnswersJSON        string    `db:"answers_json"`
	IncidentID         int64     `db:"incident_id"`
	WorkflowInstanceID int64     `db:"workflow_instance_id"`
	CreatedAtUTC       time.Time `db:"created_at_utc"`
	UpdatedAtUTC       time.Time `db:"updated_at_utc"`
}

// Service manages the DWPC-style bilingual service catalog, conditional questionnaire validation,
// and end-to-end submission into Incident + Workflow Engine.
type Service struct {
	db          *dialect.ScopedDB
	wf          *workflow.Engine
	incidentSvc *incident.Service
}

// NewService constructs a tenant-isolated Service Catalog Service.
func NewService(db *dialect.ScopedDB, wf *workflow.Engine, incSvc *incident.Service) *Service {
	return &Service{db: db, wf: wf, incidentSvc: incSvc}
}

func rowToCatalogItem(r dbCatalogRow) CatalogItem {
	var name, desc, slaHint metadata.I18nText
	var qs []QuestionSpec
	_ = json.Unmarshal([]byte(r.NameJSON), &name)
	_ = json.Unmarshal([]byte(r.DescriptionJSON), &desc)
	_ = json.Unmarshal([]byte(r.SLAHintJSON), &slaHint)
	_ = json.Unmarshal([]byte(r.QuestionnaireJSON), &qs)
	if qs == nil {
		qs = []QuestionSpec{}
	}
	return CatalogItem{
		ID: r.ID, TenantID: r.TenantID, Code: r.Code, BundleID: r.BundleID,
		Category: r.Category, IconKey: r.IconKey, Name: name, Description: desc,
		Questions: qs, WorkflowKey: r.WorkflowKey, DefaultPriority: r.DefaultPriority,
		SLAHint: slaHint, SpawnIncident: r.SpawnIncident != 0, Enabled: r.Enabled != 0,
		CreatedAtUTC: r.CreatedAtUTC.UTC(),
	}
}

// ListItems returns enabled catalog items in the current tenant (optionally filtered by category).
func (s *Service) ListItems(ctx context.Context, category string) ([]CatalogItem, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	qb := s.db.Builder().
		Select("id", "tenant_id", "code", "bundle_id", "category", "icon_key", "name_json", "description_json", "questionnaire_json", "workflow_key", "default_priority", "sla_hint_json", "spawn_incident", "enabled", "created_at_utc").
		From("srv_catalog_item").
		Where(sq.Eq{"tenant_id": tc.TenantID, "enabled": 1}).
		OrderBy("id ASC")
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
		out = append(out, rowToCatalogItem(r))
	}
	return out, nil
}

// GetItem fetches a single catalog item by ID.
func (s *Service) GetItem(ctx context.Context, itemID int64) (*CatalogItem, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, a, _ := s.db.Builder().
		Select("id", "tenant_id", "code", "bundle_id", "category", "icon_key", "name_json", "description_json", "questionnaire_json", "workflow_key", "default_priority", "sla_hint_json", "spawn_incident", "enabled", "created_at_utc").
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

// SubmitInput captures user answers to a dynamic catalog questionnaire.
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

// SubmitResult bundles the created service request, optional linked incident, and live workflow instance.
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

// SubmitRequest validates visible required questionnaire fields, creates srv_request,
// optionally spawns a linked Incident with SLA clock, and starts the bound immutable workflow.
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

	reqName := strings.TrimSpace(in.RequesterName)
	if reqName == "" {
		reqName = tc.ActorID
	}

	reqID := s.db.NextID()
	reqNo := fmt.Sprintf("REQ-%s-%04d", nowUTC.Format("200601"), reqID%10000)

	// 1. Optionally spawn linked Incident + SLA tracker
	var incidentID int64
	if item.SpawnIncident && s.incidentSvc != nil {
		ansPretty, _ := json.Marshal(answers)
		incDetail, incErr := s.incidentSvc.Create(ctx, incident.CreateInput{
			Title:           fmt.Sprintf("[%s] %s", reqNo, title),
			Description:     fmt.Sprintf("由服务商城「%s」动态问卷提交生成。\n问卷参数：%s", item.Name.ZhCN, string(ansPretty)),
			Priority:        prio,
			RequesterUserID: in.RequesterUserID,
			AssigneeUserID:  1502,
			SupportGroupID:  1401,
			OrgPath:         in.OrgPath,
			SiteRegion:      in.SiteRegion,
			PrimaryCIID:     in.PrimaryCIID,
			CustomerName:    reqName,
			IncidentType:    "USER_SERVICE_REQUEST",
			ReportedSource:  "DWPC Service Catalog",
			CustomFields: map[string]any{
				"catalog_code": item.Code,
				"request_no":   reqNo,
				"answers":      answers,
			},
			ActorName: reqName,
		}, nowUTC)
		if incErr == nil && incDetail != nil {
			incidentID = incDetail.Incident.ID
		}
	}

	// 2. Start bound immutable 7-node workflow instance
	var wfDetail *workflow.InstanceDetail
	var wfInstID int64
	wfState := "COMPLETED"
	if s.wf != nil && strings.TrimSpace(item.WorkflowKey) != "" {
		wfCtx := map[string]any{
			"requestNo":   reqNo,
			"catalogCode": item.Code,
			"priority":    prio,
			"primaryCiId": in.PrimaryCIID,
			"incidentId":  incidentID,
			"answers":     answers,
		}
		for k, v := range answers {
			wfCtx[k] = v
		}
		det, wfErr := s.wf.StartInstance(ctx, workflow.StartInput{
			DefKey:          item.WorkflowKey,
			EntityRef:       "itsm.incident:service_request",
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

	reqState := "IN_FULFILLMENT"
	if wfState == workflow.InstanceCompleted {
		reqState = "COMPLETED"
	}

	ansBytes, _ := json.Marshal(answers)
	qIns, aIns, err := s.db.Builder().
		Insert("srv_request").
		Columns("id", "tenant_id", "request_no", "catalog_item_id", "requester_user_id", "requester_name", "title", "state", "priority", "primary_ci_id", "answers_json", "incident_id", "workflow_instance_id", "created_at_utc", "updated_at_utc").
		Values(reqID, tc.TenantID, reqNo, item.ID, in.RequesterUserID, reqName, title, reqState, prio, in.PrimaryCIID, string(ansBytes), incidentID, wfInstID, nowUTC, nowUTC).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := s.db.ExecTenant(ctx, qIns, aIns...); err != nil {
		return nil, err
	}

	return &SubmitResult{
		Request: ServiceRequest{
			ID:                 reqID,
			TenantID:           tc.TenantID,
			RequestNo:          reqNo,
			CatalogItemID:      item.ID,
			CatalogItemName:    item.Name,
			RequesterUserID:    in.RequesterUserID,
			RequesterName:      reqName,
			Title:              title,
			State:              reqState,
			Priority:           prio,
			PrimaryCIID:        in.PrimaryCIID,
			Answers:            answers,
			IncidentID:         incidentID,
			WorkflowInstanceID: wfInstID,
			WorkflowState:      wfState,
			CreatedAtUTC:       nowUTC,
			UpdatedAtUTC:       nowUTC,
		},
		WorkflowInstance: wfDetail,
	}, nil
}

// ListRequests lists service requests submitted in the active tenant, enriched with live workflow state.
func (s *Service) ListRequests(ctx context.Context) ([]ServiceRequest, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	items, _ := s.ListItems(ctx, "")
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

	q, a, _ := s.db.Builder().
		Select("id", "tenant_id", "request_no", "catalog_item_id", "requester_user_id", "requester_name", "title", "state", "priority", "primary_ci_id", "answers_json", "incident_id", "workflow_instance_id", "created_at_utc", "updated_at_utc").
		From("srv_request").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("created_at_utc DESC, id DESC").ToSql()
	var rows []dbRequestRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]ServiceRequest, 0, len(rows))
	for _, r := range rows {
		ans := map[string]any{}
		_ = json.Unmarshal([]byte(r.AnswersJSON), &ans)
		wSt := wfStates[r.WorkflowInstanceID]
		st := r.State
		if wSt == workflow.InstanceCompleted {
			st = "COMPLETED"
		} else if wSt == workflow.InstanceRejected {
			st = "REJECTED"
		}
		out = append(out, ServiceRequest{
			ID: r.ID, TenantID: r.TenantID, RequestNo: r.RequestNo,
			CatalogItemID: r.CatalogItemID, CatalogItemName: itemNames[r.CatalogItemID],
			RequesterUserID: r.RequesterUserID, RequesterName: r.RequesterName,
			Title: r.Title, State: st, Priority: r.Priority, PrimaryCIID: r.PrimaryCIID,
			Answers: ans, IncidentID: r.IncidentID, WorkflowInstanceID: r.WorkflowInstanceID,
			WorkflowState: wSt, CreatedAtUTC: r.CreatedAtUTC.UTC(), UpdatedAtUTC: r.UpdatedAtUTC.UTC(),
		})
	}
	return out, nil
}
