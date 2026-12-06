package api

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"ops-platform/server/internal/kernel/incident"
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
		Title        string         `json:"title" required:"true"`
		Description  string         `json:"description,omitempty"`
		Priority     string         `json:"priority,omitempty"`
		PrimaryCIID  int64          `json:"primaryCiId,omitempty"`
		CustomFields map[string]any `json:"customFields,omitempty"`
	}
}

type UpdateIncidentInlineInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Title        *string        `json:"title,omitempty"`
		Description  *string        `json:"description,omitempty"`
		Priority     *string        `json:"priority,omitempty"`
		PrimaryCIID  *int64         `json:"primaryCiId,omitempty"`
		CustomFields map[string]any `json:"customFields,omitempty"`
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
		Summary:     "List tenant incidents with live event-driven SLA status",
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

	// 3. Get Incident 65/35 Detail
	huma.Register(s.api, huma.Operation{
		OperationID: "get-incident-detail",
		Method:      http.MethodGet,
		Path:        "/api/v1/incidents/{id}",
		Summary:     "Get incident snapshot, right-rail activity stream, SLA triggers, and linked CMDB impact",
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
		detail, err := s.incidentSvc.Create(tctx, incident.CreateInput{
			Title:           input.Body.Title,
			Description:     input.Body.Description,
			Priority:        input.Body.Priority,
			RequesterUserID: claims.UserID,
			AssigneeUserID:  claims.UserID,
			OrgPath:         claims.OrgPath,
			SiteRegion:      claims.SiteRegion,
			PrimaryCIID:     input.Body.PrimaryCIID,
			CustomFields:    input.Body.CustomFields,
			ActorName:       claims.Username,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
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
		detail, err := s.incidentSvc.UpdateInline(tctx, input.ID, incident.UpdateInlineInput{
			Title:        input.Body.Title,
			Description:  input.Body.Description,
			Priority:     input.Body.Priority,
			PrimaryCIID:  input.Body.PrimaryCIID,
			CustomFields: input.Body.CustomFields,
			ActorName:    claims.Username,
		}, time.Now().UTC())
		if err != nil {
			if errors.Is(err, incident.ErrClosedTicketLock) {
				return nil, huma.Error409Conflict(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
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
		detail, err := s.incidentSvc.Transition(tctx, input.ID, input.Body.TargetState, input.Body.Note, claims.Username, time.Now().UTC())
		if err != nil {
			if errors.Is(err, incident.ErrInvalidTransition) {
				return nil, huma.Error409Conflict(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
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

	// 8. Non-Polling SLA sys_delay_trigger Dispatcher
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
}
