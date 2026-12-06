package authz

import (
	"fmt"
	"strings"

	"github.com/casbin/casbin/v2"
	"github.com/casbin/casbin/v2/model"
)

const rbacModelConf = `
[request_definition]
r = sub, obj, act

[policy_definition]
p = sub, obj, act

[policy_effect]
e = some(where (p.eft == allow))

[matchers]
m = (r.sub == p.sub) && (p.obj == "*" || r.obj == p.obj) && (p.act == "*" || r.act == p.act)
`

// FunnelEngine implements L1 Casbin RBAC, L2 atomic triple filtering, and L4 state-driven field masking.
type FunnelEngine struct {
	enforcer *casbin.Enforcer
}

// NewFunnelEngine builds an in-memory Casbin v2 L1 enforcer with M1 standard RBAC policies.
func NewFunnelEngine() (*FunnelEngine, error) {
	m, err := model.NewModelFromString(rbacModelConf)
	if err != nil {
		return nil, fmt.Errorf("init casbin model: %w", err)
	}
	e, err := casbin.NewEnforcer(m)
	if err != nil {
		return nil, fmt.Errorf("init casbin enforcer: %w", err)
	}

	policies := [][]string{
		// Platform super administrator: full access including license governance
		{"SUPER_ADMIN", "*", "*"},
		// Tenant administrator: full access within own tenant (still strictly L0 isolated!)
		{"TENANT_ADMIN", "*", "*"},
		// Operations engineer: read/write operational records, CMDB & incidents, read org, calendars & SLA
		{"OPS_ENGINEER", "scope_record", "read"},
		{"OPS_ENGINEER", "scope_record", "write"},
		{"OPS_ENGINEER", "cmdb", "read"},
		{"OPS_ENGINEER", "cmdb", "write"},
		{"OPS_ENGINEER", "incident", "read"},
		{"OPS_ENGINEER", "incident", "write"},
		{"OPS_ENGINEER", "sla", "read"},
		{"OPS_ENGINEER", "sla", "write"},
		{"OPS_ENGINEER", "catalog", "read"},
		{"OPS_ENGINEER", "catalog", "write"},
		{"OPS_ENGINEER", "workflow", "read"},
		{"OPS_ENGINEER", "workflow", "write"},
		{"OPS_ENGINEER", "change", "read"},
		{"OPS_ENGINEER", "change", "write"},
		{"OPS_ENGINEER", "ai", "read"},
		{"OPS_ENGINEER", "ai", "write"},
		{"OPS_ENGINEER", "mcp", "read"},
		{"OPS_ENGINEER", "mcp", "write"},
		{"OPS_ENGINEER", "calendar", "read"},
		{"OPS_ENGINEER", "org", "read"},
		// Site auditor: read-only operational records, CMDB, incidents, catalog, workflow, change, ai, calendars & org
		{"SITE_AUDITOR", "scope_record", "read"},
		{"SITE_AUDITOR", "cmdb", "read"},
		{"SITE_AUDITOR", "incident", "read"},
		{"SITE_AUDITOR", "sla", "read"},
		{"SITE_AUDITOR", "catalog", "read"},
		{"SITE_AUDITOR", "workflow", "read"},
		{"SITE_AUDITOR", "change", "read"},
		{"SITE_AUDITOR", "ai", "read"},
		{"SITE_AUDITOR", "mcp", "read"},
		{"SITE_AUDITOR", "calendar", "read"},
		{"SITE_AUDITOR", "org", "read"},
		// Basic requester: read own participating records via L3 + submit catalog requests
		{"REQUESTER", "scope_record", "read"},
		{"REQUESTER", "catalog", "read"},
		{"REQUESTER", "catalog", "write"},
		{"REQUESTER", "workflow", "read"},
	}

	for _, p := range policies {
		if _, err := e.AddPolicy(p); err != nil {
			return nil, fmt.Errorf("add casbin policy %v: %w", p, err)
		}
	}

	return &FunnelEngine{enforcer: e}, nil
}

