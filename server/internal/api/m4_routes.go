package api

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"ops-platform/server/internal/kernel/catalog"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/workflow"
)

// --- M4 Service Catalog & Workflow Engine Huma DTOs ---

type ListCatalogItemsInput struct {
	Authorization string `header:"Authorization"`
	Category      string `query:"category" doc:"Optional category filter (DATABASE, NETWORK, INCIDENT, ACCESS)"`
}

type ListCatalogItemsOutput struct {
	Body struct {
		TenantID int64                 `json:"tenantId"`
		Items    []catalog.CatalogItem `json:"items"`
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
		TenantID int64                    `json:"tenantId"`
		Requests []catalog.ServiceRequest `json:"requests"`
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

func (s *Server) registerM4Routes() {
	// 1. DWPC Service Catalog Items
	huma.Register(s.api, huma.Operation{
		OperationID: "list-catalog-items",
		Method:      http.MethodGet,
		Path:        "/api/v1/catalog/items",
		Summary:     "List bilingual DWPC service catalog items with conditional dynamic questionnaires",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *ListCatalogItemsInput) (*ListCatalogItemsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "catalog", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		items, err := s.catalogSvc.ListItems(tctx, input.Category)
		if err != nil {
			return nil, huma.Error500InternalServerError("list catalog items failed", err)
		}
		out := &ListCatalogItemsOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.Items = items
		return out, nil
	})

	// 2. Submit Dynamic Questionnaire -> Spawn Request + Optional Incident + Immutable Workflow Instance
	huma.Register(s.api, huma.Operation{
		OperationID: "submit-catalog-request",
		Method:      http.MethodPost,
		Path:        "/api/v1/catalog/requests",
		Summary:     "Submit dynamic service catalog questionnaire and launch bound 7-node workflow",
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

	// 3. List Submitted Service Requests
	huma.Register(s.api, huma.Operation{
		OperationID: "list-catalog-requests",
		Method:      http.MethodGet,
		Path:        "/api/v1/catalog/requests",
		Summary:     "List submitted service catalog requests with live workflow fulfillment status",
		Tags:        []string{"Service Catalog & Workflow"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListCatalogRequestsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "catalog", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		reqs, err := s.catalogSvc.ListRequests(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("list catalog requests failed", err)
		}
		out := &ListCatalogRequestsOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.Requests = reqs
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

	// 8. Get Live Workflow Instance Detail (Tokens, Tasks, Step Logs, Bound Immutable DAG)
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

	// 9. Async Webhook Connector Callback Resume (Zero Goroutine Blocking)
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

	// 10. List Workflow User Tasks (Approval & Sub-Task Inbox)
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

	// 11. Chinese Approval & Task Action (APPROVE / REJECT / RETURN / ADD_BEFORE / ADD_AFTER / DELEGATE)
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

	// 12. Live 200ms Goja Transform Sandbox Tester (for React Flow Connector Inspector)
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
}
