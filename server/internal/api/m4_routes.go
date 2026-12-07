package api

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"ops-platform/server/internal/kernel/auth"
	"ops-platform/server/internal/kernel/catalog"
	"ops-platform/server/internal/kernel/governance"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/workflow"
)

// --- M4 Service Catalog, Admin Catalog Configurator, IT Request Fulfillment & Workflow Engine Huma DTOs ---

type ListCatalogItemsInput struct {
	Authorization string `header:"Authorization"`
	Category      string `query:"category" doc:"Optional category filter"`
}

type ListCatalogItemsOutput struct {
	Body struct {
		TenantID int64                 `json:"tenantId"`
		Items    []catalog.CatalogItem `json:"items"`
	}
}

type AdminUpsertCatalogItemInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Code              string                 `json:"code,omitempty"`
		Category          string                 `json:"category,omitempty"`
		SectionGroup      string                 `json:"sectionGroup,omitempty"`
		IconKey           string                 `json:"iconKey,omitempty"`
		Name              metadata.I18nText      `json:"name" required:"true"`
		Description       metadata.I18nText      `json:"description,omitempty"`
		Questions         []catalog.QuestionSpec `json:"questions,omitempty"`
		WorkflowKey       string                 `json:"workflowKey,omitempty"`
		DefaultPriority   string                 `json:"defaultPriority,omitempty"`
		SLAHint           metadata.I18nText      `json:"slaHint,omitempty"`
		SLAPolicyCode     string                 `json:"slaPolicyCode,omitempty"`
		TriggerTargetType string                 `json:"triggerTargetType,omitempty"`
		VisibilityScope   string                 `json:"visibilityScope,omitempty"`
		VisibleRoles      []string               `json:"visibleRoles,omitempty"`
		SortOrder         int                    `json:"sortOrder,omitempty"`
		SpawnIncident     bool                   `json:"spawnIncident,omitempty"`
		Enabled           bool                   `json:"enabled"`
	}
}

type AdminCreateCatalogItemInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		Code              string                 `json:"code,omitempty"`
		Category          string                 `json:"category,omitempty"`
		SectionGroup      string                 `json:"sectionGroup,omitempty"`
		IconKey           string                 `json:"iconKey,omitempty"`
		Name              metadata.I18nText      `json:"name" required:"true"`
		Description       metadata.I18nText      `json:"description,omitempty"`
		Questions         []catalog.QuestionSpec `json:"questions,omitempty"`
		WorkflowKey       string                 `json:"workflowKey,omitempty"`
		DefaultPriority   string                 `json:"defaultPriority,omitempty"`
		SLAHint           metadata.I18nText      `json:"slaHint,omitempty"`
		SLAPolicyCode     string                 `json:"slaPolicyCode,omitempty"`
		TriggerTargetType string                 `json:"triggerTargetType,omitempty"`
		VisibilityScope   string                 `json:"visibilityScope,omitempty"`
		VisibleRoles      []string               `json:"visibleRoles,omitempty"`
		SortOrder         int                    `json:"sortOrder,omitempty"`
		SpawnIncident     bool                   `json:"spawnIncident,omitempty"`
		Enabled           bool                   `json:"enabled"`
	}
}

type AdminCatalogItemOutput struct {
	Body struct {
		Item catalog.CatalogItem `json:"item"`
	}
}

type AdminDeleteCatalogItemInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type DeleteOKOutput struct {
	Body struct {
		Deleted bool `json:"deleted"`
	}
}

type SubmitCatalogRequestInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		CatalogItemID string         `json:"catalogItemId" required:"true"`
		Title         string         `json:"title,omitempty"`
		Priority      string         `json:"priority,omitempty"`
		PrimaryCIID   int64          `json:"primaryCiId,omitempty"`
		Answers       map[string]any `json:"answers,omitempty"`
	}
}

type SubmitCatalogRequestOutput struct {
	Body struct {
		Result        catalog.SubmitResult `json:"result"`
		ServerTimeUTC string               `json:"serverTimeUtc"`
	}
}

type ListCatalogRequestsOutput struct {
	Body struct {
		TenantID     int64                    `json:"tenantId"`
		EndUserScope bool                     `json:"endUserScope"`
		Requests     []catalog.ServiceRequest `json:"requests"`
	}
}

type ServiceRequestIDInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type ServiceRequestDetailOutput struct {
	Body struct {
		Detail        catalog.RequestDetail `json:"detail"`
		ServerTimeUTC string                `json:"serverTimeUtc"`
	}
}

type UpdateServiceRequestITInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		State          *string `json:"state,omitempty"`
		Priority       *string `json:"priority,omitempty"`
		AssigneeUserID *int64  `json:"assigneeUserId,omitempty"`
		SupportGroupID *int64  `json:"supportGroupId,omitempty"`
		ResolutionNote *string `json:"resolutionNote,omitempty"`
	}
}

type AddServiceRequestActivityInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Visibility string `json:"visibility,omitempty" doc:"PUBLIC or INTERNAL"`
		Content    string `json:"content" required:"true"`
	}
}

type AddServiceRequestActivityOutput struct {
	Body struct {
		Activity catalog.RequestActivity `json:"activity"`
	}
}

type ListWorkflowDefinitionsOutput struct {
	Body struct {
		Definitions []workflow.DefinitionRecord `json:"definitions"`
	}
}

type PublishWorkflowDefinitionInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		DefKey      string                 `json:"defKey" required:"true"`
		Name        metadata.I18nText      `json:"name" required:"true"`
		Description metadata.I18nText      `json:"description,omitempty"`
		BundleID    string                 `json:"bundleId,omitempty"`
		DAG         workflow.DAGDefinition `json:"dag" required:"true"`
		UILayout    workflow.UILayout      `json:"uiLayout" required:"true"`
	}
}

type WorkflowDefinitionOutput struct {
	Body struct {
		Definition workflow.DefinitionRecord `json:"definition"`
	}
}

type ListWorkflowInstancesOutput struct {
	Body struct {
		Instances []workflow.InstanceRecord `json:"instances"`
	}
}

type StartWorkflowInstanceInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		DefKey    string         `json:"defKey" required:"true"`
		Title     string         `json:"title" required:"true"`
		EntityRef string         `json:"entityRef,omitempty"`
		RecordID  int64          `json:"recordId,omitempty"`
		Context   map[string]any `json:"context,omitempty"`
	}
}

type WorkflowInstanceIDInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type WorkflowInstanceDetailOutput struct {
	Body struct {
		Detail        workflow.InstanceDetail `json:"detail"`
		ServerTimeUTC string                  `json:"serverTimeUtc"`
	}
}

type WorkflowCallbackInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		NodeID  string         `json:"nodeId,omitempty"`
		Payload map[string]any `json:"payload,omitempty"`
	}
}

type ListWorkflowTasksInput struct {
	Authorization string `header:"Authorization"`
	Status        string `query:"status" doc:"Optional status filter (PENDING, COMPLETED, CANCELLED)"`
	MineOnly      bool   `query:"mineOnly" doc:"Filter tasks assigned to current authenticated user"`
}

type ListWorkflowTasksOutput struct {
	Body struct {
		Tasks []workflow.UserTaskRecord `json:"tasks"`
	}
}

type ActWorkflowTaskInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Action       string `json:"action" required:"true" doc:"APPROVE | REJECT | RETURN | ADD_BEFORE | ADD_AFTER | DELEGATE"`
		Comment      string `json:"comment,omitempty"`
		TargetUserID int64  `json:"targetUserId,omitempty" doc:"Target engineer user ID for DELEGATE / ADD_BEFORE / ADD_AFTER"`
		TargetNodeID string `json:"targetNodeId,omitempty" doc:"Visited historical node ID for RETURN"`
	}
}

type TestGojaSandboxInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		Script    string         `json:"script" required:"true"`
		Input     map[string]any `json:"input,omitempty"`
		TimeoutMs int            `json:"timeoutMs,omitempty"`
	}
}

type TestGojaSandboxOutput struct {
	Body struct {
		Result workflow.SandboxResult `json:"result"`
	}
}

type TestConnectorHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          workflow.ConnectorTestInput
}

type TestConnectorHTTPOutput struct {
	Body struct {
		Result workflow.ConnectorExecResult `json:"result"`
	}
}

