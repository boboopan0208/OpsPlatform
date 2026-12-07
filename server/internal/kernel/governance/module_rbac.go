package governance

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

// ModuleDescriptor defines a platform or dynamically discovered Bundle module in the global RBAC registry.
type ModuleDescriptor struct {
	Key       string `json:"key"`
	Portal    string `json:"portal"` // ops | admin | end_user
	GroupZh   string `json:"groupZh"`
	GroupEn   string `json:"groupEn"`
	NameZh    string `json:"nameZh"`
	NameEn    string `json:"nameEn"`
	Source    string `json:"source"` // BUILTIN | BUNDLE
}

// ModulePermDTO captures granular View / Create / Edit permissions for a single module.
type ModulePermDTO struct {
	ModuleKey string `json:"moduleKey"`
	CanView   bool   `json:"canView"`
	CanCreate bool   `json:"canCreate"`
	CanEdit   bool   `json:"canEdit"`
}

// RoleSummaryDTO represents a role in the tenant's module RBAC matrix.
type RoleSummaryDTO struct {
	ID          int64             `json:"id"`
	RoleCode    string            `json:"roleCode"`
	Name        metadata.I18nText `json:"name"`
	Description metadata.I18nText `json:"description"`
	IsSystem    bool              `json:"isSystem"`
}

// RoleModuleMatrixDTO is the full auto-extensible RBAC matrix returned to System Admin.
type RoleModuleMatrixDTO struct {
	Modules []ModuleDescriptor                  `json:"modules"`
	Roles   []RoleSummaryDTO                    `json:"roles"`
	Matrix  map[string]map[string]ModulePermDTO `json:"matrix"` // roleCode -> moduleKey -> perm
}

// BuiltinModules returns the canonical registry of all platform modules.
// Any future Bundle or custom module is appended dynamically via MergeModuleRegistry so it
// automatically appears in the role permission matrix without manual DB migrations.
func BuiltinModules() []ModuleDescriptor {
	return []ModuleDescriptor{
		{Key: "requests", Portal: "ops", GroupZh: "ITSM 服务交付", GroupEn: "ITSM Delivery", NameZh: "服务请求", NameEn: "Service Requests", Source: "BUILTIN"},
		{Key: "incidents", Portal: "ops", GroupZh: "ITSM 服务交付", GroupEn: "ITSM Delivery", NameZh: "事件管理", NameEn: "Incidents", Source: "BUILTIN"},
		{Key: "changes", Portal: "ops", GroupZh: "ITSM 服务交付", GroupEn: "ITSM Delivery", NameZh: "变更管理", NameEn: "Changes", Source: "BUILTIN"},
		{Key: "tasks", Portal: "ops", GroupZh: "ITSM 服务交付", GroupEn: "ITSM Delivery", NameZh: "关联任务组件", NameEn: "Task Management", Source: "BUILTIN"},
		{Key: "cmdb", Portal: "ops", GroupZh: "配置与统计分析", GroupEn: "CMDB & Analytics", NameZh: "CMDB 资产管理", NameEn: "CMDB & Topology", Source: "BUILTIN"},
		{Key: "reports", Portal: "ops", GroupZh: "配置与统计分析", GroupEn: "CMDB & Analytics", NameZh: "统计报表", NameEn: "Reports", Source: "BUILTIN"},
		{Key: "ai_rca", Portal: "ops", GroupZh: "配置与统计分析", GroupEn: "CMDB & Analytics", NameZh: "AI 与拓扑 RCA", NameEn: "AI & Topology RCA", Source: "BUILTIN"},
		{Key: "workflow", Portal: "ops", GroupZh: "流程与目录编排", GroupEn: "Workflow & Catalog", NameZh: "流程引擎", NameEn: "Workflow Engine", Source: "BUILTIN"},
		{Key: "catalog_admin", Portal: "ops", GroupZh: "流程与目录编排", GroupEn: "Workflow & Catalog", NameZh: "目录配置", NameEn: "Catalog Config", Source: "BUILTIN"},
		{Key: "cmdb_admin", Portal: "ops", GroupZh: "流程与目录编排", GroupEn: "Workflow & Catalog", NameZh: "CMDB 管理后台", NameEn: "CMDB Class Admin", Source: "BUILTIN"},
		{Key: "vibecoding", Portal: "ops", GroupZh: "流程与目录编排", GroupEn: "Workflow & Catalog", NameZh: "Vibecoding 工厂", NameEn: "Vibecoding Studio", Source: "BUILTIN"},
		{Key: "org", Portal: "admin", GroupZh: "组织与时间基准", GroupEn: "Org & Time", NameZh: "组织与时区", NameEn: "Org & Timezone", Source: "BUILTIN"},
		{Key: "calendar", Portal: "admin", GroupZh: "组织与时间基准", GroupEn: "Org & Time", NameZh: "工作日历", NameEn: "Work Calendars", Source: "BUILTIN"},
		{Key: "iam", Portal: "admin", GroupZh: "权限与平台治理", GroupEn: "Security & Governance", NameZh: "零信任权限", NameEn: "Zero-Trust IAM", Source: "BUILTIN"},
		{Key: "superadmin", Portal: "admin", GroupZh: "权限与平台治理", GroupEn: "Security & Governance", NameZh: "超级管理员", NameEn: "Super Admin", Source: "BUILTIN"},
		{Key: "ad_sync", Portal: "admin", GroupZh: "目录集成与通知引擎", GroupEn: "Directory & Notify", NameZh: "活动目录接入", NameEn: "AD / AAD Sync", Source: "BUILTIN"},
		{Key: "notify_config", Portal: "admin", GroupZh: "目录集成与通知引擎", GroupEn: "Directory & Notify", NameZh: "通知引擎配置", NameEn: "Notify Engine", Source: "BUILTIN"},
		{Key: "ai_models", Portal: "admin", GroupZh: "AI 大模型治理", GroupEn: "AI Model Governance", NameZh: "模型配置", NameEn: "Model Config", Source: "BUILTIN"},
		{Key: "ai_usage", Portal: "admin", GroupZh: "AI 大模型治理", GroupEn: "AI Model Governance", NameZh: "模型用量统计", NameEn: "Token Usage", Source: "BUILTIN"},
		{Key: "posture", Portal: "admin", GroupZh: "系统运行态势", GroupEn: "System Posture", NameZh: "平台运行总览", NameEn: "Platform Overview", Source: "BUILTIN"},
	}
}

