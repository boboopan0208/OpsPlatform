package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"
	"github.com/danielgtaylor/huma/v2"

	"ops-platform/server/internal/kernel/ai"
	"ops-platform/server/internal/kernel/attachment"
	"ops-platform/server/internal/kernel/auth"
	"ops-platform/server/internal/kernel/calendar"
	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/governance"
	"ops-platform/server/internal/kernel/integration"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/report"
	"ops-platform/server/internal/kernel/workflow"
)

// --- DTOs for Workflow Delete, Module Bindings, Attachments, CMDB Detail/Explorer, Enterprise Org & Work Calendar ---

type DeleteWorkflowDefInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type ListModuleBindingsInput struct {
	Authorization string `header:"Authorization"`
	ModuleKey     string `query:"moduleKey" doc:"Optional filter: incident | change | service_request"`
}

type ListModuleBindingsOutput struct {
	Body struct {
		Bindings []workflow.ModuleWorkflowBinding `json:"bindings"`
	}
}

type UpsertModuleBindingInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		ModuleKey   string `json:"moduleKey" required:"true"`
		SubKey      string `json:"subKey,omitempty"`
		WorkflowKey string `json:"workflowKey" required:"true"`
		AutoLaunch  bool   `json:"autoLaunch,omitempty"`
	}
}

type ModuleBindingOutput struct {
	Body struct {
		Binding workflow.ModuleWorkflowBinding `json:"binding"`
	}
}

type LaunchIncidentWorkflowInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		WorkflowKey string `json:"workflowKey,omitempty"`
	}
}

type LaunchIncidentWorkflowOutput struct {
	Body struct {
		IncidentID   string                  `json:"incidentId"`
		WorkflowKey  string                  `json:"workflowKey"`
		Instance     workflow.InstanceDetail `json:"instance"`
	}
}

type ListAttachmentsInput struct {
	Authorization string `header:"Authorization"`
	EntityType    string `query:"entityType" required:"true"`
	RecordID      string `query:"recordId" required:"true"`
}

type ListAttachmentsOutput struct {
	Body struct {
		Attachments []attachment.AttachmentDTO `json:"attachments"`
		MaxFiles    int                        `json:"maxFiles"`
		MaxSizeMB   int                        `json:"maxSizeMb"`
	}
}

type DeleteAttachmentInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type CMDBCIIDInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type CMDBCIDetailOutput struct {
	Body struct {
		Detail        cmdb.CIDetailDTO `json:"detail"`
		ServerTimeUTC string           `json:"serverTimeUtc"`
	}
}

type UpdateCMDBCIInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          cmdb.UpdateCIInput
}

type AddCMDBCIActivityInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		ActivityType string `json:"activityType,omitempty"`
		Content      string `json:"content" required:"true"`
	}
}

type CMDBCIActivityOutput struct {
	Body struct {
		Activity cmdb.CIActivityDTO `json:"activity"`
	}
}

type LinkCMDBCIRecordInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		TargetType   string `json:"targetType" required:"true"`
		TargetID     string `json:"targetId" required:"true"`
		TargetNo     string `json:"targetNo" required:"true"`
		TargetTitle  string `json:"targetTitle" required:"true"`
		RelationType string `json:"relationType,omitempty"`
	}
}

type CMDBCIRecordLinkOutput struct {
	Body struct {
		Link cmdb.CIRecordLinkDTO `json:"link"`
	}
}

type UnlinkCMDBChildInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	LinkID        int64  `path:"linkId"`
}

type LinkCMDBCIPersonInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		PersonType string `json:"personType" required:"true"`
		TargetID   int64  `json:"targetId" required:"true"`
		TargetName string `json:"targetName" required:"true"`
		RoleLabel  string `json:"roleLabel,omitempty"`
	}
}

type CMDBCIPersonLinkOutput struct {
	Body struct {
		Link cmdb.CIPersonLinkDTO `json:"link"`
	}
}

type CMDBSubgraphInput struct {
	Authorization string `header:"Authorization"`
	CIID          int64  `path:"ciId"`
	Hops          int    `query:"hops"`
}

type CMDBSubgraphOutput struct {
	Body struct {
		Subgraph      cmdb.CenteredSubgraphResult `json:"subgraph"`
		ServerTimeUTC string                      `json:"serverTimeUtc"`
	}
}

// --- Enterprise Org Hierarchy DTOs ---

type CompanyDTO struct {
	ID              int64             `json:"id"`
	Code            string            `json:"code"`
	Name            metadata.I18nText `json:"name"`
	CompanyType     string            `json:"companyType"`
	DefaultTimezone string            `json:"defaultTimezone"`
	Status          string            `json:"status"`
}

type EnterpriseSiteDTO struct {
	ID         int64             `json:"id"`
	CompanyID  int64             `json:"companyId"`
	Code       string            `json:"code"`
	Name       metadata.I18nText `json:"name"`
	RegionCode string            `json:"regionCode"`
	SiteGroup  string            `json:"siteGroup"`
	Timezone   string            `json:"timezone"`
}

type EnterpriseOrgUnitDTO struct {
	ID        int64             `json:"id"`
	CompanyID int64             `json:"companyId"`
	ParentID  int64             `json:"parentId"`
	OrgPath   string            `json:"orgPath"`
	Code      string            `json:"code"`
	Name      metadata.I18nText `json:"name"`
	SiteID    int64             `json:"siteId"`
}

type EnterpriseSupportGroupDTO struct {
	ID           int64             `json:"id"`
	OrgUnitID    int64             `json:"orgUnitId"`
	Code         string            `json:"code"`
	Name         metadata.I18nText `json:"name"`
	SiteID       int64             `json:"siteId"`
	ScheduleID   int64             `json:"scheduleId"`
	ScheduleName metadata.I18nText `json:"scheduleName"`
	MemberCount  int               `json:"memberCount"`
}

type EnterpriseUserDTO struct {
	ID                int64             `json:"id"`
	CompanyID         int64             `json:"companyId"`
	Username          string            `json:"username"`
	Email             string            `json:"email"`
	DisplayName       metadata.I18nText `json:"displayName"`
	OrgUnitID         int64             `json:"orgUnitId"`
	SiteID            int64             `json:"siteId"`
	PreferredTimezone string            `json:"preferredTimezone"`
	PreferredLocale   string            `json:"preferredLocale"`
	JobTitle          string            `json:"jobTitle"`
	Phone             string            `json:"phone"`
	Status            string            `json:"status"`
	Roles             []string          `json:"roles"`
	HasPassword       bool              `json:"hasPassword"`
	PasswordMasked    string            `json:"passwordMasked"`
}

type EnterpriseRoleDTO struct {
	ID          int64             `json:"id"`
	RoleCode    string            `json:"roleCode"`
	Name        metadata.I18nText `json:"name"`
	Description metadata.I18nText `json:"description"`
	Permissions []string          `json:"permissions"`
	IsSystem    bool              `json:"isSystem"`
}

type EnterpriseRoleBindingDTO struct {
	ID          int64  `json:"id"`
	SubjectType string `json:"subjectType"`
	SubjectID   int64  `json:"subjectId"`
	RoleCode    string `json:"roleCode"`
	ScopeType   string `json:"scopeType"`
	ScopeValue  string `json:"scopeValue"`
}

type OrgHierarchyOutput struct {
	Body struct {
		TenantID      int64                       `json:"tenantId"`
		Companies     []CompanyDTO                `json:"companies"`
		Sites         []EnterpriseSiteDTO         `json:"sites"`
		OrgUnits      []EnterpriseOrgUnitDTO      `json:"orgUnits"`
		SupportGroups []EnterpriseSupportGroupDTO `json:"supportGroups"`
		Users         []EnterpriseUserDTO         `json:"users"`
		Roles         []EnterpriseRoleDTO         `json:"roles"`
		RoleBindings  []EnterpriseRoleBindingDTO  `json:"roleBindings"`
		ServerTimeUTC string                      `json:"serverTimeUtc"`
	}
}

type CreateCompanyInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		Code            string            `json:"code" required:"true"`
		Name            metadata.I18nText `json:"name" required:"true"`
		CompanyType     string            `json:"companyType,omitempty"`
		DefaultTimezone string            `json:"defaultTimezone,omitempty"`
	}
}

type CreateSiteInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		CompanyID  int64             `json:"companyId,omitempty"`
		Code       string            `json:"code" required:"true"`
		Name       metadata.I18nText `json:"name" required:"true"`
		RegionCode string            `json:"regionCode" required:"true"`
		SiteGroup  string            `json:"siteGroup,omitempty"`
		Timezone   string            `json:"timezone" required:"true"`
	}
}

type CreateOrgUnitInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		CompanyID int64             `json:"companyId,omitempty"`
		ParentID  int64             `json:"parentId,omitempty"`
		Code      string            `json:"code" required:"true"`
		Name      metadata.I18nText `json:"name" required:"true"`
		SiteID    int64             `json:"siteId,omitempty"`
	}
}

type CreateSupportGroupInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		OrgUnitID  int64             `json:"orgUnitId" required:"true"`
		Code       string            `json:"code" required:"true"`
		Name       metadata.I18nText `json:"name" required:"true"`
		SiteID     int64             `json:"siteId" required:"true"`
		ScheduleID int64             `json:"scheduleId" required:"true"`
	}
}

type UpdateSupportGroupInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Name       *metadata.I18nText `json:"name,omitempty"`
		OrgUnitID  *int64             `json:"orgUnitId,omitempty"`
		SiteID     *int64             `json:"siteId,omitempty"`
		ScheduleID *int64             `json:"scheduleId,omitempty"`
	}
}

type CreateOrgUserInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		CompanyID         int64             `json:"companyId,omitempty"`
		Username          string            `json:"username" required:"true"`
		Email             string            `json:"email" required:"true"`
		DisplayName       metadata.I18nText `json:"displayName" required:"true"`
		Password          string            `json:"password,omitempty"`
		OrgUnitID         int64             `json:"orgUnitId,omitempty"`
		SiteID            int64             `json:"siteId,omitempty"`
		SupportGroupID    int64             `json:"supportGroupId,omitempty"`
		PreferredTimezone string            `json:"preferredTimezone,omitempty"`
		JobTitle          string            `json:"jobTitle,omitempty"`
		Phone             string            `json:"phone,omitempty"`
		RoleCode          string            `json:"roleCode,omitempty"`
		RoleCodes         []string          `json:"roleCodes,omitempty"`
		ScopeType         string            `json:"scopeType,omitempty"`
		ScopeValue        string            `json:"scopeValue,omitempty"`
	}
}

type UpdateOrgUserInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		CompanyID         *int64             `json:"companyId,omitempty"`
		Email             *string            `json:"email,omitempty"`
		DisplayName       *metadata.I18nText `json:"displayName,omitempty"`
		Password          *string            `json:"password,omitempty"`
		OrgUnitID         *int64             `json:"orgUnitId,omitempty"`
		SiteID            *int64             `json:"siteId,omitempty"`
		SupportGroupID    *int64             `json:"supportGroupId,omitempty"`
		PreferredTimezone *string            `json:"preferredTimezone,omitempty"`
		JobTitle          *string            `json:"jobTitle,omitempty"`
		Phone             *string            `json:"phone,omitempty"`
		Status            *string            `json:"status,omitempty"`
		RoleCode          *string            `json:"roleCode,omitempty"`
		RoleCodes         *[]string          `json:"roleCodes,omitempty"`
	}
}

type CreateRoleInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		RoleCode    string            `json:"roleCode" required:"true"`
		Name        metadata.I18nText `json:"name" required:"true"`
		Description metadata.I18nText `json:"description,omitempty"`
		Permissions []string          `json:"permissions,omitempty"`
	}
}

type CreateRoleBindingInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		SubjectType string `json:"subjectType,omitempty"`
		SubjectID   int64  `json:"subjectId" required:"true"`
		RoleCode    string `json:"roleCode" required:"true"`
		ScopeType   string `json:"scopeType,omitempty"`
		ScopeValue  string `json:"scopeValue,omitempty"`
	}
}

type EntityIDPathInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type CreateWorkScheduleInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		Code         string                           `json:"code" required:"true"`
		Name         metadata.I18nText                `json:"name" required:"true"`
		Timezone     string                           `json:"timezone" required:"true"`
		WeeklyShifts map[string][]calendar.ShiftSegment `json:"weeklyShifts" required:"true"`
	}
}

type UpdateWorkScheduleInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		Name         *metadata.I18nText                `json:"name,omitempty"`
		Timezone     *string                           `json:"timezone,omitempty"`
		WeeklyShifts map[string][]calendar.ShiftSegment `json:"weeklyShifts,omitempty"`
	}
}

type CreateScheduleOverrideInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          struct {
		OverrideDate string                  `json:"overrideDate" required:"true"`
		OverrideType string                  `json:"overrideType" required:"true"` // HOLIDAY | MAKEUP_WORKDAY | CUSTOM_SHIFT
		Shifts       []calendar.ShiftSegment `json:"shifts,omitempty"`
		Reason       metadata.I18nText       `json:"reason" required:"true"`
	}
}

type GenericOKOutput struct {
	Body struct {
		OK bool   `json:"ok"`
		ID int64  `json:"id,omitempty"`
	}
}

type ListReportsInput struct {
	Authorization string `header:"Authorization"`
	ModuleKey     string `query:"moduleKey" doc:"Optional module filter: overview | incident | change | service_request | cmdb"`
}

type ListReportsOutput struct {
	Body struct {
		Reports []report.ReportDefinitionDTO `json:"reports"`
	}
}

type CreateReportInput struct {
	Authorization string `header:"Authorization"`
	Body          report.UpsertReportInput
}

type UpdateReportInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          report.UpsertReportInput
}

type ReportDefOutput struct {
	Body struct {
		Report report.ReportDefinitionDTO `json:"report"`
	}
}

type RunReportOutput struct {
	Body struct {
		Execution report.ReportExecutionDTO `json:"execution"`
	}
}

type UpdateCMDBClassInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          cmdb.UpdateClassInput
}

type GlobalSearchInput struct {
	Authorization string `header:"Authorization"`
	Q             string `query:"q" doc:"Fuzzy search query across tickets, changes, requests, CIs, workflows, reports"`
}

type GlobalSearchHitDTO struct {
	ModuleKey string `json:"moduleKey"` // incidents | changes | requests | cmdb | workflow | reports
	RecordID  string `json:"recordId"`
	Code      string `json:"code"`
	Title     string `json:"title"`
	Status    string `json:"status"`
	Extra     string `json:"extra"`
}

type GlobalSearchOutput struct {
	Body struct {
		Query string               `json:"query"`
		Total int                  `json:"total"`
		Hits  []GlobalSearchHitDTO `json:"hits"`
	}
}

type ListAIModelsOutput struct {
	Body struct {
		Models []ai.ModelConfigDTO `json:"models"`
	}
}

type CreateAIModelInput struct {
	Authorization string `header:"Authorization"`
	Body          ai.UpsertModelConfigInput
}

type UpdateAIModelInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          ai.UpsertModelConfigInput
}

type AIModelOutput struct {
	Body struct {
		Model ai.ModelConfigDTO `json:"model"`
	}
}

type AIModelIDInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
}

type AIModelTestOutput struct {
	Body struct {
		Result ai.ModelTestResultDTO `json:"result"`
	}
}

type AIUsageAnalyticsInput struct {
	Authorization string `header:"Authorization"`
	StartDate     string `query:"startDate" doc:"Optional start date YYYY-MM-DD"`
	EndDate       string `query:"endDate" doc:"Optional end date YYYY-MM-DD"`
	Granularity   string `query:"granularity" doc:"day | week | month"`
	ModelName     string `query:"modelName" doc:"Optional model name filter"`
	UserID        int64  `query:"userId" doc:"Optional user ID filter"`
	ModuleKey     string `query:"moduleKey" doc:"Optional module key filter"`
	WorkflowKey   string `query:"workflowKey" doc:"Optional workflow key filter"`
	Q             string `query:"q" doc:"Optional keyword filter"`
}

type AIUsageAnalyticsOutput struct {
	Body struct {
		Summary ai.UsageAnalyticsSummaryDTO `json:"summary"`
	}
}

// --- Active Directory & Notification Engine HTTP DTOs ---

type ListDirectoriesOutput struct {
	Body struct {
		Directories []integration.DirectoryConfigDTO `json:"directories"`
	}
}

type CreateDirectoryHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          integration.UpsertDirectoryConfigInput
}

type UpdateDirectoryHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          integration.UpsertDirectoryConfigInput
}

type DirectoryOutput struct {
	Body struct {
		Directory integration.DirectoryConfigDTO `json:"directory"`
	}
}

type DirectoryTestOutput struct {
	Body struct {
		Result integration.DirectoryTestResultDTO `json:"result"`
	}
}

type DirectorySyncOutput struct {
	Body struct {
		Log integration.DirectorySyncLogDTO `json:"log"`
	}
}

type ListDirectoryLogsOutput struct {
	Body struct {
		Logs []integration.DirectorySyncLogDTO `json:"logs"`
	}
}

type ListNotifyChannelsOutput struct {
	Body struct {
		Channels []integration.NotifyChannelDTO `json:"channels"`
	}
}

type CreateNotifyChannelHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          integration.UpsertNotifyChannelInput
}

type UpdateNotifyChannelHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          integration.UpsertNotifyChannelInput
}

type NotifyChannelOutput struct {
	Body struct {
		Channel integration.NotifyChannelDTO `json:"channel"`
	}
}

type TestNotifyChannelHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          integration.TestNotifyInput
}

type NotifyLogOutput struct {
	Body struct {
		Log integration.NotifyLogDTO `json:"log"`
	}
}

type ListNotifyTemplatesOutput struct {
	Body struct {
		Templates []integration.NotifyTemplateDTO `json:"templates"`
	}
}

type CreateNotifyTemplateHTTPInput struct {
	Authorization string `header:"Authorization"`
	Body          integration.UpsertNotifyTemplateInput
}

type UpdateNotifyTemplateHTTPInput struct {
	Authorization string `header:"Authorization"`
	ID            int64  `path:"id"`
	Body          integration.UpsertNotifyTemplateInput
}

type NotifyTemplateOutput struct {
	Body struct {
		Template integration.NotifyTemplateDTO `json:"template"`
	}
}

type ListNotifyLogsOutput struct {
	Body struct {
		Logs []integration.NotifyLogDTO `json:"logs"`
	}
}