type CatalogAIPolishInput struct {
	Authorization string `header:"Authorization"`
	Body          catalog.AIPolishInput
}

type CatalogAIPolishOutput struct {
	Body struct {
		Result catalog.AIPolishResult `json:"result"`
	}
}

type PortalRuntimeConfigOutput struct {
	Body struct {
		Config              catalog.PortalSiteConfig     `json:"config"`
		ActiveAnnouncements []catalog.PortalAnnouncement `json:"activeAnnouncements"`
		ServerTimeUTC       string                       `json:"serverTimeUtc"`
	}
}

type UpdatePortalConfigInput struct {
	Authorization string `header:"Authorization"`
	Body          catalog.UpsertPortalConfigInput
}

type AdminPortalConfigOutput struct {
	Body struct {
		Config catalog.PortalSiteConfig `json:"config"`
	}
}

type AdminListAnnouncementsOutput struct {
	Body struct {
		Announcements []catalog.PortalAnnouncement `json:"announcements"`
		ServerTimeUTC string                       `json:"serverTimeUtc"`
	}
}

type AdminCreateAnnouncementInput struct {
	Authorization string `header:"Authorization"`
	Body          catalog.UpsertAnnouncementInput
}

type AdminUpdateAnnouncementInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          catalog.UpsertAnnouncementInput
}

type AdminDeleteAnnouncementInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type AdminDeleteAnnouncementOutput struct {
	Body struct {
		Deleted bool `json:"deleted"`
	}
}

type AdminAnnouncementOutput struct {
	Body struct {
		Announcement catalog.PortalAnnouncement `json:"announcement"`
	}
}

func isAdminRole(claims *auth.AuthClaims) bool {
	if claims == nil {
		return false
	}
	for _, r := range claims.Roles {
		u := strings.ToUpper(strings.TrimSpace(r))
		if u == "TENANT_ADMIN" || u == "SUPER_ADMIN" {
			return true
		}
	}
	return false
}

func isEndUserOnly(claims *auth.AuthClaims) bool {
	if claims == nil || len(claims.Roles) == 0 {
		return true
	}
	for _, r := range claims.Roles {
		u := strings.ToUpper(strings.TrimSpace(r))
		if u == "OPS_ENGINEER" || u == "TENANT_ADMIN" || u == "SUPER_ADMIN" || u == "SITE_AUDITOR" {
			return false
		}
	}
	return true
}

