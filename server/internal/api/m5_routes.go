package api

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"ops-platform/server/internal/kernel/ai"
	"ops-platform/server/internal/kernel/auth"
	"ops-platform/server/internal/kernel/change"
	"ops-platform/server/internal/kernel/governance"
	"ops-platform/server/internal/kernel/vibecoding"
)

// --- M5 Change Management (Configurable Category Workflows + CMDB Staging Commit) DTOs ---

type ListChangePoliciesOutput struct {
	Body struct {
		Policies []change.CategoryPolicy `json:"policies"`
	}
}

type UpsertChangePolicyInput struct {
	Authorization string `header:"Authorization"`
	Body          change.UpsertCategoryPolicyInput
}

type ChangePolicyOutput struct {
	Body struct {
		Policy change.CategoryPolicy `json:"policy"`
	}
}

type ListChangesInput struct {
	Authorization string `header:"Authorization"`
	Category      string `query:"category"`
	State         string `query:"state"`
}

type ListChangesOutput struct {
	Body struct {
		Changes []change.ChangeRequest `json:"changes"`
	}
}

type CreateChangeHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          change.CreateChangeInput
}

type ChangeIDInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type ChangeDetailOutput struct {
	Body struct {
		Detail        change.ChangeDetail `json:"detail"`
		ServerTimeUTC string              `json:"serverTimeUtc"`
	}
}

type StageCIHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          change.StageCIAttributesInput
}

type StageCIHTTPOutput struct {
	Body struct {
		Staged change.StagedCIChange `json:"staged"`
		Detail change.ChangeDetail   `json:"detail"`
	}
}

type RemoveStagedCIInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	CIID          int64  `path:"ciId"`
}

type TransitionChangeHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		TargetState string `json:"targetState"`
		Note        string `json:"note,omitempty"`
	}
}

type UpdateChangeInlineHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          change.UpdateChangeInlineInput
}

type BatchStageCIsHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		CIIDs []int64 `json:"ciIds"`
	}
}

type AddChangeActivityHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Visibility string `json:"visibility"` // PUBLIC | INTERNAL
		Content    string `json:"content"`
	}
}

type ChangeActivityOutput struct {
	Body struct {
		Activity change.ChangeActivity `json:"activity"`
	}
}

type ListChangeTemplatesInput struct {
	Authorization string `header:"Authorization"`
	Scope         string `query:"scope"`
}

type ListChangeTemplatesOutput struct {
	Body struct {
		Templates []change.ChangeTemplate `json:"templates"`
	}
}

type CreateChangeTemplateHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          change.CreateTemplateInput
}

type SaveChangeAsTemplateHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          change.SaveAsTemplateInput
}

type ChangeTemplateOutput struct {
	Body struct {
		Template change.ChangeTemplate `json:"template"`
	}
}

type DeleteChangeTemplateHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

// --- M5 Pure-Go AI Gateway, PII Redaction, Zero-Privilege MCP & Topology RCA DTOs ---

type AIGatewayConfigOutput struct {
	Body struct {
		Config ai.GatewayConfig `json:"config"`
	}
}

type UpsertAIGatewayConfigInput struct {
	Authorization string `header:"Authorization"`
	Body          ai.UpsertGatewayConfigInput
}

type AICompleteHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          ai.CompletionInput
}

type AICompleteHTTPOutput struct {
	Body struct {
		Result ai.CompletionResult `json:"result"`
	}
}

type ListMCPToolsOutput struct {
	Body struct {
		Tools []ai.MCPToolSpec `json:"tools"`
	}
}

type InvokeMCPToolHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		ToolName string         `json:"toolName"`
		Args     map[string]any `json:"args,omitempty"`
	}
}

type InvokeMCPToolHTTPOutput struct {
	Body struct {
		Result ai.MCPInvokeResult `json:"result"`
	}
}

type ListMCPApprovalsInput struct {
	Authorization string `header:"Authorization"`
	Status        string `query:"status"`
}

type ListMCPApprovalsOutput struct {
	Body struct {
		Approvals []ai.MCPApprovalRecord `json:"approvals"`
	}
}

type DecideMCPApprovalHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Approve bool `json:"approve"`
	}
}

type DecideMCPApprovalHTTPOutput struct {
	Body struct {
		Approval ai.MCPApprovalRecord `json:"approval"`
	}
}

type TopologyRCAHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          ai.TopologyRCAInput
}

type TopologyRCAHTTPOutput struct {
	Body struct {
		Result ai.TopologyRCAResult `json:"result"`
	}
}

// --- M5 Five-Gate Vibecoding Factory DTOs ---

type ListVibeSessionsOutput struct {
	Body struct {
		Sessions []vibecoding.VibeSession `json:"sessions"`
	}
}

type GenerateVibeHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          vibecoding.GenerateInput
}

type VibeSessionOutput struct {
	Body struct {
		Session vibecoding.VibeSession `json:"session"`
	}
}

type PublishVibeSessionInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

func (s *Server) buildPermissionEnvelope(ctx context.Context, claims *auth.AuthClaims) ai.PermissionEnvelope {
	var allowed []string
	pairs := [][2]string{
		{"cmdb", "read"}, {"cmdb", "write"},
		{"incident", "read"}, {"incident", "write"},
		{"change", "read"}, {"change", "write"},
		{"workflow", "read"}, {"workflow", "write"},
	}
	for _, p := range pairs {
		if s.hasL1Permission(ctx, claims.UserID, p[0], p[1]) {
			allowed = append(allowed, p[0]+":"+p[1])
		}
	}
	return ai.PermissionEnvelope{
		TenantID:         claims.TenantID,
		UserID:           claims.UserID,
		Username:         claims.Username,
		Roles:            claims.Roles,
		AllowedResources: allowed,
		Locale:           "zh-CN",
	}
}