func (s *Server) registerEnterpriseRoutes(apiMux *http.ServeMux) {
	// =========================================================================
	// 1. Workflow Definition Delete & Universal Cross-Module Workflow Bindings
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "delete-workflow-definition",
		Method:      http.MethodDelete,
		Path:        "/api/v1/workflows/definitions/{id}",
		Summary:     "Delete an unused workflow definition version",
		Tags:        []string{"Workflow Engine"},
	}, func(ctx context.Context, input *DeleteWorkflowDefInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		if err := s.wfEngine.DeleteDefinition(tctx, input.ID); err != nil {
			if errors.Is(err, workflow.ErrDefinitionNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, workflow.ErrDefinitionInUse) {
				return nil, huma.Error409Conflict(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "list-module-workflow-bindings",
		Method:      http.MethodGet,
		Path:        "/api/v1/workflows/module-bindings",
		Summary:     "List cross-module workflow bindings (incident, change, service_request)",
		Tags:        []string{"Workflow Engine"},
	}, func(ctx context.Context, input *ListModuleBindingsInput) (*ListModuleBindingsOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		bindings, err := s.wfEngine.ListModuleBindings(tctx, input.ModuleKey)
		if err != nil {
			return nil, huma.Error500InternalServerError("list module bindings failed", err)
		}
		out := &ListModuleBindingsOutput{}
		out.Body.Bindings = bindings
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "upsert-module-workflow-binding",
		Method:      http.MethodPut,
		Path:        "/api/v1/workflows/module-bindings",
		Summary:     "Bind any published workflow definition to a module/sub-type",
		Tags:        []string{"Workflow Engine"},
	}, func(ctx context.Context, input *UpsertModuleBindingInput) (*ModuleBindingOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "workflow", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		b, err := s.wfEngine.UpsertModuleBinding(tctx, input.Body.ModuleKey, input.Body.SubKey, input.Body.WorkflowKey, input.Body.AutoLaunch, claims.Username)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ModuleBindingOutput{}
		out.Body.Binding = *b
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "launch-incident-workflow",
		Method:      http.MethodPost,
		Path:        "/api/v1/incidents/{id}/launch-workflow",
		Summary:     "Launch a bound or chosen workflow definition for an Incident",
		Tags:        []string{"Incident Management"},
	}, func(ctx context.Context, input *LaunchIncidentWorkflowInput) (*LaunchIncidentWorkflowOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "incident", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		incDetail, err := s.incidentSvc.GetDetail(tctx, input.ID)
		if err != nil {
			return nil, huma.Error404NotFound("incident not found")
		}
		wfKey := strings.TrimSpace(input.Body.WorkflowKey)
		if wfKey == "" {
			bindings, _ := s.wfEngine.ListModuleBindings(tctx, "incident")
			for _, b := range bindings {
				if strings.EqualFold(b.SubKey, incDetail.Incident.Priority) {
					wfKey = b.WorkflowKey
					break
				}
			}
			if wfKey == "" {
				for _, b := range bindings {
					if b.SubKey == "DEFAULT" {
						wfKey = b.WorkflowKey
						break
					}
				}
			}
		}
		if wfKey == "" {
			return nil, huma.Error400BadRequest("no workflowKey specified or bound for incident")
		}
		inst, err := s.wfEngine.StartInstance(tctx, workflow.StartInput{
			DefKey:    wfKey,
			EntityRef: "itsm.incident:incident",
			RecordID:  input.ID,
			Title:     fmt.Sprintf("[%s] %s", incDetail.Incident.TicketNo, incDetail.Incident.Title),
			Context: map[string]any{
				"ticketNo":    incDetail.Incident.TicketNo,
				"priority":    incDetail.Incident.Priority,
				"state":       incDetail.Incident.State,
				"primaryCiId": incDetail.Incident.PrimaryCIID,
				"env":         "PROD",
			},
			InitiatorUserID: claims.UserID,
			InitiatorName:   claims.Username,
		}, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		qUpd, aUpd, _ := s.db.Builder().
			Update("itsm_incident").
			Set("workflow_instance_id", inst.Instance.ID).
			Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).
			ToSql()
		_ = s.db.ExecTenant(tctx, qUpd, aUpd...)
		out := &LaunchIncidentWorkflowOutput{}
		out.Body.IncidentID = strconv.FormatInt(input.ID, 10)
		out.Body.WorkflowKey = wfKey
		out.Body.Instance = *inst
		return out, nil
	})

	// =========================================================================
	// 2. Universal Attachments (<= 5 files per record, < 20MB, allowed formats)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "list-attachments",
		Method:      http.MethodGet,
		Path:        "/api/v1/attachments",
		Summary:     "List attachments for any entity record (incident, change, service_request, cmdb_ci, workflow)",
		Tags:        []string{"Attachments"},
	}, func(ctx context.Context, input *ListAttachmentsInput) (*ListAttachmentsOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		items, err := s.attachSvc.List(tctx, input.EntityType, input.RecordID)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ListAttachmentsOutput{}
		out.Body.Attachments = items
		out.Body.MaxFiles = attachment.MaxFilesPerRecord
		out.Body.MaxSizeMB = 20
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-attachment",
		Method:      http.MethodDelete,
		Path:        "/api/v1/attachments/{id}",
		Summary:     "Delete an attachment from a record",
		Tags:        []string{"Attachments"},
	}, func(ctx context.Context, input *DeleteAttachmentInput) (*DeleteOKOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if err := s.attachSvc.Delete(tctx, input.ID); err != nil {
			if errors.Is(err, attachment.ErrNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// Raw multipart upload & binary download on apiMux (supports up to 20MB without base64 bloat)
	apiMux.HandleFunc("POST /api/v1/attachments/upload", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		claims, tctx, err := s.authenticateBearer(r.Context(), r.Header.Get("Authorization"))
		if err != nil {
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]string{"detail": "unauthorized"})
			return
		}
		// Cap request body at 21MB
		r.Body = http.MaxBytesReader(w, r.Body, attachment.MaxFileSizeBytes+1024*1024)
		if err := r.ParseMultipartForm(attachment.MaxFileSizeBytes); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]string{"detail": "file exceeds 20MB limit or invalid multipart form"})
			return
		}
		entityType := r.FormValue("entityType")
		recordID := r.FormValue("recordId")
		file, header, err := r.FormFile("file")
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]string{"detail": "missing file field"})
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, attachment.MaxFileSizeBytes+1))
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]string{"detail": "failed to read file"})
			return
		}
		dto, err := s.attachSvc.Upload(tctx, entityType, recordID, header.Filename, header.Header.Get("Content-Type"), data, claims.UserID, claims.Username)
		if err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]string{"detail": err.Error()})
			return
		}
		w.WriteHeader(http.StatusOK)
		_ = json.NewEncoder(w).Encode(map[string]any{"attachment": dto})
	})

	apiMux.HandleFunc("GET /api/v1/attachments/{id}/download", func(w http.ResponseWriter, r *http.Request) {
		authHdr := r.Header.Get("Authorization")
		if authHdr == "" {
			if tok := r.URL.Query().Get("token"); tok != "" {
				authHdr = "Bearer " + tok
			}
		}
		_, tctx, err := s.authenticateBearer(r.Context(), authHdr)
		if err != nil {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		attID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
		if err != nil {
			http.Error(w, "invalid attachment id", http.StatusBadRequest)
			return
		}
		meta, blob, err := s.attachSvc.ReadBlob(tctx, attID)
		if err != nil {
			http.Error(w, "attachment not found", http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", meta.ContentType)
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename*=UTF-8''%s", url.PathEscape(meta.FileName)))
		w.Header().Set("Content-Length", strconv.Itoa(len(blob)))
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(blob)
	})

	// =========================================================================
	// 3. CMDB CI Detail, Cross-Module Relations & 3-Hop Centered CI Explorer
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "get-cmdb-ci-detail",
		Method:      http.MethodGet,
		Path:        "/api/v1/cmdb/cis/{id}",
		Summary:     "Get BMC-style CMDB CI detail including related assets, cross-module tickets, people & activity",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *CMDBCIIDInput) (*CMDBCIDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		det, err := s.cmdbEngine.GetCIDetail(tctx, input.ID)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &CMDBCIDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-cmdb-ci",
		Method:      http.MethodPatch,
		Path:        "/api/v1/cmdb/cis/{id}",
		Summary:     "Inline update CMDB CI profile attributes and custom fields",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *UpdateCMDBCIInput) (*CMDBCIDetailOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		beforeDet, _ := s.cmdbEngine.GetCIDetail(tctx, input.ID)
		det, err := s.cmdbEngine.UpdateCI(tctx, input.ID, input.Body, claims.UserID, claims.Username)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil && beforeDet != nil {
			b, a := beforeDet.CI, det.CI
			diffs := []governance.FieldChange{
				{FieldKey: "name", FieldLabel: "CI 名称", OldValue: b.Name.ZhCN, NewValue: a.Name.ZhCN},
				{FieldKey: "lifecycleStatus", FieldLabel: "生命周期状态", OldValue: b.LifecycleStatus, NewValue: a.LifecycleStatus},
				{FieldKey: "envTier", FieldLabel: "环境级别", OldValue: b.EnvTier, NewValue: a.EnvTier},
				{FieldKey: "companyName", FieldLabel: "归属公司", OldValue: b.CompanyName, NewValue: a.CompanyName},
				{FieldKey: "siteName", FieldLabel: "所在地点", OldValue: b.SiteName, NewValue: a.SiteName},
				{FieldKey: "impact", FieldLabel: "影响度", OldValue: b.Impact, NewValue: a.Impact},
				{FieldKey: "urgency", FieldLabel: "紧迫度", OldValue: b.Urgency, NewValue: a.Urgency},
				{FieldKey: "productCategory", FieldLabel: "产品分类", OldValue: b.ProductCategory, NewValue: a.ProductCategory},
				{FieldKey: "tagNumber", FieldLabel: "资产标签", OldValue: b.TagNumber, NewValue: a.TagNumber},
				{FieldKey: "serialNumber", FieldLabel: "序列号", OldValue: b.SerialNumber, NewValue: a.SerialNumber},
				{FieldKey: "manufacturer", FieldLabel: "厂商", OldValue: b.Manufacturer, NewValue: a.Manufacturer},
				{FieldKey: "description", FieldLabel: "资产描述", OldValue: b.Description, NewValue: a.Description},
			}
			for k, nv := range a.CustomFields {
				ovStr := ""
				if ov, ok := b.CustomFields[k]; ok && ov != nil {
					ovStr = fmt.Sprintf("%v", ov)
				}
				nvStr := ""
				if nv != nil {
					nvStr = fmt.Sprintf("%v", nv)
				}
				if ovStr != nvStr {
					diffs = append(diffs, governance.FieldChange{
						FieldKey:   "custom." + k,
						FieldLabel: "扩展属性 " + k,
						OldValue:   ovStr,
						NewValue:   nvStr,
					})
				}
			}
			_ = s.govSvc.RecordFieldDiffs(tctx, "cmdb_ci", strconv.FormatInt(a.ID, 10), a.CICode, claims.UserID, claims.Username, "UPDATE", diffs, time.Now().UTC())
		}
		out := &CMDBCIDetailOutput{}
		out.Body.Detail = *det
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "add-cmdb-ci-activity",
		Method:      http.MethodPost,
		Path:        "/api/v1/cmdb/cis/{id}/activities",
		Summary:     "Add a work note or activity entry to a CMDB CI",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *AddCMDBCIActivityInput) (*CMDBCIActivityOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		act, err := s.cmdbEngine.AddCIActivity(tctx, input.ID, input.Body.ActivityType, input.Body.Content, claims.UserID, claims.Username)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &CMDBCIActivityOutput{}
		out.Body.Activity = *act
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "link-cmdb-ci-record",
		Method:      http.MethodPost,
		Path:        "/api/v1/cmdb/cis/{id}/records",
		Summary:     "Relate an Incident, Change, or Service Request to a CMDB CI",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *LinkCMDBCIRecordInput) (*CMDBCIRecordLinkOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		lnk, err := s.cmdbEngine.LinkCIRecord(tctx, input.ID, input.Body.TargetType, input.Body.TargetID, input.Body.TargetNo, input.Body.TargetTitle, input.Body.RelationType, claims.Username)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil {
			_ = s.govSvc.RecordFieldDiffs(tctx, "cmdb_ci", strconv.FormatInt(input.ID, 10), "", claims.UserID, claims.Username, "LINK", []governance.FieldChange{
				{FieldKey: "related_record", FieldLabel: "关联工单", NewValue: fmt.Sprintf("%s %s (%s)", input.Body.TargetType, input.Body.TargetNo, input.Body.TargetTitle)},
			}, time.Now().UTC())
		}
		out := &CMDBCIRecordLinkOutput{}
		out.Body.Link = *lnk
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "unlink-cmdb-ci-record",
		Method:      http.MethodDelete,
		Path:        "/api/v1/cmdb/cis/{id}/records/{linkId}",
		Summary:     "Remove a manual cross-module link from a CMDB CI",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *UnlinkCMDBChildInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if err := s.cmdbEngine.UnlinkCIRecord(tctx, input.ID, input.LinkID, claims.Username); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "link-cmdb-ci-person",
		Method:      http.MethodPost,
		Path:        "/api/v1/cmdb/cis/{id}/people",
		Summary:     "Associate a User or Support Group with a CMDB CI",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *LinkCMDBCIPersonInput) (*CMDBCIPersonLinkOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		lnk, err := s.cmdbEngine.LinkCIPerson(tctx, input.ID, input.Body.PersonType, input.Body.TargetID, input.Body.TargetName, input.Body.RoleLabel, claims.Username)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if s.govSvc != nil {
			_ = s.govSvc.RecordFieldDiffs(tctx, "cmdb_ci", strconv.FormatInt(input.ID, 10), "", claims.UserID, claims.Username, "LINK", []governance.FieldChange{
				{FieldKey: "related_person", FieldLabel: "关联人员/支持组", NewValue: fmt.Sprintf("%s (%s)", input.Body.TargetName, input.Body.RoleLabel)},
			}, time.Now().UTC())
		}
		out := &CMDBCIPersonLinkOutput{}
		out.Body.Link = *lnk
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "unlink-cmdb-ci-person",
		Method:      http.MethodDelete,
		Path:        "/api/v1/cmdb/cis/{id}/people/{linkId}",
		Summary:     "Remove a User/Support Group link from a CMDB CI",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *UnlinkCMDBChildInput) (*DeleteOKOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if err := s.cmdbEngine.UnlinkCIPerson(tctx, input.ID, input.LinkID); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-cmdb-relation",
		Method:      http.MethodDelete,
		Path:        "/api/v1/cmdb/relations/{id}",
		Summary:     "Delete a CI-to-CI relationship from CMDB and rebuild closure table",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		if err := s.cmdbEngine.DeleteRelation(tctx, input.ID); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "get-cmdb-centered-subgraph",
		Method:      http.MethodGet,
		Path:        "/api/v1/cmdb/topology/subgraph/{ciId}",
		Summary:     "Get ±N-hop (default 3 layers upstream & downstream) topology subgraph centered on a CI",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *CMDBSubgraphInput) (*CMDBSubgraphOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		hops := input.Hops
		if hops <= 0 {
			hops = 3
		}
		sg, err := s.cmdbEngine.GetCenteredSubgraph(tctx, input.CIID, hops)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &CMDBSubgraphOutput{}
		out.Body.Subgraph = *sg
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "expand-cmdb-node-neighbors",
		Method:      http.MethodGet,
		Path:        "/api/v1/cmdb/topology/expand/{ciId}",
		Summary:     "Expand 1-hop connected CIs for double-click exploration in CI Explorer",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *CMDBSubgraphInput) (*CMDBSubgraphOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		sg, err := s.cmdbEngine.ExpandNodeNeighbors(tctx, input.CIID)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &CMDBSubgraphOutput{}
		out.Body.Subgraph = *sg
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// =========================================================================
	// 4. Enterprise Org Hierarchy (Company -> Org -> Site -> Group -> User -> Role)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "get-org-hierarchy",
		Method:      http.MethodGet,
		Path:        "/api/v1/org/hierarchy",
		Summary:     "Get full multi-layer enterprise org hierarchy: Companies, Sites, OrgUnits, SupportGroups, Users, Roles & Bindings",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*OrgHierarchyOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		out := &OrgHierarchyOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)

		// Companies
		type dbComp struct {
			ID              int64  `db:"id"`
			Code            string `db:"code"`
			NameJSON        string `db:"name_json"`
			CompanyType     string `db:"company_type"`
			DefaultTimezone string `db:"default_timezone"`
			Status          string `db:"status"`
		}
		var compRows []dbComp
		qC, aC, _ := s.db.Builder().Select("id", "code", "name_json", "company_type", "default_timezone", "status").From("core_company").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("id ASC").ToSql()
		_ = s.db.SelectTenant(tctx, &compRows, qC, aC...)
		out.Body.Companies = make([]CompanyDTO, 0, len(compRows))
		for _, r := range compRows {
			out.Body.Companies = append(out.Body.Companies, CompanyDTO{
				ID: r.ID, Code: r.Code, Name: decodeI18n(r.NameJSON),
				CompanyType: r.CompanyType, DefaultTimezone: r.DefaultTimezone, Status: r.Status,
			})
		}

		// Sites
		type dbEntSite struct {
			ID         int64  `db:"id"`
			CompanyID  int64  `db:"company_id"`
			Code       string `db:"code"`
			NameJSON   string `db:"name_json"`
			RegionCode string `db:"region_code"`
			SiteGroup  string `db:"site_group"`
			Timezone   string `db:"timezone"`
		}
		var siteRows []dbEntSite
		qS, aS, _ := s.db.Builder().Select("id", "company_id", "code", "name_json", "region_code", "site_group", "timezone").From("core_site").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("id ASC").ToSql()
		_ = s.db.SelectTenant(tctx, &siteRows, qS, aS...)
		out.Body.Sites = make([]EnterpriseSiteDTO, 0, len(siteRows))
		for _, r := range siteRows {
			out.Body.Sites = append(out.Body.Sites, EnterpriseSiteDTO{
				ID: r.ID, CompanyID: r.CompanyID, Code: r.Code, Name: decodeI18n(r.NameJSON),
				RegionCode: r.RegionCode, SiteGroup: r.SiteGroup, Timezone: r.Timezone,
			})
		}

		// Org Units
		type dbEntOrg struct {
			ID        int64  `db:"id"`
			CompanyID int64  `db:"company_id"`
			ParentID  int64  `db:"parent_id"`
			OrgPath   string `db:"org_path"`
			Code      string `db:"code"`
			NameJSON  string `db:"name_json"`
			SiteID    int64  `db:"site_id"`
		}
		var orgRows []dbEntOrg
		qO, aO, _ := s.db.Builder().Select("id", "company_id", "parent_id", "org_path", "code", "name_json", "site_id").From("core_org_unit").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("org_path ASC").ToSql()
		_ = s.db.SelectTenant(tctx, &orgRows, qO, aO...)
		out.Body.OrgUnits = make([]EnterpriseOrgUnitDTO, 0, len(orgRows))
		for _, r := range orgRows {
			out.Body.OrgUnits = append(out.Body.OrgUnits, EnterpriseOrgUnitDTO{
				ID: r.ID, CompanyID: r.CompanyID, ParentID: r.ParentID, OrgPath: r.OrgPath,
				Code: r.Code, Name: decodeI18n(r.NameJSON), SiteID: r.SiteID,
			})
		}

		// Schedules lookup for Support Groups
		var schedRows []dbScheduleRow
		qSc, aSc, _ := s.db.Builder().Select("id", "tenant_id", "code", "name_json", "timezone", "weekly_shifts_json").From("core_work_schedule").Where(sq.Eq{"tenant_id": claims.TenantID}).ToSql()
		_ = s.db.SelectTenant(tctx, &schedRows, qSc, aSc...)
		schedNameByID := make(map[int64]metadata.I18nText, len(schedRows))
		for _, sc := range schedRows {
			schedNameByID[sc.ID] = decodeI18n(sc.NameJSON)
		}

		// Support Group member counts
		type sgMemberCountRow struct {
			GroupID int64 `db:"support_group_id"`
			Cnt     int   `db:"cnt"`
		}
		var sgCntRows []sgMemberCountRow
		qMC, aMC, _ := s.db.Builder().Select("support_group_id", "COUNT(1) AS cnt").From("iam_support_group_member").Where(sq.Eq{"tenant_id": claims.TenantID}).GroupBy("support_group_id").ToSql()
		_ = s.db.SelectTenant(tctx, &sgCntRows, qMC, aMC...)
		sgCntMap := make(map[int64]int, len(sgCntRows))
		for _, r := range sgCntRows {
			sgCntMap[r.GroupID] = r.Cnt
		}

		// Support Groups
		var sgRows []dbSupportGroupRow
		qSG, aSG, _ := s.db.Builder().Select("id", "tenant_id", "org_unit_id", "code", "name_json", "site_id", "schedule_id").From("core_support_group").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("id ASC").ToSql()
		_ = s.db.SelectTenant(tctx, &sgRows, qSG, aSG...)
		out.Body.SupportGroups = make([]EnterpriseSupportGroupDTO, 0, len(sgRows))
		for _, r := range sgRows {
			out.Body.SupportGroups = append(out.Body.SupportGroups, EnterpriseSupportGroupDTO{
				ID: r.ID, OrgUnitID: r.OrgUnitID, Code: r.Code, Name: decodeI18n(r.NameJSON),
				SiteID: r.SiteID, ScheduleID: r.ScheduleID, ScheduleName: schedNameByID[r.ScheduleID],
				MemberCount: sgCntMap[r.ID],
			})
		}

		// Role Bindings
		type dbRB struct {
			ID          int64  `db:"id"`
			SubjectType string `db:"subject_type"`
			SubjectID   int64  `db:"subject_id"`
			RoleCode    string `db:"role_code"`
			ScopeType   string `db:"scope_type"`
			ScopeValue  string `db:"scope_value"`
		}
		var rbRows []dbRB
		qRB, aRB, _ := s.db.Builder().Select("id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value").From("iam_role_binding").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("id ASC").ToSql()
		_ = s.db.SelectTenant(tctx, &rbRows, qRB, aRB...)
		out.Body.RoleBindings = make([]EnterpriseRoleBindingDTO, 0, len(rbRows))
		userRolesMap := make(map[int64][]string)
		for _, r := range rbRows {
			out.Body.RoleBindings = append(out.Body.RoleBindings, EnterpriseRoleBindingDTO{
				ID: r.ID, SubjectType: r.SubjectType, SubjectID: r.SubjectID,
				RoleCode: r.RoleCode, ScopeType: r.ScopeType, ScopeValue: r.ScopeValue,
			})
			if r.SubjectType == "USER" {
				userRolesMap[r.SubjectID] = append(userRolesMap[r.SubjectID], r.RoleCode)
			}
		}

		// Users
		type dbEntUser struct {
			ID                int64  `db:"id"`
			CompanyID         int64  `db:"company_id"`
			Username          string `db:"username"`
			Email             string `db:"email"`
			DisplayNameJSON   string `db:"display_name_json"`
			OrgUnitID         int64  `db:"org_unit_id"`
			SiteID            int64  `db:"site_id"`
			PreferredTimezone string `db:"preferred_timezone"`
			PreferredLocale   string `db:"preferred_locale"`
			JobTitle          string `db:"job_title"`
			Phone             string `db:"phone"`
			Status            string `db:"status"`
			PasswordHash      string `db:"password_hash"`
		}
		var uRows []dbEntUser
		qU, aU, _ := s.db.Builder().Select("id", "company_id", "username", "email", "display_name_json", "org_unit_id", "site_id", "preferred_timezone", "preferred_locale", "job_title", "phone", "status", "password_hash").From("iam_user").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("id ASC").ToSql()
		_ = s.db.SelectTenant(tctx, &uRows, qU, aU...)
		out.Body.Users = make([]EnterpriseUserDTO, 0, len(uRows))
		for _, r := range uRows {
			roles := userRolesMap[r.ID]
			if roles == nil {
				roles = make([]string, 0)
			}
			hasPwd := strings.TrimSpace(r.PasswordHash) != ""
			pwdMask := ""
			if hasPwd {
				pwdMask = "••••••••"
			}
			out.Body.Users = append(out.Body.Users, EnterpriseUserDTO{
				ID: r.ID, CompanyID: r.CompanyID, Username: r.Username, Email: r.Email,
				DisplayName: decodeI18n(r.DisplayNameJSON), OrgUnitID: r.OrgUnitID, SiteID: r.SiteID,
				PreferredTimezone: r.PreferredTimezone, PreferredLocale: r.PreferredLocale,
				JobTitle: r.JobTitle, Phone: r.Phone, Status: r.Status, Roles: roles,
				HasPassword: hasPwd, PasswordMasked: pwdMask,
			})
		}

		// Roles
		type dbRole struct {
			ID              int64  `db:"id"`
			RoleCode        string `db:"role_code"`
			NameJSON        string `db:"name_json"`
			DescriptionJSON string `db:"description_json"`
			PermissionsJSON string `db:"permissions_json"`
			IsSystem        int    `db:"is_system"`
		}
		var roleRows []dbRole
		qR, aR, _ := s.db.Builder().Select("id", "role_code", "name_json", "description_json", "permissions_json", "is_system").From("iam_role").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("id ASC").ToSql()
		_ = s.db.SelectTenant(tctx, &roleRows, qR, aR...)
		out.Body.Roles = make([]EnterpriseRoleDTO, 0, len(roleRows))
		for _, r := range roleRows {
			var perms []string
			_ = json.Unmarshal([]byte(r.PermissionsJSON), &perms)
			if perms == nil {
				perms = make([]string, 0)
			}
			out.Body.Roles = append(out.Body.Roles, EnterpriseRoleDTO{
				ID: r.ID, RoleCode: r.RoleCode, Name: decodeI18n(r.NameJSON),
				Description: decodeI18n(r.DescriptionJSON), Permissions: perms, IsSystem: r.IsSystem == 1,
			})
		}

		return out, nil
	})

	// Create Company
	huma.Register(s.api, huma.Operation{
		OperationID: "create-org-company",
		Method:      http.MethodPost,
		Path:        "/api/v1/org/companies",
		Summary:     "Create a new company in the enterprise org hierarchy",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *CreateCompanyInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		ct := strings.ToUpper(strings.TrimSpace(input.Body.CompanyType))
		if ct == "" {
			ct = "SUBSIDIARY"
		}
		tz := strings.TrimSpace(input.Body.DefaultTimezone)
		if tz == "" {
			tz = "Asia/Shanghai"
		}
		name := input.Body.Name
		if strings.TrimSpace(name.EnUS) == "" {
			name.EnUS = name.ZhCN
		}
		nb, _ := json.Marshal(name)
		id := s.db.NextID()
		q, args, _ := s.db.Builder().
			Insert("core_company").
			Columns("id", "tenant_id", "code", "name_json", "company_type", "default_timezone", "status", "created_at_utc").
			Values(id, claims.TenantID, strings.ToUpper(strings.TrimSpace(input.Body.Code)), string(nb), ct, tz, "ACTIVE", time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = id
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-org-company",
		Method:      http.MethodDelete,
		Path:        "/api/v1/org/companies/{id}",
		Summary:     "Delete a company",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		q, args, _ := s.db.Builder().Delete("core_company").Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// Create Site
	huma.Register(s.api, huma.Operation{
		OperationID: "create-org-site",
		Method:      http.MethodPost,
		Path:        "/api/v1/org/sites",
		Summary:     "Create a new site with region and IANA timezone",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *CreateSiteInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if _, err := time.LoadLocation(strings.TrimSpace(input.Body.Timezone)); err != nil {
			return nil, huma.Error400BadRequest("invalid IANA timezone")
		}
		name := input.Body.Name
		if strings.TrimSpace(name.EnUS) == "" {
			name.EnUS = name.ZhCN
		}
		nb, _ := json.Marshal(name)
		id := s.db.NextID()
		q, args, _ := s.db.Builder().
			Insert("core_site").
			Columns("id", "tenant_id", "company_id", "code", "name_json", "region_code", "site_group", "timezone", "created_at_utc").
			Values(id, claims.TenantID, input.Body.CompanyID, strings.ToUpper(strings.TrimSpace(input.Body.Code)), string(nb), strings.ToUpper(strings.TrimSpace(input.Body.RegionCode)), strings.TrimSpace(input.Body.SiteGroup), strings.TrimSpace(input.Body.Timezone), time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = id
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-org-site",
		Method:      http.MethodDelete,
		Path:        "/api/v1/org/sites/{id}",
		Summary:     "Delete a site",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		q, args, _ := s.db.Builder().Delete("core_site").Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// Create Org Unit
	huma.Register(s.api, huma.Operation{
		OperationID: "create-org-unit",
		Method:      http.MethodPost,
		Path:        "/api/v1/org/units",
		Summary:     "Create an organizational unit with materialized path hierarchy",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *CreateOrgUnitInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		id := s.db.NextID()
		orgPath := fmt.Sprintf("/%d/%d/", claims.TenantID, id)
		if input.Body.ParentID > 0 {
			var parentPath string
			qP, aP, _ := s.db.Builder().Select("org_path").From("core_org_unit").Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.Body.ParentID}).Limit(1).ToSql()
			if err := s.db.GetTenant(tctx, &parentPath, qP, aP...); err == nil && parentPath != "" {
				orgPath = strings.TrimRight(parentPath, "/") + fmt.Sprintf("/%d/", id)
			}
		}
		name := input.Body.Name
		if strings.TrimSpace(name.EnUS) == "" {
			name.EnUS = name.ZhCN
		}
		nb, _ := json.Marshal(name)
		q, args, _ := s.db.Builder().
			Insert("core_org_unit").
			Columns("id", "tenant_id", "company_id", "parent_id", "org_path", "code", "name_json", "site_id", "created_at_utc").
			Values(id, claims.TenantID, input.Body.CompanyID, input.Body.ParentID, orgPath, strings.ToUpper(strings.TrimSpace(input.Body.Code)), string(nb), input.Body.SiteID, time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = id
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-org-unit",
		Method:      http.MethodDelete,
		Path:        "/api/v1/org/units/{id}",
		Summary:     "Delete an organizational unit",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		q, args, _ := s.db.Builder().Delete("core_org_unit").Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// Create & Update Support Group (binds OrgUnit + Site + Work Schedule!)
	huma.Register(s.api, huma.Operation{
		OperationID: "create-support-group",
		Method:      http.MethodPost,
		Path:        "/api/v1/org/support-groups",
		Summary:     "Create a support group linked to an org unit, site, and work calendar schedule",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *CreateSupportGroupInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		name := input.Body.Name
		if strings.TrimSpace(name.EnUS) == "" {
			name.EnUS = name.ZhCN
		}
		nb, _ := json.Marshal(name)
		id := s.db.NextID()
		q, args, _ := s.db.Builder().
			Insert("core_support_group").
			Columns("id", "tenant_id", "org_unit_id", "code", "name_json", "site_id", "schedule_id", "created_at_utc").
			Values(id, claims.TenantID, input.Body.OrgUnitID, strings.ToUpper(strings.TrimSpace(input.Body.Code)), string(nb), input.Body.SiteID, input.Body.ScheduleID, time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = id
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-support-group",
		Method:      http.MethodPatch,
		Path:        "/api/v1/org/support-groups/{id}",
		Summary:     "Update a support group's linked work calendar schedule, site, org unit, or name",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *UpdateSupportGroupInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		upd := s.db.Builder().Update("core_support_group")
		changed := false
		if input.Body.Name != nil && strings.TrimSpace(input.Body.Name.ZhCN) != "" {
			nb, _ := json.Marshal(input.Body.Name)
			upd = upd.Set("name_json", string(nb))
			changed = true
		}
		if input.Body.OrgUnitID != nil {
			upd = upd.Set("org_unit_id", *input.Body.OrgUnitID)
			changed = true
		}
		if input.Body.SiteID != nil {
			upd = upd.Set("site_id", *input.Body.SiteID)
			changed = true
		}
		if input.Body.ScheduleID != nil {
			upd = upd.Set("schedule_id", *input.Body.ScheduleID)
			changed = true
		}
		if !changed {
			return nil, huma.Error400BadRequest("no fields to update")
		}
		q, args, _ := upd.Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = input.ID
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-support-group",
		Method:      http.MethodDelete,
		Path:        "/api/v1/org/support-groups/{id}",
		Summary:     "Delete a support group",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		q, args, _ := s.db.Builder().Delete("core_support_group").Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// Create User (with optional Support Group membership & Role Binding)
	huma.Register(s.api, huma.Operation{
		OperationID: "create-org-user",
		Method:      http.MethodPost,
		Path:        "/api/v1/org/users",
		Summary:     "Create a new user in the enterprise org hierarchy with optional support group & role binding",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *CreateOrgUserInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		uname := strings.TrimSpace(input.Body.Username)
		if uname == "" {
			return nil, huma.Error400BadRequest("username is required")
		}
		pwd := strings.TrimSpace(input.Body.Password)
		if pwd == "" {
			pwd = "admin"
		}
		pwdHash, err := auth.HashPassword(pwd)
		if err != nil {
			return nil, huma.Error500InternalServerError("hash password failed", err)
		}
		name := input.Body.DisplayName
		if strings.TrimSpace(name.EnUS) == "" {
			name.EnUS = name.ZhCN
		}
		nb, _ := json.Marshal(name)
		id := s.db.NextID()
		now := time.Now().UTC().Truncate(time.Second)
		q, args, _ := s.db.Builder().
			Insert("iam_user").
			Columns("id", "tenant_id", "company_id", "username", "email", "display_name_json", "password_hash", "org_unit_id", "site_id", "preferred_timezone", "preferred_locale", "oidc_subject", "job_title", "phone", "status", "created_at_utc").
			Values(id, claims.TenantID, input.Body.CompanyID, uname, strings.TrimSpace(input.Body.Email), string(nb), pwdHash, input.Body.OrgUnitID, input.Body.SiteID, strings.TrimSpace(input.Body.PreferredTimezone), "zh-CN", "", strings.TrimSpace(input.Body.JobTitle), strings.TrimSpace(input.Body.Phone), "ACTIVE", now).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		if input.Body.SupportGroupID > 0 {
			qM, aM, _ := s.db.Builder().
				Insert("iam_support_group_member").
				Columns("id", "tenant_id", "support_group_id", "user_id", "member_role", "created_at_utc").
				Values(s.db.NextID(), claims.TenantID, input.Body.SupportGroupID, id, "MEMBER", now).
				ToSql()
			_ = s.db.ExecTenant(tctx, qM, aM...)
		}
		// Bind all unique RoleCodes (supports multi-role assignment on creation!)
		roleSet := make(map[string]bool)
		var rolesToBind []string
		for _, r := range input.Body.RoleCodes {
			rc := strings.ToUpper(strings.TrimSpace(r))
			if rc != "" && !roleSet[rc] {
				roleSet[rc] = true
				rolesToBind = append(rolesToBind, rc)
			}
		}
		if len(rolesToBind) == 0 {
			if rc := strings.ToUpper(strings.TrimSpace(input.Body.RoleCode)); rc != "" {
				rolesToBind = append(rolesToBind, rc)
			}
		}
		if len(rolesToBind) > 0 {
			st := strings.ToUpper(strings.TrimSpace(input.Body.ScopeType))
			if st == "" {
				st = "TENANT_ALL"
			}
			sv := strings.TrimSpace(input.Body.ScopeValue)
			if sv == "" {
				sv = "*"
			}
			for _, rc := range rolesToBind {
				qB, aB, _ := s.db.Builder().
					Insert("iam_role_binding").
					Columns("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value", "created_at_utc").
					Values(s.db.NextID(), claims.TenantID, "USER", id, rc, st, sv, now).
					ToSql()
				_ = s.db.ExecTenant(tctx, qB, aB...)
			}
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = id
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-org-user",
		Method:      http.MethodPatch,
		Path:        "/api/v1/org/users/{id}",
		Summary:     "Update an existing enterprise user's profile, company, org, site, role, or password",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *UpdateOrgUserInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		upd := s.db.Builder().Update("iam_user")
		changed := false
		if input.Body.CompanyID != nil {
			upd = upd.Set("company_id", *input.Body.CompanyID)
			changed = true
		}
		if input.Body.Email != nil && strings.TrimSpace(*input.Body.Email) != "" {
			upd = upd.Set("email", strings.TrimSpace(*input.Body.Email))
			changed = true
		}
		if input.Body.DisplayName != nil && strings.TrimSpace(input.Body.DisplayName.ZhCN) != "" {
			dn := *input.Body.DisplayName
			if strings.TrimSpace(dn.EnUS) == "" {
				dn.EnUS = dn.ZhCN
			}
			nb, _ := json.Marshal(dn)
			upd = upd.Set("display_name_json", string(nb))
			changed = true
		}
		if input.Body.Password != nil && strings.TrimSpace(*input.Body.Password) != "" {
			h, err := auth.HashPassword(strings.TrimSpace(*input.Body.Password))
			if err != nil {
				return nil, huma.Error500InternalServerError("hash password failed", err)
			}
			upd = upd.Set("password_hash", h)
			changed = true
		}
		if input.Body.OrgUnitID != nil {
			upd = upd.Set("org_unit_id", *input.Body.OrgUnitID)
			changed = true
		}
		if input.Body.SiteID != nil {
			upd = upd.Set("site_id", *input.Body.SiteID)
			changed = true
		}
		if input.Body.PreferredTimezone != nil {
			upd = upd.Set("preferred_timezone", strings.TrimSpace(*input.Body.PreferredTimezone))
			changed = true
		}
		if input.Body.JobTitle != nil {
			upd = upd.Set("job_title", strings.TrimSpace(*input.Body.JobTitle))
			changed = true
		}
		if input.Body.Phone != nil {
			upd = upd.Set("phone", strings.TrimSpace(*input.Body.Phone))
			changed = true
		}
		if input.Body.Status != nil && strings.TrimSpace(*input.Body.Status) != "" {
			upd = upd.Set("status", strings.ToUpper(strings.TrimSpace(*input.Body.Status)))
			changed = true
		}
		if changed {
			q, args, _ := upd.Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
			if err := s.db.ExecTenant(tctx, q, args...); err != nil {
				return nil, huma.Error400BadRequest(err.Error())
			}
		}
		now := time.Now().UTC().Truncate(time.Second)
		if input.Body.SupportGroupID != nil && *input.Body.SupportGroupID > 0 {
			qDel, aDel, _ := s.db.Builder().Delete("iam_support_group_member").Where(sq.Eq{"tenant_id": claims.TenantID, "user_id": input.ID}).ToSql()
			_ = s.db.ExecTenant(tctx, qDel, aDel...)
			qM, aM, _ := s.db.Builder().
				Insert("iam_support_group_member").
				Columns("id", "tenant_id", "support_group_id", "user_id", "member_role", "created_at_utc").
				Values(s.db.NextID(), claims.TenantID, *input.Body.SupportGroupID, input.ID, "MEMBER", now).
				ToSql()
			_ = s.db.ExecTenant(tctx, qM, aM...)
		}
		// Multi-role synchronization (add & remove roles while preserving existing DataScopes)
		if input.Body.RoleCodes != nil {
			desired := make(map[string]bool)
			var orderedDesired []string
			for _, r := range *input.Body.RoleCodes {
				rc := strings.ToUpper(strings.TrimSpace(r))
				if rc != "" && !desired[rc] {
					desired[rc] = true
					orderedDesired = append(orderedDesired, rc)
				}
			}
			var existingRows []struct {
				ID       int64  `db:"id"`
				RoleCode string `db:"role_code"`
			}
			qEx, aEx, _ := s.db.Builder().
				Select("id", "role_code").
				From("iam_role_binding").
				Where(sq.Eq{"tenant_id": claims.TenantID, "subject_type": "USER", "subject_id": input.ID}).
				ToSql()
			_ = s.db.SelectTenant(tctx, &existingRows, qEx, aEx...)
			existingMap := make(map[string]bool)
			for _, er := range existingRows {
				rc := strings.ToUpper(strings.TrimSpace(er.RoleCode))
				if !desired[rc] {
					qDel, aDel, _ := s.db.Builder().
						Delete("iam_role_binding").
						Where(sq.Eq{"tenant_id": claims.TenantID, "id": er.ID}).
						ToSql()
					_ = s.db.ExecTenant(tctx, qDel, aDel...)
				} else {
					existingMap[rc] = true
				}
			}
			for _, rc := range orderedDesired {
				if !existingMap[rc] {
					qB, aB, _ := s.db.Builder().
						Insert("iam_role_binding").
						Columns("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value", "created_at_utc").
						Values(s.db.NextID(), claims.TenantID, "USER", input.ID, rc, "TENANT_ALL", "*", now).
						ToSql()
					_ = s.db.ExecTenant(tctx, qB, aB...)
				}
			}
		} else if input.Body.RoleCode != nil && strings.TrimSpace(*input.Body.RoleCode) != "" {
			rc := strings.ToUpper(strings.TrimSpace(*input.Body.RoleCode))
			var exists int
			qChk, aChk, _ := s.db.Builder().Select("COUNT(1)").From("iam_role_binding").Where(sq.Eq{"tenant_id": claims.TenantID, "subject_type": "USER", "subject_id": input.ID, "role_code": rc}).ToSql()
			if err := s.db.GetTenant(tctx, &exists, qChk, aChk...); err == nil && exists == 0 {
				qDel, aDel, _ := s.db.Builder().Delete("iam_role_binding").Where(sq.Eq{"tenant_id": claims.TenantID, "subject_type": "USER", "subject_id": input.ID}).ToSql()
				_ = s.db.ExecTenant(tctx, qDel, aDel...)
				qB, aB, _ := s.db.Builder().
					Insert("iam_role_binding").
					Columns("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value", "created_at_utc").
					Values(s.db.NextID(), claims.TenantID, "USER", input.ID, rc, "TENANT_ALL", "*", now).
					ToSql()
				_ = s.db.ExecTenant(tctx, qB, aB...)
			}
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = input.ID
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-org-user",
		Method:      http.MethodDelete,
		Path:        "/api/v1/org/users/{id}",
		Summary:     "Delete a non-system user",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if input.ID == claims.UserID {
			return nil, huma.Error400BadRequest("cannot delete currently logged-in user")
		}
		q, args, _ := s.db.Builder().Delete("iam_user").Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// Create Role & Role Binding
	huma.Register(s.api, huma.Operation{
		OperationID: "create-org-role",
		Method:      http.MethodPost,
		Path:        "/api/v1/org/roles",
		Summary:     "Create a custom enterprise role",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *CreateRoleInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		name := input.Body.Name
		if strings.TrimSpace(name.EnUS) == "" {
			name.EnUS = name.ZhCN
		}
		desc := input.Body.Description
		if strings.TrimSpace(desc.EnUS) == "" {
			desc.EnUS = desc.ZhCN
		}
		nb, _ := json.Marshal(name)
		dbB, _ := json.Marshal(desc)
		perms := input.Body.Permissions
		if perms == nil {
			perms = make([]string, 0)
		}
		pb, _ := json.Marshal(perms)
		id := s.db.NextID()
		q, args, _ := s.db.Builder().
			Insert("iam_role").
			Columns("id", "tenant_id", "role_code", "name_json", "description_json", "permissions_json", "is_system", "created_at_utc").
			Values(id, claims.TenantID, strings.ToUpper(strings.TrimSpace(input.Body.RoleCode)), string(nb), string(dbB), string(pb), 0, time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = id
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-org-role-binding",
		Method:      http.MethodPost,
		Path:        "/api/v1/org/role-bindings",
		Summary:     "Bind a (Role, DataScope) atomically to a User or Support Group",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *CreateRoleBindingInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		subType := strings.ToUpper(strings.TrimSpace(input.Body.SubjectType))
		if subType == "" {
			subType = "USER"
		}
		st := strings.ToUpper(strings.TrimSpace(input.Body.ScopeType))
		if st == "" {
			st = "TENANT_ALL"
		}
		sv := strings.TrimSpace(input.Body.ScopeValue)
		if sv == "" {
			sv = "*"
		}
		id := s.db.NextID()
		q, args, _ := s.db.Builder().
			Insert("iam_role_binding").
			Columns("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value", "created_at_utc").
			Values(id, claims.TenantID, subType, input.Body.SubjectID, strings.ToUpper(strings.TrimSpace(input.Body.RoleCode)), st, sv, time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = id
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-org-role-binding",
		Method:      http.MethodDelete,
		Path:        "/api/v1/org/role-bindings/{id}",
		Summary:     "Delete a role binding",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		q, args, _ := s.db.Builder().Delete("iam_role_binding").Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// =========================================================================
	// 5. Work Calendar CRUD (Create / Update / Delete Schedules & Overrides)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "create-work-schedule",
		Method:      http.MethodPost,
		Path:        "/api/v1/calendars/schedules",
		Summary:     "Create a new work calendar schedule with IANA timezone and weekly shift segments",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *CreateWorkScheduleInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if _, err := time.LoadLocation(strings.TrimSpace(input.Body.Timezone)); err != nil {
			return nil, huma.Error400BadRequest("invalid IANA timezone")
		}
		name := input.Body.Name
		if strings.TrimSpace(name.EnUS) == "" {
			name.EnUS = name.ZhCN
		}
		nb, _ := json.Marshal(name)
		sb, _ := json.Marshal(input.Body.WeeklyShifts)
		id := s.db.NextID()
		q, args, _ := s.db.Builder().
			Insert("core_work_schedule").
			Columns("id", "tenant_id", "code", "name_json", "timezone", "weekly_shifts_json", "created_at_utc").
			Values(id, claims.TenantID, strings.ToUpper(strings.TrimSpace(input.Body.Code)), string(nb), strings.TrimSpace(input.Body.Timezone), string(sb), time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = id
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-work-schedule",
		Method:      http.MethodPut,
		Path:        "/api/v1/calendars/schedules/{id}",
		Summary:     "Update a work calendar schedule",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *UpdateWorkScheduleInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		upd := s.db.Builder().Update("core_work_schedule")
		changed := false
		if input.Body.Name != nil && strings.TrimSpace(input.Body.Name.ZhCN) != "" {
			nb, _ := json.Marshal(input.Body.Name)
			upd = upd.Set("name_json", string(nb))
			changed = true
		}
		if input.Body.Timezone != nil && strings.TrimSpace(*input.Body.Timezone) != "" {
			if _, err := time.LoadLocation(strings.TrimSpace(*input.Body.Timezone)); err != nil {
				return nil, huma.Error400BadRequest("invalid IANA timezone")
			}
			upd = upd.Set("timezone", strings.TrimSpace(*input.Body.Timezone))
			changed = true
		}
		if input.Body.WeeklyShifts != nil {
			sb, _ := json.Marshal(input.Body.WeeklyShifts)
			upd = upd.Set("weekly_shifts_json", string(sb))
			changed = true
		}
		if !changed {
			return nil, huma.Error400BadRequest("no fields to update")
		}
		q, args, _ := upd.Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = input.ID
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-work-schedule",
		Method:      http.MethodDelete,
		Path:        "/api/v1/calendars/schedules/{id}",
		Summary:     "Delete a work calendar schedule and its overrides",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		qO, aO, _ := s.db.Builder().Delete("core_schedule_override").Where(sq.Eq{"tenant_id": claims.TenantID, "schedule_id": input.ID}).ToSql()
		_ = s.db.ExecTenant(tctx, qO, aO...)
		q, args, _ := s.db.Builder().Delete("core_work_schedule").Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-schedule-override",
		Method:      http.MethodPost,
		Path:        "/api/v1/calendars/schedules/{id}/overrides",
		Summary:     "Add a holiday, makeup workday (调休补班), or custom shift override to a work calendar",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *CreateScheduleOverrideInput) (*GenericOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		ot := strings.ToUpper(strings.TrimSpace(input.Body.OverrideType))
		switch ot {
		case "HOLIDAY", "MAKEUP_WORKDAY", "CUSTOM_SHIFT":
		default:
			return nil, huma.Error400BadRequest("overrideType must be HOLIDAY, MAKEUP_WORKDAY, or CUSTOM_SHIFT")
		}
		shifts := input.Body.Shifts
		if shifts == nil {
			if ot == "MAKEUP_WORKDAY" {
				shifts = calendar.StandardChinaWorkShifts()
			} else {
				shifts = make([]calendar.ShiftSegment, 0)
			}
		}
		sb, _ := json.Marshal(shifts)
		reason := input.Body.Reason
		if strings.TrimSpace(reason.EnUS) == "" {
			reason.EnUS = reason.ZhCN
		}
		rb, _ := json.Marshal(reason)
		id := s.db.NextID()
		q, args, _ := s.db.Builder().
			Insert("core_schedule_override").
			Columns("id", "tenant_id", "schedule_id", "override_date", "override_type", "shifts_json", "reason_json", "created_at_utc").
			Values(id, claims.TenantID, input.ID, strings.TrimSpace(input.Body.OverrideDate), ot, string(sb), string(rb), time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &GenericOKOutput{}
		out.Body.OK = true
		out.Body.ID = id
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-schedule-override",
		Method:      http.MethodDelete,
		Path:        "/api/v1/calendars/overrides/{id}",
		Summary:     "Delete a calendar override entry",
		Tags:        []string{"Org & Calendar"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		q, args, _ := s.db.Builder().Delete("core_schedule_override").Where(sq.Eq{"tenant_id": claims.TenantID, "id": input.ID}).ToSql()
		if err := s.db.ExecTenant(tctx, q, args...); err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// =========================================================================
	// 6. Enterprise Analytics & Reports Module (Editable Presets + Custom CRUD)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "list-reports",
		Method:      http.MethodGet,
		Path:        "/api/v1/reports",
		Summary:     "List preset and custom report definitions across all platform modules",
		Tags:        []string{"Reports"},
	}, func(ctx context.Context, input *ListReportsInput) (*ListReportsOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		list, err := s.reportSvc.ListReports(tctx, input.ModuleKey)
		if err != nil {
			return nil, huma.Error500InternalServerError("list reports failed", err)
		}
		out := &ListReportsOutput{}
		out.Body.Reports = list
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-report",
		Method:      http.MethodPost,
		Path:        "/api/v1/reports",
		Summary:     "Create a new custom report definition",
		Tags:        []string{"Reports"},
	}, func(ctx context.Context, input *CreateReportInput) (*ReportDefOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		rep, err := s.reportSvc.CreateReport(tctx, input.Body, claims.Username)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ReportDefOutput{}
		out.Body.Report = *rep
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-report",
		Method:      http.MethodPut,
		Path:        "/api/v1/reports/{id}",
		Summary:     "Edit any preset or custom report definition",
		Tags:        []string{"Reports"},
	}, func(ctx context.Context, input *UpdateReportInput) (*ReportDefOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		rep, err := s.reportSvc.UpdateReport(tctx, input.ID, input.Body)
		if err != nil {
			if errors.Is(err, report.ErrNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &ReportDefOutput{}
		out.Body.Report = *rep
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-report",
		Method:      http.MethodDelete,
		Path:        "/api/v1/reports/{id}",
		Summary:     "Delete a report definition",
		Tags:        []string{"Reports"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if err := s.reportSvc.DeleteReport(tctx, input.ID); err != nil {
			if errors.Is(err, report.ErrNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "run-report",
		Method:      http.MethodGet,
		Path:        "/api/v1/reports/{id}/run",
		Summary:     "Execute live tenant-scoped SQL aggregation for a report definition",
		Tags:        []string{"Reports"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*RunReportOutput, error) {
		_, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		exec, err := s.reportSvc.ExecuteReport(tctx, input.ID)
		if err != nil {
			if errors.Is(err, report.ErrNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &RunReportOutput{}
		out.Body.Execution = *exec
		return out, nil
	})

	// =========================================================================
	// 7. CMDB Class Manager CRUD (Update Class & Dynamic Attributes, Delete Class)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "update-cmdb-class",
		Method:      http.MethodPatch,
		Path:        "/api/v1/cmdb/classes/{id}",
		Summary:     "Update a CMDB class metadata, traits, icon, and custom attribute schema",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *UpdateCMDBClassInput) (*CreateCMDBClassOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		cls, err := s.cmdbEngine.UpdateClass(tctx, input.ID, input.Body)
		if err != nil {
			if errors.Is(err, cmdb.ErrClassNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &CreateCMDBClassOutput{}
		out.Body.Class = *cls
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-cmdb-class",
		Method:      http.MethodDelete,
		Path:        "/api/v1/cmdb/classes/{id}",
		Summary:     "Delete an unused CMDB class with no subclasses and no CI instances",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		if err := s.cmdbEngine.DeleteClass(tctx, input.ID); err != nil {
			if errors.Is(err, cmdb.ErrClassNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			if errors.Is(err, cmdb.ErrClassHasChildren) || errors.Is(err, cmdb.ErrClassHasCIs) {
				return nil, huma.Error409Conflict(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	// =========================================================================
	// 8. Platform-Wide Fuzzy Global Search (Incidents, Changes, Requests, CIs, Workflows, Reports)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "global-fuzzy-search",
		Method:      http.MethodGet,
		Path:        "/api/v1/search/global",
		Summary:     "Fuzzy search across Incidents, Changes, Service Requests, CMDB CIs, Workflows and Reports",
		Tags:        []string{"Search"},
	}, func(ctx context.Context, input *GlobalSearchInput) (*GlobalSearchOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		qRaw := strings.TrimSpace(input.Q)
		qLow := strings.ToLower(qRaw)
		hits := make([]GlobalSearchHitDTO, 0)
		if qLow == "" {
			out := &GlobalSearchOutput{}
			out.Body.Query = qRaw
			out.Body.Hits = hits
			return out, nil
		}

		// 1. Incidents
		type incHit struct {
			ID       int64  `db:"id"`
			TicketNo string `db:"ticket_no"`
			Title    string `db:"title"`
			State    string `db:"state"`
			Priority string `db:"priority"`
			Desc     string `db:"description"`
		}
		var incs []incHit
		qi, ai, _ := s.db.Builder().Select("id", "ticket_no", "title", "state", "priority", "description").From("itsm_incident").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("created_at_utc DESC").Limit(100).ToSql()
		_ = s.db.SelectTenant(tctx, &incs, qi, ai...)
		for _, r := range incs {
			hay := strings.ToLower(r.TicketNo + " " + r.Title + " " + r.State + " " + r.Priority + " " + r.Desc)
			if strings.Contains(hay, qLow) {
				hits = append(hits, GlobalSearchHitDTO{
					ModuleKey: "incidents", RecordID: strconv.FormatInt(r.ID, 10),
					Code: r.TicketNo, Title: r.Title, Status: r.State, Extra: r.Priority,
				})
			}
		}

		// 2. Changes
		type chgHit struct {
			ID       int64  `db:"id"`
			ChangeNo string `db:"change_no"`
			Title    string `db:"title"`
			State    string `db:"state"`
			Category string `db:"category"`
			Risk     string `db:"risk_level"`
		}
		var chgs []chgHit
		qc, ac, _ := s.db.Builder().Select("id", "change_no", "title", "state", "category", "risk_level").From("chg_request").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("created_at_utc DESC").Limit(100).ToSql()
		_ = s.db.SelectTenant(tctx, &chgs, qc, ac...)
		for _, r := range chgs {
			hay := strings.ToLower(r.ChangeNo + " " + r.Title + " " + r.State + " " + r.Category + " " + r.Risk)
			if strings.Contains(hay, qLow) {
				hits = append(hits, GlobalSearchHitDTO{
					ModuleKey: "changes", RecordID: strconv.FormatInt(r.ID, 10),
					Code: r.ChangeNo, Title: r.Title, Status: r.State, Extra: r.Category,
				})
			}
		}

		// 3. Service Requests
		type reqHit struct {
			ID        int64  `db:"id"`
			RequestNo string `db:"request_no"`
			Title     string `db:"title"`
			State     string `db:"state"`
			Category  string `db:"category"`
		}
		var reqs []reqHit
		qr, ar, _ := s.db.Builder().Select("id", "request_no", "title", "state", "category").From("cat_service_request").Where(sq.Eq{"tenant_id": claims.TenantID}).OrderBy("created_at_utc DESC").Limit(100).ToSql()
		_ = s.db.SelectTenant(tctx, &reqs, qr, ar...)
		for _, r := range reqs {
			hay := strings.ToLower(r.RequestNo + " " + r.Title + " " + r.State + " " + r.Category)
			if strings.Contains(hay, qLow) {
				hits = append(hits, GlobalSearchHitDTO{
					ModuleKey: "requests", RecordID: strconv.FormatInt(r.ID, 10),
					Code: r.RequestNo, Title: r.Title, Status: r.State, Extra: r.Category,
				})
			}
		}

		// 4. CMDB CIs
		cis, _ := s.cmdbEngine.ListCIs(tctx, "", "")
		for _, c := range cis {
			hay := strings.ToLower(c.CICode + " " + c.Name.ZhCN + " " + c.Name.EnUS + " " + c.ClassKey + " " + c.LifecycleStatus + " " + c.EnvTier + " " + c.SiteRegion)
			if strings.Contains(hay, qLow) {
				hits = append(hits, GlobalSearchHitDTO{
					ModuleKey: "cmdb", RecordID: strconv.FormatInt(c.ID, 10),
					Code: c.CICode, Title: c.Name.ZhCN, Status: c.LifecycleStatus, Extra: c.ClassKey,
				})
			}
		}

		// 5. Workflow Definitions
		defs, _ := s.wfEngine.ListDefinitions(tctx)
		seenWf := make(map[string]bool)
		for _, d := range defs {
			if seenWf[d.DefKey] {
				continue
			}
			hay := strings.ToLower(d.DefKey + " " + d.Name.ZhCN + " " + d.Name.EnUS + " " + d.Status)
			if strings.Contains(hay, qLow) {
				seenWf[d.DefKey] = true
				hits = append(hits, GlobalSearchHitDTO{
					ModuleKey: "workflow", RecordID: strconv.FormatInt(d.ID, 10),
					Code: d.DefKey, Title: d.Name.ZhCN, Status: fmt.Sprintf("v%d", d.Version), Extra: "WORKFLOW",
				})
			}
		}

		// 6. Reports
		rpts, _ := s.reportSvc.ListReports(tctx, "")
		for _, r := range rpts {
			hay := strings.ToLower(r.Code + " " + r.Name.ZhCN + " " + r.Name.EnUS + " " + r.ModuleKey + " " + r.ChartType)
			if strings.Contains(hay, qLow) {
				hits = append(hits, GlobalSearchHitDTO{
					ModuleKey: "reports", RecordID: r.ID,
					Code: r.Code, Title: r.Name.ZhCN, Status: r.ChartType, Extra: r.ModuleKey,
				})
			}
		}

		if len(hits) > 40 {
			hits = hits[:40]
		}
		out := &GlobalSearchOutput{}
		out.Body.Query = qRaw
		out.Body.Total = len(hits)
		out.Body.Hits = hits
		return out, nil
	})

	// =========================================================================
	// 8. Admin AI Model Configuration (Local & Public Models CRUD + Test)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "list-ai-models",
		Method:      http.MethodGet,
		Path:        "/api/v1/ai/models",
		Summary:     "List configured local and public AI models (API keys masked)",
		Tags:        []string{"AI Governance"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListAIModelsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) && !s.hasL1Permission(tctx, claims.UserID, "ai", "read") {
			return nil, huma.Error403Forbidden("admin or AI permission required")
		}
		list, err := s.aiEngine.ListModelConfigs(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListAIModelsOutput{}
		out.Body.Models = list
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-ai-model",
		Method:      http.MethodPost,
		Path:        "/api/v1/ai/models",
		Summary:     "Create a new local or public AI model configuration",
		Tags:        []string{"AI Governance"},
	}, func(ctx context.Context, input *CreateAIModelInput) (*AIModelOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to manage AI models")
		}
		m, err := s.aiEngine.CreateModelConfig(tctx, input.Body, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AIModelOutput{}
		out.Body.Model = *m
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-ai-model",
		Method:      http.MethodPut,
		Path:        "/api/v1/ai/models/{id}",
		Summary:     "Edit an existing AI model configuration",
		Tags:        []string{"AI Governance"},
	}, func(ctx context.Context, input *UpdateAIModelInput) (*AIModelOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to manage AI models")
		}
		m, err := s.aiEngine.UpdateModelConfig(tctx, input.ID, input.Body, time.Now().UTC())
		if err != nil {
			if errors.Is(err, ai.ErrModelNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AIModelOutput{}
		out.Body.Model = *m
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-ai-model",
		Method:      http.MethodDelete,
		Path:        "/api/v1/ai/models/{id}",
		Summary:     "Delete an AI model configuration",
		Tags:        []string{"AI Governance"},
	}, func(ctx context.Context, input *AIModelIDInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to manage AI models")
		}
		if err := s.aiEngine.DeleteModelConfig(tctx, input.ID); err != nil {
			if errors.Is(err, ai.ErrModelNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "test-ai-model",
		Method:      http.MethodPost,
		Path:        "/api/v1/ai/models/{id}/test",
		Summary:     "Validate connectivity and parameters for a configured AI model",
		Tags:        []string{"AI Governance"},
	}, func(ctx context.Context, input *AIModelIDInput) (*AIModelTestOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required to test AI models")
		}
		res, err := s.aiEngine.TestModelConfig(tctx, input.ID)
		if err != nil {
			if errors.Is(err, ai.ErrModelNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &AIModelTestOutput{}
		out.Body.Result = *res
		return out, nil
	})

	// =========================================================================
	// 9. Admin AI Token Usage Analytics (Time / Model / User / Workflow Trace)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "get-ai-usage-analytics",
		Method:      http.MethodGet,
		Path:        "/api/v1/ai/usage/analytics",
		Summary:     "Aggregate AI token usage & cost by time granularity, model, user, and workflow with detailed audit logs",
		Tags:        []string{"AI Governance"},
	}, func(ctx context.Context, input *AIUsageAnalyticsInput) (*AIUsageAnalyticsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) && !s.hasL1Permission(tctx, claims.UserID, "ai", "read") {
			return nil, huma.Error403Forbidden("admin or AI read permission required")
		}
		summary, err := s.aiEngine.GetUsageAnalytics(tctx, ai.UsageQueryFilter{
			StartDate:   input.StartDate,
			EndDate:     input.EndDate,
			Granularity: input.Granularity,
			ModelName:   input.ModelName,
			UserID:      input.UserID,
			ModuleKey:   input.ModuleKey,
			WorkflowKey: input.WorkflowKey,
			Query:       input.Q,
		})
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &AIUsageAnalyticsOutput{}
		out.Body.Summary = *summary
		return out, nil
	})

	// =========================================================================
	// 10. System Admin: Active Directory (AD / Azure AD / OpenLDAP) Integration
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "list-admin-directories",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/directories",
		Summary:     "List configured Active Directory / Azure AD connectors",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListDirectoriesOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		list, err := s.integrationSvc.ListDirectories(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListDirectoriesOutput{}
		out.Body.Directories = list
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-admin-directory",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/directories",
		Summary:     "Create an Active Directory / Azure AD connector",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *CreateDirectoryHTTPInput) (*DirectoryOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		d, err := s.integrationSvc.CreateDirectory(tctx, input.Body, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DirectoryOutput{}
		out.Body.Directory = *d
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-admin-directory",
		Method:      http.MethodPut,
		Path:        "/api/v1/admin/directories/{id}",
		Summary:     "Update an Active Directory / Azure AD connector",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *UpdateDirectoryHTTPInput) (*DirectoryOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		d, err := s.integrationSvc.UpdateDirectory(tctx, input.ID, input.Body, time.Now().UTC())
		if err != nil {
			if errors.Is(err, integration.ErrDirectoryNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DirectoryOutput{}
		out.Body.Directory = *d
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-admin-directory",
		Method:      http.MethodDelete,
		Path:        "/api/v1/admin/directories/{id}",
		Summary:     "Delete an Active Directory / Azure AD connector",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		if err := s.integrationSvc.DeleteDirectory(tctx, input.ID); err != nil {
			if errors.Is(err, integration.ErrDirectoryNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "test-admin-directory",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/directories/{id}/test",
		Summary:     "Test connectivity and mapping configuration of an AD / Azure AD connector",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DirectoryTestOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		res, err := s.integrationSvc.TestDirectory(tctx, input.ID)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &DirectoryTestOutput{}
		out.Body.Result = *res
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "sync-admin-directory",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/directories/{id}/sync",
		Summary:     "Trigger an immediate directory synchronization run",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DirectorySyncOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		res, err := s.integrationSvc.TriggerDirectorySync(tctx, input.ID, claims.Username, time.Now().UTC())
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &DirectorySyncOutput{}
		out.Body.Log = *res
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "list-admin-directory-logs",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/directories/logs",
		Summary:     "List directory sync audit logs",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListDirectoryLogsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		logs, err := s.integrationSvc.ListDirectorySyncLogs(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListDirectoryLogsOutput{}
		out.Body.Logs = logs
		return out, nil
	})

	// =========================================================================
	// 11. System Admin: Intelligent Notification Engine (Email / WeCom / Feishu)
	// =========================================================================
	huma.Register(s.api, huma.Operation{
		OperationID: "list-notify-channels",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/notify/channels",
		Summary:     "List configured notification channels (Email / WeCom / Feishu)",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListNotifyChannelsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		list, err := s.integrationSvc.ListNotifyChannels(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListNotifyChannelsOutput{}
		out.Body.Channels = list
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-notify-channel",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/notify/channels",
		Summary:     "Create a notification channel",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *CreateNotifyChannelHTTPInput) (*NotifyChannelOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		ch, err := s.integrationSvc.CreateNotifyChannel(tctx, input.Body, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &NotifyChannelOutput{}
		out.Body.Channel = *ch
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-notify-channel",
		Method:      http.MethodPut,
		Path:        "/api/v1/admin/notify/channels/{id}",
		Summary:     "Update a notification channel",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *UpdateNotifyChannelHTTPInput) (*NotifyChannelOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		ch, err := s.integrationSvc.UpdateNotifyChannel(tctx, input.ID, input.Body, time.Now().UTC())
		if err != nil {
			if errors.Is(err, integration.ErrChannelNotFound) {
				return nil, huma.Error404NotFound(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &NotifyChannelOutput{}
		out.Body.Channel = *ch
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-notify-channel",
		Method:      http.MethodDelete,
		Path:        "/api/v1/admin/notify/channels/{id}",
		Summary:     "Delete a notification channel",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		if err := s.integrationSvc.DeleteNotifyChannel(tctx, input.ID); err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "test-notify-channel",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/notify/channels/{id}/test",
		Summary:     "Send a test notification through a configured channel",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *TestNotifyChannelHTTPInput) (*NotifyLogOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		res, err := s.integrationSvc.TestNotifyChannel(tctx, input.ID, input.Body, time.Now().UTC())
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &NotifyLogOutput{}
		out.Body.Log = *res
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "list-notify-templates",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/notify/templates",
		Summary:     "List intelligent notification templates",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListNotifyTemplatesOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		list, err := s.integrationSvc.ListNotifyTemplates(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListNotifyTemplatesOutput{}
		out.Body.Templates = list
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "create-notify-template",
		Method:      http.MethodPost,
		Path:        "/api/v1/admin/notify/templates",
		Summary:     "Create a notification template",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *CreateNotifyTemplateHTTPInput) (*NotifyTemplateOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		tpl, err := s.integrationSvc.CreateNotifyTemplate(tctx, input.Body, time.Now().UTC())
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &NotifyTemplateOutput{}
		out.Body.Template = *tpl
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "update-notify-template",
		Method:      http.MethodPut,
		Path:        "/api/v1/admin/notify/templates/{id}",
		Summary:     "Update a notification template",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *UpdateNotifyTemplateHTTPInput) (*NotifyTemplateOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		tpl, err := s.integrationSvc.UpdateNotifyTemplate(tctx, input.ID, input.Body, time.Now().UTC())
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &NotifyTemplateOutput{}
		out.Body.Template = *tpl
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "delete-notify-template",
		Method:      http.MethodDelete,
		Path:        "/api/v1/admin/notify/templates/{id}",
		Summary:     "Delete a notification template",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *EntityIDPathInput) (*DeleteOKOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		if err := s.integrationSvc.DeleteNotifyTemplate(tctx, input.ID); err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &DeleteOKOutput{}
		out.Body.Deleted = true
		return out, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "list-notify-logs",
		Method:      http.MethodGet,
		Path:        "/api/v1/admin/notify/logs",
		Summary:     "List notification delivery audit logs",
		Tags:        []string{"Admin Integration"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*ListNotifyLogsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !isAdminRole(claims) {
			return nil, huma.Error403Forbidden("admin role required")
		}
		logs, err := s.integrationSvc.ListNotifyLogs(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError(err.Error())
		}
		out := &ListNotifyLogsOutput{}
		out.Body.Logs = logs
		return out, nil
	})
}