func (s *Server) registerM4Routes() {
	// 1. DWPC Service Catalog Items (Role-Visibility Filtered for End Users & IT)
	huma.Register(s.api, huma.Operation{
		OperationID: "list-catalog-items",
		Method:      http.MethodGet,
		Path:        "/api/v1/catalog/items",
		Summary:     "List enabled bilingual DWPC service catalog items filtered by user role visibility",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *ListCatalogItemsInput) (*ListCatalogItemsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "catalog", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		items, err := s.catalogSvc.ListItems(tctx, input.Category, claims.Roles...)
		if err != nil {
			return nil, huma.Error500InternalServerError("list catalog items failed", err)
		}
		out := &ListCatalogItemsOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.Items = items
		return out, nil
	})

	// 1b. Admin Catalog Configurator: List ALL items (including disabled & hidden)
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-list-catalog-items",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/catalog/items",
		Summary:     "Admin: list all configurable service catalog items regardless of visibility or enabled flag",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListCatalogItemsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to manage service catalog")
		}
		items, err := s.catalogSvc.ListAllItemsAdmin(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("list admin catalog items failed", err)
		}
		out := &ListCatalogItemsOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.Items = items
		return out, nil
	})

	// 1c. Admin Catalog Configurator: Create Item
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-create-catalog-item",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/catalog/items",
		Summary:     "Admin: create a new service catalog item (name, fields incl. richtext, workflow, category, icon, visibility)",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AdminCreateCatalogItemInput) (*AdminCatalogItemOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to create catalog item")
		}
		item, err := s.catalogSvc.CreateItem(tctx, catalog.UpsertItemInput{
			Code: input.Body.Code, Category: input.Body.Category, SectionGroup: input.Body.SectionGroup,
			IconKey: input.Body.IconKey, Name: input.Body.Name, Description: input.Body.Description,
			Questions: input.Body.Questions, WorkflowKey: input.Body.WorkflowKey,
			DefaultPriority: input.Body.DefaultPriority, SLAHint: input.Body.SLAHint,
			SLAPolicyCode: input.Body.SLAPolicyCode, TriggerTargetType: input.Body.TriggerTargetType,
			VisibilityScope: input.Body.VisibilityScope, VisibleRoles: input.Body.VisibleRoles,
			SortOrder: input.Body.SortOrder, SpawnIncident: input.Body.SpawnIncident, Enabled: input.Body.Enabled,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AdminCatalogItemOutput{}
		out.Body.Item = *item
		return out, nil
	})

	// 1d. Admin Catalog Configurator: Update Item
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-update-catalog-item",
		Method:      http.MethodPut,
		Path:        "/api/v1/admin/catalog/items/{id}",
		Summary:     "Admin: update a service catalog item configuration (name, fields, richtext, workflow, icon, visibility)",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AdminUpsertCatalogItemInput) (*AdminCatalogItemOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to update catalog item")
		}
		item, err := s.catalogSvc.UpdateItem(tctx, input.ID, catalog.UpsertItemInput{
			Code: input.Body.Code, Category: input.Body.Category, SectionGroup: input.Body.SectionGroup,
			IconKey: input.Body.IconKey, Name: input.Body.Name, Description: input.Body.Description,
			Questions: input.Body.Questions, WorkflowKey: input.Body.WorkflowKey,
			DefaultPriority: input.Body.DefaultPriority, SLAHint: input.Body.SLAHint,
			SLAPolicyCode: input.Body.SLAPolicyCode, TriggerTargetType: input.Body.TriggerTargetType,
			VisibilityScope: input.Body.VisibilityScope, VisibleRoles: input.Body.VisibleRoles,
			SortOrder: input.Body.SortOrder, SpawnIncident: input.Body.SpawnIncident, Enabled: input.Body.Enabled,
		})
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AdminCatalogItemOutput{}
		out.Body.Item = *item
		return out, nil
	})

	// 1e. Admin Catalog Configurator: Delete Item
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-delete-catalog-item",
		Method:      http.MethodDelete,
		Path:        "/api/v1/admin/catalog/items/{id}",
		Summary:     "Admin: delete a service catalog item",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AdminDeleteCatalogItemInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to delete catalog item")
		}
		if err := s.catalogSvc.DeleteItem(tctx, input.ID); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// 2. Submit Dynamic Questionnaire -> Auto-Enrich + Spawn Request + SLA + Workflow
	huma.Register(s.api, huma.Operation{
		OperationID: "submit-catalog-request",
		Method:      http.MethodPost,
		Path:        "/api/v1/catalog/requests",
		Summary:     "Submit End-User service catalog questionnaire, auto-enrich user/category/SLA, and launch 7-node workflow",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *SubmitCatalogRequestInput) (*SubmitCatalogRequestOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "catalog", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		catItemID, pErr := strconv.ParseInt(input.Body.CatalogItemID, 10, 64)
		if pErr != nil || catItemID <= 0 {
			return nil, huma.Error400BadRequest("invalid catalogItemId")
		}
		res, err := s.catalogSvc.SubmitRequest(tctx, catalog.SubmitInput{
			CatalogItemID:   catItemID,
			Title:           input.Body.Title,
			Priority:        input.Body.Priority,
			PrimaryCIID:     input.Body.PrimaryCIID,
			Answers:         input.Body.Answers,
			RequesterUserID: claims.UserID,
			RequesterName:   claims.Username,
			OrgPath:         claims.OrgPath,
			SiteRegion:      claims.SiteRegion,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &SubmitCatalogRequestOutput{}
		out.Body.Result = *res
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 3. List Service Requests (End Users strictly see ONLY their own; IT Engineers see full enriched queue)
	huma.Register(s.api, huma.Operation{
		OperationID: "list-catalog-requests",
		Method:      http.MethodGet,
		Path:        "/api/v1/catalog/requests",
		Summary:     "List service requests (strictly own requests for End Users; full auto-enriched IT fulfillment queue for Engineers)",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListCatalogRequestsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "catalog", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		endUserOnly := isEndUserOnly(claims)
		var filterUID int64
		if endUserOnly {
			filterUID = claims.UserID
		}
		reqs, err := s.catalogSvc.ListRequests(tctx, filterUID)
		if err != nil {
			return nil, huma.Error500InternalServerError("list catalog requests failed", err)
		}
		out := &ListCatalogRequestsOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.EndUserScope = endUserOnly
		out.Body.Requests = reqs
		return out, nil
	})

	// 3b. Get Service Request Detail (BMC-style IT Fulfillment Detail or End User Self-Service Tracker)
	huma.Register(s.api, huma.Operation{
		OperationID: "get-catalog-request-detail",
		Method:      http.MethodGet,
		Path:        "/api/v1/catalog/requests/{id}",
		Summary:     "Get auto-enriched Service Request detail (requester profile, rich text answers, SLA progress, workflow & activity stream)",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *ServiceRequestIDInput) (*ServiceRequestDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "catalog", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		endUserOnly := isEndUserOnly(claims)
		det, err := s.catalogSvc.GetRequestDetail(tctx, input.ID, !endUserOnly)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		if endUserOnly && det.Request.RequesterUserID != claims.UserID {
			return nil, huma.Error403Forbidden("end users can only track their own service requests")
		}
		out := &ServiceRequestDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 3c. IT Engineer Fulfillment Update (State, Priority, Assignee, SupportGroup, ResolutionNote + SLA hooks)
	huma.Register(s.api, huma.Operation{
		OperationID: "update-catalog-request-it",
		Method:      http.MethodPatch,
		Path:        "/api/v1/catalog/requests/{id}",
		Summary:     "IT Engineer: update service request fulfillment state, priority, assignee, or resolution note",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *UpdateServiceRequestITInput) (*ServiceRequestDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if isEndUserOnly(claims) || !s.hasL1Permission(tctx, claims.UserID, "incident", "write") {
			return nil, huma.Error403Forbidden("IT engineer role required to update service request fulfillment")
		}
		beforeDet, _ := s.catalogSvc.GetRequestDetail(tctx, input.ID, true)
		det, err := s.catalogSvc.UpdateRequestIT(tctx, input.ID, catalog.UpdateRequestITInput{
			State: input.Body.State, Priority: input.Body.Priority,
			AssigneeUserID: input.Body.AssigneeUserID, SupportGroupID: input.Body.SupportGroupID,
			ResolutionNote: input.Body.ResolutionNote, ActorName: claims.Username,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil && beforeDet != nil {
			b, a := beforeDet.Request, det.Request
			_ = s.govSvc.RecordFieldDiffs(tctx, "service_request", strconv.FormatInt(a.ID, 10), a.RequestNo, claims.UserID, claims.Username, "UPDATE", []governance.FieldChange{
				{FieldKey: "state", FieldLabel: "请求状态", OldValue: b.State, NewValue: a.State},
				{FieldKey: "priority", FieldLabel: "优先级", OldValue: b.Priority, NewValue: a.Priority},
				{FieldKey: "assignee", FieldLabel: "受理工程师", OldValue: b.AssigneeName.ZhCN, NewValue: a.AssigneeName.ZhCN},
				{FieldKey: "supportGroup", FieldLabel: "支持组", OldValue: b.SupportGroupName.ZhCN, NewValue: a.SupportGroupName.ZhCN},
				{FieldKey: "resolutionNote", FieldLabel: "交付结果说明", OldValue: b.ResolutionNote, NewValue: a.ResolutionNote},
			}, time.Now().UTC())
		}
		out := &ServiceRequestDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 3d. Add Service Request Activity (PUBLIC reply visible to End User; INTERNAL visible to IT Engineers)
	huma.Register(s.api, huma.Operation{
		OperationID: "add-catalog-request-activity",
		Method:      http.MethodPost,
		Path:        "/api/v1/catalog/requests/{id}/activities",
		Summary:     "Append a public reply or internal IT work note to a service request",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AddServiceRequestActivityInput) (*AddServiceRequestActivityOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		vis := input.Body.Visibility
		if isEndUserOnly(claims) {
			vis = "PUBLIC"
		}
		act, err := s.catalogSvc.AddRequestActivity(tctx, input.ID, claims.Username, vis, input.Body.Content, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AddServiceRequestActivityOutput{}
		out.Body.Activity = *act
		return out, nil
	})

	// 4. List Immutable Workflow Definitions
	huma.Register(s.api, huma.Operation{
		OperationID: "list-workflow-definitions",
		Method:      http.MethodGet,
		Path:        "/api/v1/workflows/definitions",
		Summary:     "List versioned immutable 7-node workflow definitions with decoupled DAG and uiLayout",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListWorkflowDefinitionsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		defs, err := s.wfEngine.ListDefinitions(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("list workflow definitions failed", err)
		}
		out := &ListWorkflowDefinitionsOutput{}
		out.Body.Definitions = defs
		return out, nil
	})

	// 5. Publish New Immutable Workflow Definition Version (React Flow Designer Save)
	huma.Register(s.api, huma.Operation{
		OperationID: "publish-workflow-definition",
		Method:      http.MethodPost,
		Path:        "/api/v1/workflows/definitions",
		Summary:     "Validate DAG and publish a new immutable workflow version (in-flight instances keep prior version)",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *PublishWorkflowDefinitionInput) (*WorkflowDefinitionOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		def, err := s.wfEngine.PublishDefinition(tctx, workflow.PublishInput{
			DefKey:      input.Body.DefKey,
			Name:        input.Body.Name,
			Description: input.Body.Description,
			BundleID:    input.Body.BundleID,
			DAG:         input.Body.DAG,
			UILayout:    input.Body.UILayout,
			CreatedBy:   claims.Username,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &WorkflowDefinitionOutput{}
		out.Body.Definition = *def
		return out, nil
	})

	// 6. List Workflow Instances
	huma.Register(s.api, huma.Operation{
		OperationID: "list-workflow-instances",
		Method:      http.MethodGet,
		Path:        "/api/v1/workflows/instances",
		Summary:     "List tenant workflow instances",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListWorkflowInstancesOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		insts, err := s.wfEngine.ListInstances(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("list workflow instances failed", err)
		}
		out := &ListWorkflowInstancesOutput{}
		out.Body.Instances = insts
		return out, nil
	})

	// 7. Start Workflow Instance Directly
	huma.Register(s.api, huma.Operation{
		OperationID: "start-workflow-instance",
		Method:      http.MethodPost,
		Path:        "/api/v1/workflows/instances",
		Summary:     "Start a new workflow instance on the latest immutable definition version",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *StartWorkflowInstanceInput) (*WorkflowInstanceDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		det, err := s.wfEngine.StartInstance(tctx, workflow.StartInput{
			DefKey:          input.Body.DefKey,
			EntityRef:       input.Body.EntityRef,
			RecordID:        input.Body.RecordID,
			Title:           input.Body.Title,
			Context:         input.Body.Context,
			InitiatorUserID: claims.UserID,
			InitiatorName:   claims.Username,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &WorkflowInstanceDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 8. Get Live Workflow Instance Detail
	huma.Register(s.api, huma.Operation{
		OperationID: "get-workflow-instance-detail",
		Method:      http.MethodGet,
		Path:        "/api/v1/workflows/instances/{id}",
		Summary:     "Inspect live workflow instance tokens, user tasks, step logs, and immutable DAG snapshot",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *WorkflowInstanceIDInput) (*WorkflowInstanceDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		det, err := s.wfEngine.GetInstanceDetail(tctx, input.ID)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &WorkflowInstanceDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 9. Async Webhook Connector Callback Resume
	huma.Register(s.api, huma.Operation{
		OperationID: "resume-workflow-callback",
		Method:      http.MethodPost,
		Path:        "/api/v1/workflows/instances/{id}/callback",
		Summary:     "Resume an async CONNECTOR Webhook node waiting for external callback",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *WorkflowCallbackInput) (*WorkflowInstanceDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		payload := input.Body.Payload
		if payload == nil {
			payload = map[string]any{"status": "200 OK", "source": "External-Webhook"}
		}
		det, err := s.wfEngine.ResumeCallback(tctx, input.ID, input.Body.NodeID, payload, claims.Username, time.Now().UTC())
		if err != nil {
			if errors.Is(err, workflow.ErrCallbackNotFound) {
				return nil, huma.Error409Conflict(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &WorkflowInstanceDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 10. List Workflow User Tasks
	huma.Register(s.api, huma.Operation{
		OperationID: "list-workflow-tasks",
		Method:      http.MethodGet,
		Path:        "/api/v1/workflows/tasks",
		Summary:     "List pending or historical approval & sub-task work items",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *ListWorkflowTasksInput) (*ListWorkflowTasksOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		var uid int64
		if input.MineOnly {
			uid = claims.UserID
		}
		tasks, err := s.wfEngine.ListTasks(tctx, uid, input.Status)
		if err != nil {
			return nil, huma.Error500InternalServerError("list workflow tasks failed", err)
		}
		out := &ListWorkflowTasksOutput{}
		out.Body.Tasks = tasks
		return out, nil
	})

	// 11. Chinese Approval & Task Action
	huma.Register(s.api, huma.Operation{
		OperationID: "act-workflow-task",
		Method:      http.MethodPost,
		Path:        "/api/v1/workflows/tasks/{id}/action",
		Summary:     "Execute Chinese approval or sub-task action (Approve, Reject, Return to Node, Add-Sign Before/After, Delegate)",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *ActWorkflowTaskInput) (*WorkflowInstanceDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		det, err := s.wfEngine.ActOnTask(tctx, input.ID, workflow.TaskActionInput{
			Action:       input.Body.Action,
			Comment:      input.Body.Comment,
			ActorUserID:  claims.UserID,
			ActorName:    claims.Username,
			TargetUserID: input.Body.TargetUserID,
			TargetNodeID: input.Body.TargetNodeID,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &WorkflowInstanceDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 12. Live 200ms Goja Transform Sandbox Tester
	huma.Register(s.api, huma.Operation{
		OperationID: "test-goja-sandbox",
		Method:      http.MethodPost,
		Path:        "/api/v1/workflows/sandbox/test",
		Summary:     "Test a JS payload transformation script in the 200ms circuit-breaker Goja sandbox",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *TestGojaSandboxInput) (*TestGojaSandboxOutput, error) {
		if _, _, err := s.authenticateBearer(ctx, input.Authorization); err != nil {
			return nil, err
		}
		res, err := workflow.RunGojaTransform(input.Body.Script, input.Body.Input, input.Body.TimeoutMs)
		out := &TestGojaSandboxOutput{}
		if res != nil {
			out.Body.Result = *res
		} else if err != nil {
			out.Body.Result = workflow.SandboxResult{ErrorMsg: err.Error()}
		}
		return out, nil
	})

	// 13. Live Third-Party HTTP/REST/Webhook Connector Tester (supports real HTTP + Auth + Goja 200ms transform)
	huma.Register(s.api, huma.Operation{
		OperationID: "test-workflow-connector",
		Method:      http.MethodPost,
		Path:        "/api/v1/workflows/connector/test",
		Summary:     "Test a third-party HTTP/REST/Webhook connector (live HTTP or dry-run) with 200ms Goja transform",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *TestConnectorHTTPInput) (*TestConnectorHTTPOutput, error) {
		if _, _, err := s.authenticateBearer(ctx, input.Authorization); err != nil {
			return nil, err
		}
		res := workflow.ExecuteConnector(ctx, input.Body)
		out := &TestConnectorHTTPOutput{}
		out.Body.Result = *res
		return out, nil
	})

	// 14. End-User & IT Catalog Form AI Polish (Polishes & format-standardizes text/richtext fields)
	huma.Register(s.api, huma.Operation{
		OperationID: "catalog-ai-polish",
		Method:      http.MethodPost,
		Path:        "/api/v1/catalog/ai-polish",
		Summary:     "Invoke OpsAI agent to polish and format-standardize service request text or rich-text content",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *CatalogAIPolishInput) (*CatalogAIPolishOutput, error) {
		if _, _, err := s.authenticateBearer(ctx, input.Authorization); err != nil {
			return nil, err
		}
		res := catalog.PolishFieldContent(input.Body, time.Now().UTC())
		out := &CatalogAIPolishOutput{}
		out.Body.Result = res
		return out, nil
	})

	// 15. End-User Portal Runtime Config & Strictly Date-Windowed Active Announcements
	huma.Register(s.api, huma.Operation{
		OperationID: "get-portal-config",
		Method:      http.MethodGet,
		Path:        "/api/v1/portal/config",
		Summary:     "Get End-User Portal theme, hero banner slides & currently active date-windowed announcements",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*PortalRuntimeConfigOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		now := time.Now().UTC()
		cfg, err := s.catalogSvc.GetPortalConfig(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("load portal config failed", err)
		}
		activeAnns, err := s.catalogSvc.ListActiveAnnouncements(tctx, now)
		if err != nil {
			return nil, huma.Error500InternalServerError("load active announcements failed", err)
		}
		out := &PortalRuntimeConfigOutput{}
		out.Body.Config = *cfg
		out.Body.ActiveAnnouncements = activeAnns
		out.Body.ServerTimeUTC = now.Format(time.RFC3339)
		return out, nil
	})

	// 16. Admin: Customize End-User Portal Style, Colors, Brand Text & Banner Images
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-update-portal-config",
		Method:      http.MethodPut,
		Path:        "/api/v1/admin/portal/config",
		Summary:     "Admin: customize End-User Portal visual theme, colors, brand copy & banner slides/images",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *UpdatePortalConfigInput) (*AdminPortalConfigOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to customize portal appearance")
		}
		cfg, err := s.catalogSvc.UpsertPortalConfig(tctx, input.Body, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AdminPortalConfigOutput{}
		out.Body.Config = *cfg
		return out, nil
	})

	// 17. Admin: List All Portal Announcements (Active / Scheduled / Expired / Disabled)
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-list-portal-announcements",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/portal/announcements",
		Summary:     "Admin: list all portal announcements with live display-window status",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*AdminListAnnouncementsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to manage announcements")
		}
		now := time.Now().UTC()
		anns, err := s.catalogSvc.ListAllAnnouncementsAdmin(tctx, now)
		if err != nil {
			return nil, huma.Error500InternalServerError("list announcements failed", err)
		}
		out := &AdminListAnnouncementsOutput{}
		out.Body.Announcements = anns
		out.Body.ServerTimeUTC = now.Format(time.RFC3339)
		return out, nil
	})

	// 18. Admin: Create Scheduled Portal Announcement
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-create-portal-announcement",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/portal/announcements",
		Summary:     "Admin: create a scheduled portal announcement with display date range",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AdminCreateAnnouncementInput) (*AdminAnnouncementOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to create announcements")
		}
		ann, err := s.catalogSvc.CreateAnnouncement(tctx, input.Body, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AdminAnnouncementOutput{}
		out.Body.Announcement = *ann
		return out, nil
	})

	// 19. Admin: Update Scheduled Portal Announcement
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-update-portal-announcement",
		Method:      http.MethodPut,
		Path:        "/api/v1/admin/portal/announcements/{id}",
		Summary:     "Admin: update a portal announcement text, level, enabled flag or display date range",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AdminUpdateAnnouncementInput) (*AdminAnnouncementOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to update announcements")
		}
		ann, err := s.catalogSvc.UpdateAnnouncement(tctx, input.ID, input.Body, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AdminAnnouncementOutput{}
		out.Body.Announcement = *ann
		return out, nil
	})

	// 20. Admin: Delete Portal Announcement
	huma.Register(s.api, huma.Operation{
		OperationID: "admin-delete-portal-announcement",
		Method:      http.MethodDelete,
		Path:        "/api/v1/admin/portal/announcements/{id}",
		Summary:     "Admin: delete a portal announcement",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AdminDeleteAnnouncementInput) (*AdminDeleteAnnouncementOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to delete announcements")
		}
		if err := s.catalogSvc.DeleteAnnouncement(tctx, input.ID); err != nil {
			return nil, huma.Error500InternalServerError("delete announcement failed", err)
		}
		out := &AdminDeleteAnnouncementOutput{}
		out.Body.Deleted = true
		return out, nil
	})
}