// MergeModuleRegistry combines built-in modules with any dynamically loaded Bundle / extension modules.
func MergeModuleRegistry(extra []ModuleDescriptor) []ModuleDescriptor {
	base := BuiltinModules()
	seen := make(map[string]bool, len(base))
	for _, m := range base {
		seen[m.Key] = true
	}
	for _, ext := range extra {
		k := strings.TrimSpace(ext.Key)
		if k == "" || seen[k] {
			continue
		}
		seen[k] = true
		if ext.Source == "" {
			ext.Source = "BUNDLE"
		}
		if ext.Portal == "" {
			ext.Portal = "ops"
		}
		base = append(base, ext)
	}
	return base
}

func defaultModulePermForRole(roleCode string, mod ModuleDescriptor) ModulePermDTO {
	rc := strings.ToUpper(strings.TrimSpace(roleCode))
	switch rc {
	case "SUPER_ADMIN", "TENANT_ADMIN":
		return ModulePermDTO{ModuleKey: mod.Key, CanView: true, CanCreate: true, CanEdit: true}
	case "IT_ENGINEER":
		if mod.Portal == "ops" {
			return ModulePermDTO{ModuleKey: mod.Key, CanView: true, CanCreate: true, CanEdit: true}
		}
		return ModulePermDTO{ModuleKey: mod.Key, CanView: false, CanCreate: false, CanEdit: false}
	case "AUDITOR":
		if mod.Portal == "ops" || mod.Key == "posture" || mod.Key == "ai_usage" {
			return ModulePermDTO{ModuleKey: mod.Key, CanView: true, CanCreate: false, CanEdit: false}
		}
		return ModulePermDTO{ModuleKey: mod.Key, CanView: false, CanCreate: false, CanEdit: false}
	case "REQUESTER":
		if mod.Key == "requests" {
			return ModulePermDTO{ModuleKey: mod.Key, CanView: true, CanCreate: true, CanEdit: false}
		}
		return ModulePermDTO{ModuleKey: mod.Key, CanView: false, CanCreate: false, CanEdit: false}
	default:
		// Custom roles default to read-only on ops modules until customized
		if mod.Portal == "ops" {
			return ModulePermDTO{ModuleKey: mod.Key, CanView: true, CanCreate: false, CanEdit: false}
		}
		return ModulePermDTO{ModuleKey: mod.Key, CanView: false, CanCreate: false, CanEdit: false}
	}
}

