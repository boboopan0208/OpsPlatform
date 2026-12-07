package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"ops-platform/server/internal/kernel/ai"
	"ops-platform/server/internal/kernel/auth"
	"ops-platform/server/internal/kernel/governance"
	"ops-platform/server/internal/kernel/incident"
	"ops-platform/server/internal/kernel/license"
	"ops-platform/server/internal/kernel/sla"
)

type BundleReloadOutput struct {
	Body struct {
		ReloadCount   int    `json:"reloadCount"`
		TotalBundles  int    `json:"totalBundles"`
		LastReloadUTC string `json:"lastReloadUtc"`
	}
}

type ListIncidentsInput struct {
	Authorization string `header:"Authorization"`
	State         string `query:"state" doc:"Optional incident state filter"`
	Priority      string `query:"priority" doc:"Optional priority filter (P1-P4)"`
}

type ListIncidentsOutput struct {
	Body struct {
		TenantID      int64               `json:"tenantId"`
		Total         int                 `json:"total"`
		Items         []incident.Incident `json:"items"`
		ServerTimeUTC string              `json:"serverTimeUtc"`
	}
}

type ListAssigneesOutput struct {
	Body struct {
		Users         []incident.AssigneeOption     `json:"users"`
		SupportGroups []incident.SupportGroupOption `json:"supportGroups"`
	}
}

type GetIncidentInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type IncidentDetailOutput struct {
	Body struct {
		Detail        incident.IncidentDetail `json:"detail"`
		ServerTimeUTC string                  `json:"serverTimeUtc"`
	}
}

type CreateIncidentInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		Title          string         `json:"title" required:"true"`
		Description    string         `json:"description,omitempty"`
		Priority       string         `json:"priority,omitempty"`
		PrimaryCIID    int64          `json:"primaryCiId,omitempty"`
		AssigneeUserID int64          `json:"assigneeUserId,omitempty"`
		SupportGroupID int64          `json:"supportGroupId,omitempty"`
		CustomerName   string         `json:"customerName,omitempty"`
		CustomerEmail  string         `json:"customerEmail,omitempty"`
		CustomerPhone  string         `json:"customerPhone,omitempty"`
		IncidentType   string         `json:"incidentType,omitempty"`
		ReportedSource string         `json:"reportedSource,omitempty"`
		Sentiment      string         `json:"sentiment,omitempty"`
		ResolutionNote string         `json:"resolutionNote,omitempty"`
		MajorIncident  bool           `json:"majorIncident,omitempty"`
		CustomFields   map[string]any `json:"customFields,omitempty"`
	}
}

type UpdateIncidentInlineInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Title          *string        `json:"title,omitempty"`
		Description    *string        `json:"description,omitempty"`
		Priority       *string        `json:"priority,omitempty"`
		PrimaryCIID    *int64         `json:"primaryCiId,omitempty"`
		AssigneeUserID *int64         `json:"assigneeUserId,omitempty"`
		SupportGroupID *int64         `json:"supportGroupId,omitempty"`
		CustomerName   *string        `json:"customerName,omitempty"`
		CustomerEmail  *string        `json:"customerEmail,omitempty"`
		CustomerPhone  *string        `json:"customerPhone,omitempty"`
		IncidentType   *string        `json:"incidentType,omitempty"`
		ReportedSource *string        `json:"reportedSource,omitempty"`
		Sentiment      *string        `json:"sentiment,omitempty"`
		ResolutionNote *string        `json:"resolutionNote,omitempty"`
		MajorIncident  *bool          `json:"majorIncident,omitempty"`
		CustomFields   map[string]any `json:"customFields,omitempty"`
	}
}

type TransitionIncidentInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		TargetState string `json:"targetState" required:"true"`
		Note        string `json:"note,omitempty"`
	}
}

type AddIncidentActivityInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Visibility string `json:"visibility,omitempty" doc:"PUBLIC or INTERNAL"`
		Content    string `json:"content" required:"true"`
	}
}

