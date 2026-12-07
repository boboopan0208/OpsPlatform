package api

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"ops-platform/server/internal/kernel/governance"
)

// --- Universal Task Management, Global Audit Trail & Auto-Extensible Module RBAC DTOs ---

type ListTasksHTTPInput struct {
	Authorization string `header:"Authorization"`
	ModuleKey     string `query:"moduleKey"`
	RecordID      string `query:"recordId"`
}

type ListTasksHTTPOutput struct {
	Body struct {
		Tasks []governance.TaskDTO `json:"tasks"`
	}
}

type CreateTaskHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          governance.CreateTaskInput
}

type TaskHTTPOutput struct {
	Body struct {
		Task governance.TaskDTO `json:"task"`
	}
}

type UpdateTaskHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          governance.UpdateTaskInput
}

type ReorderTasksHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		ModuleKey string                     `json:"moduleKey" required:"true"`
		RecordID  string                     `json:"recordId" required:"true"`
		Items     []governance.TaskOrderItem `json:"items" required:"true"`
	}
}

type ListAuditLogsHTTPInput struct {
	Authorization string `header:"Authorization"`
	ModuleKey     string `query:"moduleKey"`
	RecordID      string `query:"recordId"`
	Limit         int    `query:"limit"`
}

type ListAuditLogsHTTPOutput struct {
	Body struct {
		Logs []governance.AuditLogDTO `json:"logs"`
	}
}

type RoleModuleMatrixHTTPOutput struct {
	Body struct {
		Matrix governance.RoleModuleMatrixDTO `json:"matrix"`
	}
}

type SaveRoleModulePermsHTTPInput struct {
	Authorization string `header:"Authorization"`
	RoleCode      string `path:"roleCode"`
	Body          struct {
		Permissions []governance.ModulePermDTO `json:"permissions" required:"true"`
	}
}

// dynamicBundleModules discovers any custom/non-core Bundles currently loaded in the Registry
// so future modules automatically appear inside the Role Module Permission Matrix.
func (s *Server) dynamicBundleModules() []governance.ModuleDescriptor {
	if s.registry == nil {
		return nil
	}
	bundles := s.registry.List()
	var extra []governance.ModuleDescriptor
	knownCore := map[string]bool{
		"cmdb.core":     true,
		"itsm.incident": true,
		"itsm.change":   true,
	}
	for _, b := range bundles {
		if knownCore[b.Manifest.ID] {
			continue
		}
		nameZh := b.Manifest.DisplayName.ZhCN
		if strings.TrimSpace(nameZh) == "" {
			nameZh = b.Manifest.ID
		}
		nameEn := b.Manifest.DisplayName.EnUS
		if strings.TrimSpace(nameEn) == "" {
			nameEn = nameZh
		}
		extra = append(extra, governance.ModuleDescriptor{
			Key:     "bundle:" + b.Manifest.ID,
			Portal:  "ops",
			GroupZh: "动态扩展应用包 (Bundles)",
			GroupEn: "Dynamic Bundles",
			NameZh:  nameZh,
			NameEn:  nameEn,
			Source:  "BUNDLE",
		})
	}
	return extra
}

func (s *Server) registerGovernanceRoutes() {
	// =========================================================================
	// 1. Universal Plug-and-Play Task Management (/api/v1/tasks)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "list-tasks",
		Method:      http.MethodGet,
		Path:        "/api/v1/tasks",
		Summary:     "List ordered tasks associated with any module record (incident, change, service_request, cmdb_ci, etc.)",
		Tags:        []string{"Tasks & Audit"},
	}, func(ctx context.Context, input *ListTasksHTTPInput) (*ListTasksHTTPOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		tasks, err := s.govSvc.ListTasks(tctx, input.ModuleKey, input.RecordID)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListTasksHTTPOutput{}
		out.Body.Tasks = tasks
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-task",
		Method:      http.MethodPost,
		Path:        "/api/v1/tasks",
		Summary:     "Create a task with description, assignee, status, planned start/end, actual completion time, and integer sequence number",
		Tags:        []string{"Tasks & Audit"},
	}, func(ctx context.Context, input *CreateTaskHTTPInput) (*TaskHTTPOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		task, err := s.govSvc.CreateTask(tctx, input.Body, claims.UserID, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &TaskHTTPOutput{}
		out.Body.Task = *task
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-task",
		Method:      http.MethodPatch,
		Path:        "/api/v1/tasks/{id}",
		Summary:     "Edit task fields (description, assignee, status, planned/actual timestamps, integer seqNo)",
		Tags:        []string{"Tasks & Audit"},
	}, func(ctx context.Context, input *UpdateTaskHTTPInput) (*TaskHTTPOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		task, err := s.govSvc.UpdateTask(tctx, input.ID, input.Body, claims.UserID, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &TaskHTTPOutput{}
		out.Body.Task = *task
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-task",
		Method:      http.MethodDelete,
		Path:        "/api/v1/tasks/{id}",
		Summary:     "Delete a task from a module record",
		Tags:        []string{"Tasks & Audit"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if err := s.govSvc.DeleteTask(tctx, input.ID, claims.UserID, claims.Username, time.Now().UTC()); err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "reorder-tasks",
		Method:      http.MethodPut,
		Path:        "/api/v1/tasks/reorder",
		Summary:     "Reorder tasks via drag-and-drop or manual integer sequence numbers",
		Tags:        []string{"Tasks & Audit"},
	}, func(ctx context.Context, input *ReorderTasksHTTPInput) (*ListTasksHTTPOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		tasks, err := s.govSvc.ReorderTasks(tctx, input.Body.ModuleKey, input.Body.RecordID, input.Body.Items, claims.UserID, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ListTasksHTTPOutput{}
		out.Body.Tasks = tasks
		return out, nil
	})

	// =========================================================================
	// 2. Global Field-Level Audit Trail (/api/v1/audit-logs)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "list-audit-logs",
		Method:      http.MethodGet,
		Path:        "/api/v1/audit-logs",
		Summary:     "Query global field-level audit logs (when, who, oldValue -> newValue) for any module/record",
		Tags:        []string{"Tasks & Audit"},
	}, func(ctx context.Context, input *ListAuditLogsHTTPInput) (*ListAuditLogsHTTPOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		logs, err := s.govSvc.ListAuditLogs(tctx, input.ModuleKey, input.RecordID, input.Limit)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListAuditLogsHTTPOutput{}
		out.Body.Logs = logs
		return out, nil
	})

	// =========================================================================
	// 3. Auto-Extensible Module-Level Role Permission Matrix (/api/v1/iam/*)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "get-iam-module-matrix",
		Method:      http.MethodGet,
		Path:        "/api/v1/iam/module-matrix",
		Summary:     "Get all registered platform + dynamic Bundle modules and role-level View/Create/Edit permissions",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*RoleModuleMatrixHTTPOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		mat, err := s.govSvc.ListRoleModuleMatrix(tctx, s.dynamicBundleModules())
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &RoleModuleMatrixHTTPOutput{}
		out.Body.Matrix = *mat
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "save-iam-role-module-matrix",
		Method:      http.MethodPut,
		Path:        "/api/v1/iam/roles/{roleCode}/matrix",
		Summary:     "Admin: save granular View/Create/Edit module permissions for a role",
		Tags:        []string{"Auth & IAM"},
	}, func(ctx context.Context, input *SaveRoleModulePermsHTTPInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to modify role permissions")
		}
		if err := s.govSvc.SaveRoleModulePermissions(tctx, input.RoleCode, input.Body.Permissions, claims.UserID, claims.Username, time.Now().UTC()); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		return out, nil
	})
}