// EnforceL1 checks whether a single role is permitted to perform (resource, action).
func (f *FunnelEngine) EnforceL1(roleCode, resource, action string) (bool, error) {
	return f.enforcer.Enforce(roleCode, resource, action)
}

// FilterAuthorizedBindings enforces atomic (Subject, Role, DataScope) evaluation:
// ONLY bindings whose RoleCode is authorized by L1 Casbin for (resource, action)
// survive into L2 ScopeWeaver! This mathematically prevents cross-role Cartesian product escalation.
func (f *FunnelEngine) FilterAuthorizedBindings(bindings []RoleBinding, resource, action string) ([]RoleBinding, []string, error) {
	var allowed []RoleBinding
	roleSet := make(map[string]struct{})
	var roles []string

	for _, b := range bindings {
		ok, err := f.EnforceL1(b.RoleCode, resource, action)
		if err != nil {
			return nil, nil, err
		}
		if ok {
			allowed = append(allowed, b)
			if _, exists := roleSet[b.RoleCode]; !exists {
				roleSet[b.RoleCode] = struct{}{}
				roles = append(roles, b.RoleCode)
			}
		}
	}
	return allowed, roles, nil
}

// ResolveFieldPolicies computes L4 state-driven field permissions for a record based on
// the highest authorized role(s) and current lifecycle state (OPEN, IN_PROGRESS, CLOSED).
func (f *FunnelEngine) ResolveFieldPolicies(authorizedRoles []string, state string) map[string]FieldAccessMode {
	isAdmin := false
	isEngineer := false
	for _, r := range authorizedRoles {
		switch r {
		case "SUPER_ADMIN", "TENANT_ADMIN":
			isAdmin = true
		case "OPS_ENGINEER":
			isEngineer = true
		}
	}

	stateUpper := strings.ToUpper(strings.TrimSpace(state))
	policies := map[string]FieldAccessMode{
		"title":         FieldRead,
		"state":         FieldRead,
		"owner_phone":   FieldMask,
		"internal_cost": FieldMask,
	}

	if isAdmin {
		policies["title"] = FieldWrite
		policies["state"] = FieldWrite
		policies["owner_phone"] = FieldWrite
		policies["internal_cost"] = FieldWrite
		if stateUpper == "CLOSED" {
			policies["title"] = FieldRead
			policies["state"] = FieldRead
		}
		return policies
	}

	if isEngineer {
		switch stateUpper {
		case "OPEN", "IN_PROGRESS":
			policies["title"] = FieldWrite
			policies["state"] = FieldWrite
			policies["owner_phone"] = FieldRead
			policies["internal_cost"] = FieldMask
		case "CLOSED":
			// State-driven lock & masking once record is closed
			policies["title"] = FieldRead
			policies["state"] = FieldRead
			policies["owner_phone"] = FieldMask
			policies["internal_cost"] = FieldMask
		}
		return policies
	}

	// SITE_AUDITOR / REQUESTER: read-only + strict PII & cost masking
	policies["owner_phone"] = FieldMask
	policies["internal_cost"] = FieldMask
	return policies
}

// ApplyL4Masking mutates a ScopeDemoRecord in-place according to L4 field policies.
func (f *FunnelEngine) ApplyL4Masking(rec *ScopeDemoRecord, authorizedRoles []string) {
	policies := f.ResolveFieldPolicies(authorizedRoles, rec.State)
	rec.FieldPolicies = policies

	if policies["owner_phone"] == FieldMask {
		rec.OwnerPhone = maskPhone(rec.OwnerPhone)
	} else if policies["owner_phone"] == FieldHidden {
		rec.OwnerPhone = ""
	}

	if policies["internal_cost"] == FieldMask {
		rec.InternalCost = "*** (MASKED)"
	} else if policies["internal_cost"] == FieldHidden {
		rec.InternalCost = ""
	}
}

func maskPhone(phone string) string {
	p := strings.TrimSpace(phone)
	if len(p) >= 7 {
		return p[:3] + "****" + p[len(p)-4:]
	}
	return "****"
}