type AddIncidentActivityOutput struct {
	Body struct {
		Activity incident.ActivityItem `json:"activity"`
	}
}

type IncidentAIAssistInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Action string `json:"action" required:"true" doc:"SUMMARIZE | POLISH | ASK"`
		Field  string `json:"field,omitempty" doc:"title | description | resolutionNote (for POLISH)"`
		Text   string `json:"text,omitempty" doc:"Current field text or user question"`
		Locale string `json:"locale,omitempty" doc:"zh-CN or en-US"`
	}
}

type IncidentAIAssistOutput struct {
	Body struct {
		Result incident.AIAssistResult `json:"result"`
	}
}

type DispatchSLATriggersInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		SimulateAdvanceMinutes int64 `json:"simulateAdvanceMinutes,omitempty" doc:"Optional minutes to advance virtual clock for M3 SLA trigger verification"`
	}
}

type DispatchSLATriggersOutput struct {
	Body struct {
		Summary       sla.DispatchSummary `json:"summary"`
		ServerTimeUTC string              `json:"serverTimeUtc"`
	}
}

// --- Super Admin & Application License DTOs ---

type LicenseStatusOutput struct {
	Body struct {
		Status license.StatusSummary `json:"status"`
	}
}

type AdminLicensesListOutput struct {
	Body struct {
		Status   license.StatusSummary `json:"status"`
		Licenses []license.Record      `json:"licenses"`
	}
}

type AdminGenerateLicenseInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		CustomerOrg  string `json:"customerOrg" required:"true"`
		Edition      string `json:"edition,omitempty" doc:"STANDARD | ENTERPRISE | XINCHUANG"`
		MaxEngineers int    `json:"maxEngineers" required:"true" doc:"Licensed operations engineer seat limit"`
		ValidDays    int    `json:"validDays,omitempty" doc:"Validity duration in days (supports negative days for expiry testing)"`
		ExpiresAtUTC string `json:"expiresAtUtc,omitempty" doc:"Optional explicit expiry timestamp (RFC3339)"`
		SalesContact string `json:"salesContact,omitempty"`
		Notes        string `json:"notes,omitempty"`
	}
}

type AdminGenerateLicenseOutput struct {
	Body struct {
		License license.Record        `json:"license"`
		Status  license.StatusSummary `json:"status"`
	}
}

type AdminActivateLicenseInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		LicenseKey string `json:"licenseKey" required:"true"`
	}
}

type AdminRevokeLicenseInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

func hasSuperAdminRole(claims *auth.AuthClaims) bool {
	if claims == nil {
		return false
	}
	for _, r := range claims.Roles {
		if strings.EqualFold(strings.TrimSpace(r), "SUPER_ADMIN") {
			return true
		}
	}
	return false
}