func (s *Server) registerM5Routes() {
	// =========================================================================
	// 1. CHANGE MANAGEMENT: Configurable Category Policies + CMDB CI Staging
	// =========================================================================

	huma.Register(s.api, huma.Operation{
		OperationID: "list-change-policies",
		Method:      http.MethodGet,
		Path:        "/api/v1/changes/policies",
		Summary:     "List configurable workflow policies for STANDARD, NORMAL, and EMERGENCY change categories",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListChangePoliciesOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		pols, err := s.changeSvc.ListCategoryPolicies(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("list change policies failed", err)
		}
		out := &ListChangePoliciesOutput{}
		out.Body.Policies = pols
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "admin-upsert-change-policy",
		Method:      http.MethodPut,
		Path:        "/api/v1/admin/changes/policies",
		Summary:     "Admin: configure workflow binding and governance rules for a change category",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *UpsertChangePolicyInput) (*ChangePolicyOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to configure change category workflows")
		}
		pol, err := s.changeSvc.UpsertCategoryPolicy(tctx, input.Body, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ChangePolicyOutput{}
		out.Body.Policy = *pol
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "list-changes",
		Method:      http.MethodGet,
		Path:        "/api/v1/changes",
		Summary:     "List Change Requests filtered by category (STANDARD/NORMAL/EMERGENCY) or state",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *ListChangesInput) (*ListChangesOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		list, err := s.changeSvc.ListChanges(tctx, input.Category, input.State)
		if err != nil {
			return nil, huma.Error500InternalServerError("list changes failed", err)
		}
		out := &ListChangesOutput{}
		out.Body.Changes = list
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-change",
		Method:      http.MethodPost,
		Path:        "/api/v1/changes",
		Summary:     "Create a Standard, Normal, or Emergency Change Request bound to its category workflow",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *CreateChangeHTTPInput) (*ChangeDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		body := input.Body
		body.RequesterUserID = claims.UserID
		body.RequesterName = claims.Username
		det, err := s.changeSvc.CreateChange(tctx, body, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil {
			_ = s.govSvc.RecordFieldDiffs(tctx, "change", strconv.FormatInt(det.Change.ID, 10), det.Change.ChangeNo, claims.UserID, claims.Username, "CREATE", []governance.FieldChange{
				{FieldKey: "title", FieldLabel: "变更标题", NewValue: det.Change.Title + "（类别 " + det.Change.Category + "）"},
			}, time.Now().UTC())
		}
		out := &ChangeDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "get-change-detail",
		Method:      http.MethodGet,
		Path:        "/api/v1/changes/{id}",
		Summary:     "Get Change Request detail including staged CI attribute diffs, blast radius & window conflicts",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *ChangeIDInput) (*ChangeDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		det, err := s.changeSvc.GetChangeDetail(tctx, input.ID)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &ChangeDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "stage-change-ci-attributes",
		Method:      http.MethodPost,
		Path:        "/api/v1/changes/{id}/stage-ci",
		Summary:     "Associate a CMDB CI and stage attribute modifications in chg_ci_attr_staging (does NOT mutate production CMDB until Change completes)",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *StageCIHTTPInput) (*StageCIHTTPOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		st, err := s.changeSvc.StageCIAttributes(tctx, input.ID, input.Body, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		det, err := s.changeSvc.GetChangeDetail(tctx, input.ID)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &StageCIHTTPOutput{}
		out.Body.Staged = *st
		out.Body.Detail = *det
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "remove-change-staged-ci",
		Method:      http.MethodDelete,
		Path:        "/api/v1/changes/{id}/stage-ci/{ciId}",
		Summary:     "Unlink a staged CI from an open Change Request",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *RemoveStagedCIInput) (*ChangeDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		if err := s.changeSvc.RemoveStagedCI(tctx, input.ID, input.CIID, time.Now().UTC()); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		det, err := s.changeSvc.GetChangeDetail(tctx, input.ID)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &ChangeDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "submit-change-workflow",
		Method:      http.MethodPost,
		Path:        "/api/v1/changes/{id}/submit-workflow",
		Summary:     "Launch the category-configured approval workflow for a Change Request",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *ChangeIDInput) (*ChangeDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		det, err := s.changeSvc.SubmitForWorkflow(tctx, input.ID, claims.UserID, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ChangeDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "transition-change-state",
		Method:      http.MethodPost,
		Path:        "/api/v1/changes/{id}/transition",
		Summary:     "Advance Change Request state (atomically commits staged CI attributes to production CMDB upon CLOSED)",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *TransitionChangeHTTPInput) (*ChangeDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		beforeDet, _ := s.changeSvc.GetChangeDetail(tctx, input.ID)
		det, err := s.changeSvc.TransitionChange(tctx, input.ID, input.Body.TargetState, claims.Username, input.Body.Note, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil {
			oldSt := ""
			if beforeDet != nil {
				oldSt = beforeDet.Change.State
			}
			_ = s.govSvc.RecordFieldDiffs(tctx, "change", strconv.FormatInt(det.Change.ID, 10), det.Change.ChangeNo, claims.UserID, claims.Username, "STATE_CHANGE", []governance.FieldChange{
				{FieldKey: "state", FieldLabel: "变更状态", OldValue: oldSt, NewValue: det.Change.State},
			}, time.Now().UTC())
		}
		out := &ChangeDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-change-inline",
		Method:      http.MethodPatch,
		Path:        "/api/v1/changes/{id}",
		Summary:     "Inline update BMC Change fields (summary, description, impact, urgency, location, plans, dates)",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *UpdateChangeInlineHTTPInput) (*ChangeDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		beforeDet, _ := s.changeSvc.GetChangeDetail(tctx, input.ID)
		det, err := s.changeSvc.UpdateChangeInline(tctx, input.ID, input.Body, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil && beforeDet != nil {
			b, a := beforeDet.Change, det.Change
			_ = s.govSvc.RecordFieldDiffs(tctx, "change", strconv.FormatInt(a.ID, 10), a.ChangeNo, claims.UserID, claims.Username, "UPDATE", []governance.FieldChange{
				{FieldKey: "title", FieldLabel: "变更标题", OldValue: b.Title, NewValue: a.Title},
				{FieldKey: "description", FieldLabel: "变更说明", OldValue: b.Description, NewValue: a.Description},
				{FieldKey: "priority", FieldLabel: "优先级", OldValue: b.Priority, NewValue: a.Priority},
				{FieldKey: "impact", FieldLabel: "影响度", OldValue: b.Impact, NewValue: a.Impact},
				{FieldKey: "urgency", FieldLabel: "紧迫度", OldValue: b.Urgency, NewValue: a.Urgency},
				{FieldKey: "locationSite", FieldLabel: "变更地点", OldValue: b.LocationSite, NewValue: a.LocationSite},
				{FieldKey: "changeReason", FieldLabel: "变更原因", OldValue: b.ChangeReason, NewValue: a.ChangeReason},
				{FieldKey: "implementationPlan", FieldLabel: "实施方案", OldValue: b.ImplementationPlan, NewValue: a.ImplementationPlan},
				{FieldKey: "rollbackPlan", FieldLabel: "回退方案", OldValue: b.RollbackPlan, NewValue: a.RollbackPlan},
				{FieldKey: "plannedStartUtc", FieldLabel: "计划开始时间", OldValue: b.PlannedStartUTC, NewValue: a.PlannedStartUTC},
				{FieldKey: "plannedEndUtc", FieldLabel: "计划结束时间", OldValue: b.PlannedEndUTC, NewValue: a.PlannedEndUTC},
			}, time.Now().UTC())
		}
		out := &ChangeDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "batch-stage-change-cis",
		Method:      http.MethodPost,
		Path:        "/api/v1/changes/{id}/stage-cis",
		Summary:     "Batch associate multiple CMDB CIs into chg_ci_attr_staging at once",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *BatchStageCIsHTTPInput) (*ChangeDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		det, err := s.changeSvc.BatchStageCIs(tctx, input.ID, input.Body.CIIDs, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ChangeDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "add-change-activity",
		Method:      http.MethodPost,
		Path:        "/api/v1/changes/{id}/activities",
		Summary:     "Append a public or internal work note to a Change Request",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *AddChangeActivityHTTPInput) (*ChangeActivityOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		act, err := s.changeSvc.AddActivity(tctx, input.ID, claims.Username, "NOTE", input.Body.Visibility, input.Body.Content, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ChangeActivityOutput{}
		out.Body.Activity = *act
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "list-change-templates",
		Method:      http.MethodGet,
		Path:        "/api/v1/changes/templates",
		Summary:     "List Public change templates plus the caller's own Personal change templates",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *ListChangeTemplatesInput) (*ListChangeTemplatesOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		list, err := s.changeSvc.ListTemplates(tctx, claims.UserID, input.Scope)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListChangeTemplatesOutput{}
		out.Body.Templates = list
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-change-template",
		Method:      http.MethodPost,
		Path:        "/api/v1/changes/templates",
		Summary:     "Create a new Personal or Public Change Template",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *CreateChangeTemplateHTTPInput) (*ChangeTemplateOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		tpl, err := s.changeSvc.CreateTemplate(tctx, input.Body, claims.UserID, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ChangeTemplateOutput{}
		out.Body.Template = *tpl
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "save-change-as-template",
		Method:      http.MethodPost,
		Path:        "/api/v1/changes/{id}/save-template",
		Summary:     "Save an existing Change Request (with its multi-CI links & plans) as a Personal or Public Template",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *SaveChangeAsTemplateHTTPInput) (*ChangeTemplateOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		tpl, err := s.changeSvc.SaveChangeAsTemplate(tctx, input.ID, input.Body, claims.UserID, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ChangeTemplateOutput{}
		out.Body.Template = *tpl
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-change-template",
		Method:      http.MethodDelete,
		Path:        "/api/v1/changes/templates/{id}",
		Summary:     "Delete a Change Template owned by caller (or any template for admins)",
		Tags:        []string{"Change Management & CMDB Staging"},
	}, func(ctx context.Context, input *DeleteChangeTemplateHTTPInput) (*AdminDeleteAnnouncementOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "change", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		if err := s.changeSvc.DeleteTemplate(tctx, input.ID, claims.UserID, isAdminRole(claims)); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AdminDeleteAnnouncementOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// =========================================================================
	// 2. PURE-GO AI GATEWAY, PII REDACTION, ZERO-PRIVILEGE MCP & TOPOLOGY RCA
	// =========================================================================

	huma.Register(s.api, huma.Operation{
		OperationID: "get-ai-gateway-config",
		Method:      http.MethodGet,
		Path:        "/api/v1/ai/gateway/config",
		Summary:     "Get tenant 3-tier AI Gateway & PII redaction configuration",
		Tags:        []string{"AI Gateway, MCP & Topology RCA"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*AIGatewayConfigOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "ai", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		cfg, err := s.aiEngine.GetGatewayConfig(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &AIGatewayConfigOutput{}
		out.Body.Config = *cfg
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "admin-update-ai-gateway-config",
		Method:      http.MethodPut,
		Path:        "/api/v1/admin/ai/gateway/config",
		Summary:     "Admin: configure 3-tier AI model router and PII redaction policy",
		Tags:        []string{"AI Gateway, MCP & Topology RCA"},
	}, func(ctx context.Context, input *UpsertAIGatewayConfigInput) (*AIGatewayConfigOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		cfg, err := s.aiEngine.UpsertGatewayConfig(tctx, input.Body, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AIGatewayConfigOutput{}
		out.Body.Config = *cfg
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "ai-gateway-complete",
		Method:      http.MethodPost,
		Path:        "/api/v1/ai/gateway/complete",
		Summary:     "Route prompt through 3-tier AI Gateway with real-time PII redaction audit",
		Tags:        []string{"AI Gateway, MCP & Topology RCA"},
	}, func(ctx context.Context, input *AICompleteHTTPInput) (*AICompleteHTTPOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "ai", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		res, err := s.aiEngine.RouteCompletion(tctx, input.Body)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		_, _ = s.aiEngine.RecordTokenUsage(tctx, ai.RecordTokenUsageInput{
			ModelName:        res.SelectedModel,
			Provider:         res.ProviderMode,
			DeploymentType:   "PUBLIC",
			UserID:           claims.UserID,
			Username:         claims.Username,
			UserDisplayName:  claims.Username,
			ModuleKey:        "ai_rca",
			WorkflowKey:      "ai.gateway_completion",
			WorkflowName:     "AI Gateway 推理路由",
			RecordRef:        res.Tier,
			Operation:        "GATEWAY_" + res.Tier,
			PromptTokens:     256 + len(input.Body.Prompt)*2,
			CompletionTokens: 180 + len(res.OutputText),
			LatencyMS:        int(res.ElapsedMS),
			Status:           "SUCCESS",
		})
		out := &AICompleteHTTPOutput{}
		out.Body.Result = *res
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "list-mcp-tools",
		Method:      http.MethodGet,
		Path:        "/api/v1/ai/mcp/tools",
		Summary:     "List built-in Zero-Privilege MCP tools across L0/L1/L2 HITL risk tiers",
		Tags:        []string{"AI Gateway, MCP & Topology RCA"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListMCPToolsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "mcp", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		out := &ListMCPToolsOutput{}
		out.Body.Tools = ai.ListMCPTools()
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "invoke-mcp-tool",
		Method:      http.MethodPost,
		Path:        "/api/v1/ai/mcp/invoke",
		Summary:     "Invoke an MCP tool with caller's Zero-Privilege PermissionEnvelope (L2 tools require HITL confirmation)",
		Tags:        []string{"AI Gateway, MCP & Topology RCA"},
	}, func(ctx context.Context, input *InvokeMCPToolHTTPInput) (*InvokeMCPToolHTTPOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "mcp", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		env := s.buildPermissionEnvelope(tctx, claims)
		res, err := s.aiEngine.InvokeMCPTool(tctx, env, input.Body.ToolName, input.Body.Args, time.Now().UTC())
		if err != nil {
			return nil, huma.Error403Forbidden(err.Error())
		}
		out := &InvokeMCPToolHTTPOutput{}
		out.Body.Result = *res
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "list-mcp-approvals",
		Method:      http.MethodGet,
		Path:        "/api/v1/ai/mcp/approvals",
		Summary:     "List L2 HITL MCP tool calls awaiting or completed human confirmation",
		Tags:        []string{"AI Gateway, MCP & Topology RCA"},
	}, func(ctx context.Context, input *ListMCPApprovalsInput) (*ListMCPApprovalsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "mcp", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		list, err := s.aiEngine.ListMCPApprovals(tctx, input.Status)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListMCPApprovalsOutput{}
		out.Body.Approvals = list
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "decide-mcp-approval",
		Method:      http.MethodPost,
		Path:        "/api/v1/ai/mcp/approvals/{id}/decide",
		Summary:     "Approve (and execute) or reject an L2 HITL MCP tool invocation",
		Tags:        []string{"AI Gateway, MCP & Topology RCA"},
	}, func(ctx context.Context, input *DecideMCPApprovalHTTPInput) (*DecideMCPApprovalHTTPOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "mcp", "write") {
			return nil, huma.Error403Forbidden("engineer or admin permission required for HITL decision")
		}
		rec, err := s.aiEngine.DecideMCPApproval(tctx, input.ID, input.Body.Approve, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DecideMCPApprovalHTTPOutput{}
		out.Body.Approval = *rec
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "analyze-topology-rca",
		Method:      http.MethodPost,
		Path:        "/api/v1/ai/rca/topology",
		Summary:     "Run Two-Stage Hybrid Topology RCA (Go spatio-temporal pruning + Anti-Hallucination DB citation verification)",
		Tags:        []string{"AI Gateway, MCP & Topology RCA"},
	}, func(ctx context.Context, input *TopologyRCAHTTPInput) (*TopologyRCAHTTPOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "ai", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		res, err := s.aiEngine.AnalyzeTopologyRCA(tctx, input.Body, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		_, _ = s.aiEngine.RecordTokenUsage(tctx, ai.RecordTokenUsageInput{
			ModelName:        "DeepSeek-V3 (公网推理)",
			Provider:         "DEEPSEEK",
			DeploymentType:   "PUBLIC",
			UserID:           claims.UserID,
			Username:         claims.Username,
			UserDisplayName:  claims.Username,
			ModuleKey:        "ai_rca",
			WorkflowKey:      "ai.topology_rca",
			WorkflowName:     "两阶段拓扑根因分析",
			RecordRef:        res.TargetCICode,
			Operation:        "TOPOLOGY_RCA",
			PromptTokens:     2850,
			CompletionTokens: 960,
			LatencyMS:        int(res.Stage1PruningMS + res.Stage2SynthesisMS),
			Status:           "SUCCESS",
		})
		out := &TopologyRCAHTTPOutput{}
		out.Body.Result = *res
		return out, nil
	})

	// =========================================================================
	// 3. FIVE-GATE VIBECODING DECLARATIVE LOW-CODE FACTORY
	// =========================================================================

	huma.Register(s.api, huma.Operation{
		OperationID: "list-vibecoding-sessions",
		Method:      http.MethodGet,
		Path:        "/api/v1/vibecoding/sessions",
		Summary:     "List recent Five-Gate Vibecoding synthesis & publish sessions",
		Tags:        []string{"Five-Gate Vibecoding"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListVibeSessionsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required for Vibecoding studio")
		}
		list, err := s.vibeEngine.ListSessions(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListVibeSessionsOutput{}
		out.Body.Sessions = list
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "generate-vibecoding-bundle",
		Method:      http.MethodPost,
		Path:        "/api/v1/vibecoding/generate",
		Summary:     "Synthesize and verify a declarative Bundle + Workflow through all 5 Vibecoding Gates (with DB Rollback sandbox)",
		Tags:        []string{"Five-Gate Vibecoding"},
	}, func(ctx context.Context, input *GenerateVibeHTTPInput) (*VibeSessionOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required for Vibecoding synthesis")
		}
		sess, err := s.vibeEngine.GenerateAndVerify(tctx, input.Body, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.aiEngine != nil {
			_, _ = s.aiEngine.RecordTokenUsage(tctx, ai.RecordTokenUsageInput{
				ModelName:        "Ollama Qwen2.5-14B (本地私有化)",
				Provider:         "OLLAMA",
				DeploymentType:   "LOCAL",
				UserID:           claims.UserID,
				Username:         claims.Username,
				UserDisplayName:  claims.Username,
				ModuleKey:        "vibecoding",
				WorkflowKey:      "studio.vibecoding_5gate",
				WorkflowName:     "五道闸门应用生成流水线",
				RecordRef:        sess.TargetBundleID,
				Operation:        "VIBECODING_GENERATE",
				PromptTokens:     3600,
				CompletionTokens: 1750,
				LatencyMS:        1120,
				Status:           "SUCCESS",
			})
		}
		out := &VibeSessionOutput{}
		out.Body.Session = *sess
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "publish-vibecoding-session",
		Method:      http.MethodPost,
		Path:        "/api/v1/vibecoding/sessions/{id}/publish",
		Summary:     "Gate 5 Hot-Switch: publish a verified Vibecoding session's workflow into production",
		Tags:        []string{"Five-Gate Vibecoding"},
	}, func(ctx context.Context, input *PublishVibeSessionInput) (*VibeSessionOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to publish Vibecoding artifacts")
		}
		sess, err := s.vibeEngine.PublishSession(tctx, input.ID, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &VibeSessionOutput{}
		out.Body.Session = *sess
		return out, nil
	})
}