type dbRolePermRow struct {
	RoleCode  string `db:"role_code"`
	ModuleKey string `db:"module_key"`
	CanView   int    `db:"can_view"`
	CanCreate int    `db:"can_create"`
	CanEdit   int    `db:"can_edit"`
}

type dbRoleListRow struct {
	ID              int64  `db:"id"`
	RoleCode        string `db:"role_code"`
	NameJSON        string `db:"name_json"`
	DescriptionJSON string `db:"description_json"`
	IsSystem        int    `db:"is_system"`
}

func (s *Service) ListRoleModuleMatrix(ctx context.Context, extraModules []ModuleDescriptor) (*RoleModuleMatrixDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	modules := MergeModuleRegistry(extraModules)

	qR, aR, _ := s.db.Builder().
		Select("id", "role_code", "name_json", "description_json", "is_system").
		From("iam_role").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("is_system DESC, id ASC").
		ToSql()
	var roleRows []dbRoleListRow
	if err := s.db.SelectTenant(ctx, &roleRows, qR, aR...); err != nil {
		return nil, err
	}
	roles := make([]RoleSummaryDTO, 0, len(roleRows))
	for _, r := range roleRows {
		var nm, ds metadata.I18nText
		_ = json.Unmarshal([]byte(r.NameJSON), &nm)
		_ = json.Unmarshal([]byte(r.DescriptionJSON), &ds)
		roles = append(roles, RoleSummaryDTO{
			ID:          r.ID,
			RoleCode:    r.RoleCode,
			Name:        nm,
			Description: ds,
			IsSystem:    r.IsSystem == 1,
		})
	}
	// Ensure SUPER_ADMIN appears if not already in iam_role table
	hasSuper := false
	for _, r := range roles {
		if r.RoleCode == "SUPER_ADMIN" {
			hasSuper = true
			break
		}
	}
	if !hasSuper {
		roles = append([]RoleSummaryDTO{{
			ID:          1,
			RoleCode:    "SUPER_ADMIN",
			Name:        metadata.I18nText{ZhCN: "平台超级管理员", EnUS: "Super Admin"},
			Description: metadata.I18nText{ZhCN: "拥有全平台所有模块的查看、新增、修改与治理权限", EnUS: "Full platform governance"},
			IsSystem:    true,
		}}, roles...)
	}

	// Fetch persisted overrides
	qP, aP, _ := s.db.Builder().
		Select("role_code", "module_key", "can_view", "can_create", "can_edit").
		From("iam_role_module_perm").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		ToSql()
	var permRows []dbRolePermRow
	_ = s.db.SelectTenant(ctx, &permRows, qP, aP...)

	saved := make(map[string]map[string]ModulePermDTO)
	for _, p := range permRows {
		if saved[p.RoleCode] == nil {
			saved[p.RoleCode] = make(map[string]ModulePermDTO)
		}
		saved[p.RoleCode][p.ModuleKey] = ModulePermDTO{
			ModuleKey: p.ModuleKey,
			CanView:   p.CanView == 1,
			CanCreate: p.CanCreate == 1,
			CanEdit:   p.CanEdit == 1,
		}
	}

	matrix := make(map[string]map[string]ModulePermDTO, len(roles))
	for _, r := range roles {
		rowMap := make(map[string]ModulePermDTO, len(modules))
		for _, m := range modules {
			if sMap, ok := saved[r.RoleCode]; ok {
				if p, exists := sMap[m.Key]; exists {
					rowMap[m.Key] = p
					continue
				}
			}
			rowMap[m.Key] = defaultModulePermForRole(r.RoleCode, m)
		}
		matrix[r.RoleCode] = rowMap
	}

	return &RoleModuleMatrixDTO{
		Modules: modules,
		Roles:   roles,
		Matrix:  matrix,
	}, nil
}

func boolToSmallInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