func (s *Server) registerM3Routes() {
	// 1. Dynamic Bundle Hot-Reload
	huma.Register(s.api, huma.Operation{
		OperationID: "reload-system-bundles",
		Method:      http.MethodPost,
		Path:        "/api/v1/system/bundles/reload",
		Summary:     "Hot-reload and re-validate declarative application bundles atomically",
		Tags:        []string{"System"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*BundleReloadOutput, error) {
		if _, _, err := s.authenticateBearer(ctx, input.Authorization); err != nil {
			return nil, err
		}
		items, err := s.registry.Reload()
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		cnt, lastAt := s.registry.Stats()
		out := &BundleReloadOutput{}
		out.Body.ReloadCount = cnt
		out.Body.TotalBundles = len(items)
		out.Body.LastReloadUTC = lastAt.UTC().Format(time.RFC3339)
		return out, nil
	})

	// 2. List Incidents
	huma.Register(s.api, huma.Operation{
		OperationID: "list-incidents",
		Method:      http.MethodGet,
		Path:        "/api/v1/incidents",
		Summary:     "List tenant incidents with customer info, assignee, CMDB CI, and live event-driven SLA status",
		Tags:        []string{"Incident & SLA"},
	}, func(ctx context.Context, input *ListIncidentsInput) (*ListIncidentsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "incident", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		items, err := s.incidentSvc.List(tctx, input.State, input.Priority)
		if err != nil {
			return nil, huma.Error500InternalServerError("list incidents failed", err)
		}
		out := &ListIncidentsOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.Total = len(items)
		out.Body.Items = items
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 2b. List Assignable Engineers & Support Groups
	huma.Register(s.api, huma.Operation{
		OperationID: "list-incident-assignees",
		Method:      http.MethodGet,
		Path:        "/api/v1/incidents/assignees",
		Summary:     "List assignable engineers and support groups in the active tenant",
		Tags:        []string{"Incident & SLA"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListAssigneesOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "incident", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		users, groups, err := s.incidentSvc.ListAssignees(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("list assignees failed", err)
		}
		out := &ListAssigneesOutput{}
		out.Body.Users = users
		out.Body.SupportGroups = groups
		return out, nil
	})

	// 3. Get Incident 65/35 Detail
	huma.Register(s.api, huma.Operation{
		OperationID: "get-incident-detail",
		Method:      http.MethodGet,
		Path:        "/api/v1/incidents/{id}",
		Summary:     "Get full incident detail, customer card, SLA progress & triggers, CMDB impact, L3 participants, and activity stream",
		Tags:        []string{"Incident & SLA"},
	}, func(ctx context.Context, input *GetIncidentInput) (*IncidentDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "incident", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		detail, err := s.incidentSvc.GetDetail(tctx, input.ID)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &IncidentDetailOutput{}
		out.Body.Detail = *detail
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 4. Create Incident (starts event-driven SLA immediately)
	huma.Register(s.api, huma.Operation{
		OperationID: "create-incident",
		Method:      http.MethodPost,
		Path:        "/api/v1/incidents",
		Summary:     "Create an incident, register L3 participant, and start event-driven SLA tracker",
		Tags:        []string{"Incident & SLA"},
	}, func(ctx context.Context, input *CreateIncidentInput) (*IncidentDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "incident", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		assigneeID := input.Body.AssigneeUserID
		if assigneeID == 0 {
			assigneeID = claims.UserID
		}
		detail, err := s.incidentSvc.Create(tctx, incident.CreateInput{
			Title:           input.Body.Title,
			Description:     input.Body.Description,
			Priority:        input.Body.Priority,
			RequesterUserID: claims.UserID,
			AssigneeUserID:  assigneeID,
			SupportGroupID:  input.Body.SupportGroupID,
			OrgPath:         claims.OrgPath,
			SiteRegion:      claims.SiteRegion,
			PrimaryCIID:     input.Body.PrimaryCIID,
			CustomerName:    input.Body.CustomerName,
			CustomerEmail:   input.Body.CustomerEmail,
			CustomerPhone:   input.Body.CustomerPhone,
			IncidentType:    input.Body.IncidentType,
			ReportedSource:  input.Body.ReportedSource,
			Sentiment:       input.Body.Sentiment,
			ResolutionNote:  input.Body.ResolutionNote,
			MajorIncident:   input.Body.MajorIncident,
			CustomFields:    input.Body.CustomFields,
			ActorName:       claims.Username,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil {
			_ = s.govSvc.RecordFieldDiffs(tctx, "incident", strconv.FormatInt(detail.Incident.ID, 10), detail.Incident.TicketNo, claims.UserID, claims.Username, "CREATE", []governance.FieldChange{
				{FieldKey: "title", FieldLabel: "事件标题", NewValue: fmt.Sprintf("%s（优先级 %s）", detail.Incident.Title, detail.Incident.Priority)},
			}, time.Now().UTC())
		}
		out := &IncidentDetailOutput{}
		out.Body.Detail = *detail
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 5. Inline Formless Update (priority change triggers O(1) timer_version SLA recalculation)
	huma.Register(s.api, huma.Operation{
		OperationID: "update-incident-inline",
		Method:      http.MethodPatch,
		Path:        "/api/v1/incidents/{id}",
		Summary:     "Formless inline edit of incident fields; priority change automatically recalculates SLA",
		Tags:        []string{"Incident & SLA"},
	}, func(ctx context.Context, input *UpdateIncidentInlineInput) (*IncidentDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "incident", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		beforeDetail, _ := s.incidentSvc.GetDetail(tctx, input.ID)
		detail, err := s.incidentSvc.UpdateInline(tctx, input.ID, incident.UpdateInlineInput{
			Title:          input.Body.Title,
			Description:    input.Body.Description,
			Priority:       input.Body.Priority,
			PrimaryCIID:    input.Body.PrimaryCIID,
			AssigneeUserID: input.Body.AssigneeUserID,
			SupportGroupID: input.Body.SupportGroupID,
			CustomerName:   input.Body.CustomerName,
			CustomerEmail:  input.Body.CustomerEmail,
			CustomerPhone:  input.Body.CustomerPhone,
			IncidentType:   input.Body.IncidentType,
			ReportedSource: input.Body.ReportedSource,
			Sentiment:      input.Body.Sentiment,
			ResolutionNote: input.Body.ResolutionNote,
			MajorIncident:  input.Body.MajorIncident,
			CustomFields:   input.Body.CustomFields,
			ActorName:      claims.Username,
		}, time.Now().UTC())
		if err != nil {
			if errors.Is(err, incident.ErrClosedTicketLock) {
				return nil, huma.Error409Conflict(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil && beforeDetail != nil {
			b, a := beforeDetail.Incident, detail.Incident
			diffs := []governance.FieldChange{
				{FieldKey: "title", FieldLabel: "事件标题", OldValue: b.Title, NewValue: a.Title},
				{FieldKey: "description", FieldLabel: "故障描述", OldValue: b.Description, NewValue: a.Description},
				{FieldKey: "priority", FieldLabel: "优先级", OldValue: b.Priority, NewValue: a.Priority},
				{FieldKey: "assignee", FieldLabel: "责任处理人", OldValue: b.AssigneeName.ZhCN, NewValue: a.AssigneeName.ZhCN},
				{FieldKey: "customerName", FieldLabel: "报障客户", OldValue: b.CustomerName, NewValue: a.CustomerName},
				{FieldKey: "customerEmail", FieldLabel: "客户邮箱", OldValue: b.CustomerEmail, NewValue: a.CustomerEmail},
				{FieldKey: "customerPhone", FieldLabel: "联系电话", OldValue: b.CustomerPhone, NewValue: a.CustomerPhone},
				{FieldKey: "incidentType", FieldLabel: "事件分类", OldValue: b.IncidentType, NewValue: a.IncidentType},
				{FieldKey: "reportedSource", FieldLabel: "报告来源", OldValue: b.ReportedSource, NewValue: a.ReportedSource},
				{FieldKey: "sentiment", FieldLabel: "客户情感", OldValue: b.Sentiment, NewValue: a.Sentiment},
				{FieldKey: "resolutionNote", FieldLabel: "解决方案说明", OldValue: b.ResolutionNote, NewValue: a.ResolutionNote},
				{FieldKey: "primaryCiCode", FieldLabel: "关联主 CI", OldValue: b.PrimaryCICode, NewValue: a.PrimaryCICode},
			}
			for _, cf := range []struct {
				key   string
				label string
			}{
				{"operational_category", "运营分类"},
				{"product_category", "产品分类"},
				{"serviceName", "影响服务"},
			} {
				ov, nv := "", ""
				if v, ok := b.CustomFields[cf.key]; ok && v != nil {
					ov = fmt.Sprintf("%v", v)
				}
				if v, ok := a.CustomFields[cf.key]; ok && v != nil {
					nv = fmt.Sprintf("%v", v)
				}
				if ov != nv {
					diffs = append(diffs, governance.FieldChange{FieldKey: "custom." + cf.key, FieldLabel: cf.label, OldValue: ov, NewValue: nv})
				}
			}
			_ = s.govSvc.RecordFieldDiffs(tctx, "incident", strconv.FormatInt(a.ID, 10), a.TicketNo, claims.UserID, claims.Username, "UPDATE", diffs, time.Now().UTC())
		}
		out := &IncidentDetailOutput{}
		out.Body.Detail = *detail
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 6. State Machine Transition (drives SLA PAUSE / RESUME / COMPLETE)
	huma.Register(s.api, huma.Operation{
		OperationID: "transition-incident-state",
		Method:      http.MethodPost,
		Path:        "/api/v1/incidents/{id}/transition",
		Summary:     "Advance incident state machine and fire event-driven SLA PAUSE/RESUME/COMPLETE hooks",
		Tags:        []string{"Incident & SLA"},
	}, func(ctx context.Context, input *TransitionIncidentInput) (*IncidentDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "incident", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		beforeDetail, _ := s.incidentSvc.GetDetail(tctx, input.ID)
		detail, err := s.incidentSvc.Transition(tctx, input.ID, input.Body.TargetState, input.Body.Note, claims.Username, time.Now().UTC())
		if err != nil {
			if errors.Is(err, incident.ErrInvalidTransition) {
				return nil, huma.Error409Conflict(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil {
			oldSt := ""
			if beforeDetail != nil {
				oldSt = beforeDetail.Incident.State
			}
			_ = s.govSvc.RecordFieldDiffs(tctx, "incident", strconv.FormatInt(detail.Incident.ID, 10), detail.Incident.TicketNo, claims.UserID, claims.Username, "STATE_CHANGE", []governance.FieldChange{
				{FieldKey: "state", FieldLabel: "事件状态", OldValue: oldSt, NewValue: detail.Incident.State},
			}, time.Now().UTC())
		}
		out := &IncidentDetailOutput{}
		out.Body.Detail = *detail
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 7. Add Activity Comment / Internal Work Note
	huma.Register(s.api, huma.Operation{
		OperationID: "add-incident-activity",
		Method:      http.MethodPost,
		Path:        "/api/v1/incidents/{id}/activities",
		Summary:     "Append a public comment or internal work note to the incident collaboration stream",
		Tags:        []string{"Incident & SLA"},
	}, func(ctx context.Context, input *AddIncidentActivityInput) (*AddIncidentActivityOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "incident", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		act, err := s.incidentSvc.AddActivity(tctx, input.ID, claims.Username, input.Body.Visibility, input.Body.Content, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AddIncidentActivityOutput{}
		out.Body.Activity = *act
		return out, nil
	})

	// 8. Grounded Embedded AI Assist (Top Summary + Title/Description/Resolution Polish + Ask OpsAI)
	huma.Register(s.api, huma.Operation{
		OperationID: "incident-ai-assist",
		Method:      http.MethodPost,
		Path:        "/api/v1/incidents/{id}/ai-assist",
		Summary:     "Grounded AI incident summary, field polish (title/description/resolutionNote), and Ask OpsAI",
		Tags:        []string{"Incident & SLA"},
	}, func(ctx context.Context, input *IncidentAIAssistInput) (*IncidentAIAssistOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "incident", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		res, err := s.incidentSvc.AIAssist(tctx, input.ID, incident.AIAssistInput{
			Action: input.Body.Action,
			Field:  input.Body.Field,
			Text:   input.Body.Text,
			Locale: input.Body.Locale,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		if s.aiEngine != nil {
			_, _ = s.aiEngine.RecordTokenUsage(tctx, ai.RecordTokenUsageInput{
				ModelName:        "通义千问 Qwen-Plus (公网均衡)",
				Provider:         "QWEN",
				DeploymentType:   "PUBLIC",
				UserID:           claims.UserID,
				Username:         claims.Username,
				UserDisplayName:  claims.Username,
				ModuleKey:        "incidents",
				WorkflowKey:      "itsm.incident_triage",
				WorkflowName:     "事件单 AI 摘要与润色",
				RecordRef:        fmt.Sprintf("INC#%d", input.ID),
				Operation:        "INCIDENT_" + strings.ToUpper(strings.TrimSpace(input.Body.Action)),
				PromptTokens:     980 + len(input.Body.Text)*2,
				CompletionTokens: 320 + len(res.ResultText),
				LatencyMS:        340,
				Status:           "SUCCESS",
			})
		}
		out := &IncidentAIAssistOutput{}
		out.Body.Result = *res
		return out, nil
	})

	// 9. Non-Polling SLA sys_delay_trigger Dispatcher
	huma.Register(s.api, huma.Operation{
		OperationID: "dispatch-sla-triggers",
		Method:      http.MethodPost,
		Path:        "/api/v1/sla/dispatch",
		Summary:     "Claim due sys_delay_trigger rows (O(1) timer_version invalidation + WARN/BREACH dispatch)",
		Tags:        []string{"Incident & SLA"},
	}, func(ctx context.Context, input *DispatchSLATriggersInput) (*DispatchSLATriggersOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "sla", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		asOf := time.Now().UTC()
		if input.Body.SimulateAdvanceMinutes > 0 {
			asOf = asOf.Add(time.Duration(input.Body.SimulateAdvanceMinutes) * time.Minute)
		}
		summary, err := s.slaEngine.DispatchDueTriggers(tctx, asOf, 50)
		if err != nil {
			return nil, huma.Error500InternalServerError("dispatch SLA triggers failed", err)
		}
		for _, ev := range summary.Events {
			if ev.EntityRef == incident.EntityRefIncident {
				_, _ = s.incidentSvc.AddActivity(tctx, ev.RecordID, "SLA-Engine", "INTERNAL",
					"SLA Trigger FIRED: "+ev.TriggerType+" (timer_version matched)", time.Now().UTC())
			}
		}
		out := &DispatchSLATriggersOutput{}
		out.Body.Summary = *summary
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 10. Platform License Status Check (Drives global expiry alert popup for all users)
	huma.Register(s.api, huma.Operation{
		OperationID: "get-system-license-status",
		Method:      http.MethodGet,
		Path:        "/api/v1/system/license/status",
		Summary:     "Evaluate active application license status, engineer seat quota, and expiry warning",
		Tags:        []string{"System"},
	}, func(ctx context.Context, _ *struct{}) (*LicenseStatusOutput, error) {
		if s.licenseSvc == nil {
			return nil, huma.Error503ServiceUnavailable("license service unavailable")
		}
		st, err := s.licenseSvc.GetStatus(ctx, time.Now().UTC())
		if err != nil {
			return nil, huma.Error500InternalServerError("check license status failed", err)
		}
		out := &LicenseStatusOutput{}
		out.Body.Status = *st
		return out, nil
	})

	// 11. Super Admin: List All Issued Licenses
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-list-licenses",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/licenses",
		Summary:     "Super Admin: inspect active license status and full issuance audit history",
		Tags:        []string{"Super Admin & Licensing"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*AdminLicensesListOutput, error) {
		claims, _, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !hasSuperAdminRole(claims) {
			return nil, huma.Error403Forbidden("SUPER_ADMIN role is required to access license governance")
		}
		st, err := s.licenseSvc.GetStatus(ctx, time.Now().UTC())
		if err != nil {
			return nil, huma.Error500InternalServerError("load license status failed", err)
		}
		items, err := s.licenseSvc.List(ctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("list licenses failed", err)
		}
		out := &AdminLicensesListOutput{}
		out.Body.Status = *st
		out.Body.Licenses = items
		return out, nil
	})

	// 12. Super Admin: Generate Signed Application License
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-generate-license",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/licenses/generate",
		Summary:     "Super Admin: issue and activate an HMAC-SHA256 signed application license (engineer seats + validity)",
		Tags:        []string{"Super Admin & Licensing"},
	}, func(ctx context.Context, input *AdminGenerateLicenseInput) (*AdminGenerateLicenseOutput, error) {
		claims, _, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !hasSuperAdminRole(claims) {
			return nil, huma.Error403Forbidden("SUPER_ADMIN role is required to generate application licenses")
		}
		var expiresAt time.Time
		if raw := strings.TrimSpace(input.Body.ExpiresAtUTC); raw != "" {
			parsed, pErr := time.Parse(time.RFC3339, raw)
			if pErr != nil {
				// Also accept YYYY-MM-DD date string cleanly
				parsed, pErr = time.Parse("2006-01-02", raw)
				if pErr != nil {
					return nil, huma.Error400BadRequest("expiresAtUtc must be RFC3339 or YYYY-MM-DD")
				}
				parsed = parsed.Add(23*time.Hour + 59*time.Minute + 59*time.Second)
			}
			expiresAt = parsed.UTC()
		}
		rec, err := s.licenseSvc.Generate(ctx, license.GenerateInput{
			CustomerOrg:  input.Body.CustomerOrg,
			Edition:      input.Body.Edition,
			MaxEngineers: input.Body.MaxEngineers,
			ValidDays:    input.Body.ValidDays,
			ExpiresAtUTC: expiresAt,
			SalesContact: input.Body.SalesContact,
			Notes:        input.Body.Notes,
			IssuedBy:     claims.Username,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		st, _ := s.licenseSvc.GetStatus(ctx, time.Now().UTC())
		out := &AdminGenerateLicenseOutput{}
		out.Body.License = *rec
		if st != nil {
			out.Body.Status = *st
		}
		return out, nil
	})

	// 13. Super Admin: Verify & Activate Imported License Key
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-activate-license",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/licenses/activate",
		Summary:     "Super Admin: verify cryptographic signature and activate a pasted application license key",
		Tags:        []string{"Super Admin & Licensing"},
	}, func(ctx context.Context, input *AdminActivateLicenseInput) (*AdminGenerateLicenseOutput, error) {
		claims, _, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !hasSuperAdminRole(claims) {
			return nil, huma.Error403Forbidden("SUPER_ADMIN role is required to activate licenses")
		}
		rec, err := s.licenseSvc.ActivateKey(ctx, input.Body.LicenseKey, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		st, _ := s.licenseSvc.GetStatus(ctx, time.Now().UTC())
		out := &AdminGenerateLicenseOutput{}
		out.Body.License = *rec
		if st != nil {
			out.Body.Status = *st
		}
		return out, nil
	})

	// 14. Super Admin: Revoke License
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-revoke-license",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/licenses/{id}/revoke",
		Summary:     "Super Admin: revoke an issued application license",
		Tags:        []string{"Super Admin & Licensing"},
	}, func(ctx context.Context, input *AdminRevokeLicenseInput) (*LicenseStatusOutput, error) {
		claims, _, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !hasSuperAdminRole(claims) {
			return nil, huma.Error403Forbidden("SUPER_ADMIN role is required to revoke licenses")
		}
		if err := s.licenseSvc.Revoke(ctx, input.ID); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		st, err := s.licenseSvc.GetStatus(ctx, time.Now().UTC())
		if err != nil {
			return nil, huma.Error500InternalServerError("refresh license status failed", err)
		}
		out := &LicenseStatusOutput{}
		out.Body.Status = *st
		return out, nil
	})
}