func (s *Service) SaveRoleModulePermissions(
	ctx context.Context,
	roleCode string,
	perms []ModulePermDTO,
	actorUserID int64,
	actorName string,
	now time.Time,
) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	rc := strings.ToUpper(strings.TrimSpace(roleCode))
	if rc == "" {
		return fmt.Errorf("roleCode is required")
	}
	ts := now.UTC().Truncate(time.Second)

	var summaryTokens []string
	for _, p := range perms {
		mk := strings.TrimSpace(p.ModuleKey)
		if mk == "" {
			continue
		}
		// Enforce invariant: create or edit implies view
		canView := p.CanView || p.CanCreate || p.CanEdit
		qDel, aDel, _ := s.db.Builder().
			Delete("iam_role_module_perm").
			Where(sq.Eq{"tenant_id": tc.TenantID, "role_code": rc, "module_key": mk}).
			ToSql()
		_ = s.db.ExecTenant(ctx, qDel, aDel...)

		qIns, aIns, _ := s.db.Builder().
			Insert("iam_role_module_perm").
			Columns("id", "tenant_id", "role_code", "module_key", "can_view", "can_create", "can_edit", "updated_by", "updated_at_utc").
			Values(s.db.NextID(), tc.TenantID, rc, mk, boolToSmallInt(canView), boolToSmallInt(p.CanCreate), boolToSmallInt(p.CanEdit), actorName, ts).
			ToSql()
		if err := s.db.ExecTenant(ctx, qIns, aIns...); err != nil {
			return err
		}
		if canView {
			summaryTokens = append(summaryTokens, mk+":view")
		}
		if p.CanCreate {
			summaryTokens = append(summaryTokens, mk+":create")
		}
		if p.CanEdit {
			summaryTokens = append(summaryTokens, mk+":edit")
		}
	}

	// Sync compact permission summary back into iam_role.permissions_json
	if pb, err := json.Marshal(summaryTokens); err == nil {
		qUpd, aUpd, _ := s.db.Builder().
			Update("iam_role").
			Set("permissions_json", string(pb)).
			Where(sq.Eq{"tenant_id": tc.TenantID, "role_code": rc}).
			ToSql()
		_ = s.db.ExecTenant(ctx, qUpd, aUpd...)
	}

	_ = s.RecordFieldDiffs(ctx, "iam_role", rc, rc, actorUserID, actorName, "UPDATE", []FieldChange{
		{FieldKey: "module_matrix", FieldLabel: fmt.Sprintf("角色 %s 模块权限矩阵", rc), OldValue: "原配置", NewValue: fmt.Sprintf("已更新 %d 个模块的查看/新增/修改权限", len(perms))},
	}, now)
	return nil
}

// ResolveUserModulePermissions computes the effective union of module permissions across all bound roles.
func (s *Service) ResolveUserModulePermissions(ctx context.Context, roleCodes []string, extraModules []ModuleDescriptor) map[string]ModulePermDTO {
	modules := MergeModuleRegistry(extraModules)
	out := make(map[string]ModulePermDTO, len(modules))
	for _, m := range modules {
		out[m.Key] = ModulePermDTO{ModuleKey: m.Key}
	}

	tc, err := dialect.TenantFromContext(ctx)
	saved := make(map[string]map[string]ModulePermDTO)
	if err == nil {
		qP, aP, _ := s.db.Builder().
			Select("role_code", "module_key", "can_view", "can_create", "can_edit").
			From("iam_role_module_perm").
			Where(sq.Eq{"tenant_id": tc.TenantID}).
			ToSql()
		var rows []dbRolePermRow
		if s.db.SelectTenant(ctx, &rows, qP, aP...) == nil {
			for _, r := range rows {
				if saved[r.RoleCode] == nil {
					saved[r.RoleCode] = make(map[string]ModulePermDTO)
				}
				saved[r.RoleCode][r.ModuleKey] = ModulePermDTO{
					ModuleKey: r.ModuleKey,
					CanView:   r.CanView == 1,
					CanCreate: r.CanCreate == 1,
					CanEdit:   r.CanEdit == 1,
				}
			}
		}
	}

	for _, rc := range roleCodes {
		normRC := strings.ToUpper(strings.TrimSpace(rc))
		for _, m := range modules {
			var p ModulePermDTO
			if sMap, ok := saved[normRC]; ok {
				if sp, exists := sMap[m.Key]; exists {
					p = sp
				} else {
					p = defaultModulePermForRole(normRC, m)
				}
			} else {
				p = defaultModulePermForRole(normRC, m)
			}
			cur := out[m.Key]
			cur.CanView = cur.CanView || p.CanView
			cur.CanCreate = cur.CanCreate || p.CanCreate
			cur.CanEdit = cur.CanEdit || p.CanEdit
			out[m.Key] = cur
		}
	}
	return out
}
