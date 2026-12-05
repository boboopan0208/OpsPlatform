package authz

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
)

// ErrAccessDenied indicates L1 Casbin rejected the requested action across all user role bindings.
var ErrAccessDenied = errors.New("access denied by L1/L2 zero-trust permission funnel")

// ScopeWeaver compiles multi-scope L0+L2+L3 access intents into a single high-performance
// CTE UNION query with per-branch LIMIT stop-loss and deferred join back to the base table.
type ScopeWeaver struct {
	dialect dialect.Dialect
}

// NewScopeWeaver creates a ScopeWeaver bound to the active SQL Dialect.
func NewScopeWeaver(d dialect.Dialect) *ScopeWeaver {
	return &ScopeWeaver{dialect: d}
}

// WeaveScopeDemoQuery compiles a portable ANSI SQL CTE UNION query for iam_scope_demo_record.
func (w *ScopeWeaver) WeaveScopeDemoQuery(intent AccessIntent, allowedBindings []RoleBinding, authorizedRoles []string) (*WovenQuery, error) {
	if intent.TenantID <= 0 {
		return nil, dialect.ErrMissingTenantContext
	}
	if intent.Limit <= 0 {
		intent.Limit = 20
	}
	if intent.Offset < 0 {
		intent.Offset = 0
	}
	branchStopLoss := intent.Limit + intent.Offset

	var branchSQLs []string
	var allArgs []any
	var branchLabels []string

	hasTenantAll := false
	for _, b := range allowedBindings {
		if b.ScopeType == ScopeTenantAll {
			hasTenantAll = true
			break
		}
	}

	if hasTenantAll {
		branchSQLs = append(branchSQLs,
			"SELECT id FROM (SELECT id FROM iam_scope_demo_record WHERE tenant_id = ? ORDER BY id DESC LIMIT ?) b_all",
		)
		allArgs = append(allArgs, intent.TenantID, branchStopLoss)
		branchLabels = append(branchLabels, "L2:TENANT_ALL(*)")
	} else {
		for idx, b := range allowedBindings {
			alias := fmt.Sprintf("b%d", idx)
			switch b.ScopeType {
			case ScopeOrgSubtree:
				prefix := b.ScopeValue
				if !strings.HasSuffix(prefix, "%") {
					prefix = prefix + "%"
				}
				branchSQLs = append(branchSQLs,
					fmt.Sprintf("SELECT id FROM (SELECT id FROM iam_scope_demo_record WHERE tenant_id = ? AND org_path LIKE ? ORDER BY id DESC LIMIT ?) %s", alias),
				)
				allArgs = append(allArgs, intent.TenantID, prefix, branchStopLoss)
				branchLabels = append(branchLabels, fmt.Sprintf("L2:ORG_SUBTREE(%s)", b.ScopeValue))

			case ScopeSupportGroup:
				sgID, err := strconv.ParseInt(strings.TrimSpace(b.ScopeValue), 10, 64)
				if err != nil {
					continue
				}
				branchSQLs = append(branchSQLs,
					fmt.Sprintf("SELECT id FROM (SELECT id FROM iam_scope_demo_record WHERE tenant_id = ? AND support_group_id = ? ORDER BY id DESC LIMIT ?) %s", alias),
				)
				allArgs = append(allArgs, intent.TenantID, sgID, branchStopLoss)
				branchLabels = append(branchLabels, fmt.Sprintf("L2:SUPPORT_GROUP(%d)", sgID))

			case ScopeSiteRegion:
				branchSQLs = append(branchSQLs,
					fmt.Sprintf("SELECT id FROM (SELECT id FROM iam_scope_demo_record WHERE tenant_id = ? AND site_region = ? ORDER BY id DESC LIMIT ?) %s", alias),
				)
				allArgs = append(allArgs, intent.TenantID, b.ScopeValue, branchStopLoss)
				branchLabels = append(branchLabels, fmt.Sprintf("L2:SITE_REGION(%s)", b.ScopeValue))

			case ScopeCMDBClassPath:
				prefix := b.ScopeValue
				if !strings.HasSuffix(prefix, "%") {
					prefix = prefix + "%"
				}
				branchSQLs = append(branchSQLs,
					fmt.Sprintf("SELECT id FROM (SELECT id FROM iam_scope_demo_record WHERE tenant_id = ? AND cmdb_class_path LIKE ? ORDER BY id DESC LIMIT ?) %s", alias),
				)
				allArgs = append(allArgs, intent.TenantID, prefix, branchStopLoss)
				branchLabels = append(branchLabels, fmt.Sprintf("L2:CMDB_CLASS_PATH(%s)", b.ScopeValue))

			case ScopeCMDBTopologySubgraph:
				// Comma-separated reachable CI IDs (populated by M2 cmdb_topology_closure)
				ciIDs := parseIDList(b.ScopeValue)
				if len(ciIDs) == 0 {
					continue
				}
				phs := strings.TrimRight(strings.Repeat("?,", len(ciIDs)), ",")
				branchSQLs = append(branchSQLs,
					fmt.Sprintf("SELECT id FROM (SELECT id FROM iam_scope_demo_record WHERE tenant_id = ? AND cmdb_ci_id IN (%s) ORDER BY id DESC LIMIT ?) %s", phs, alias),
				)
				allArgs = append(allArgs, intent.TenantID)
				for _, cid := range ciIDs {
					allArgs = append(allArgs, cid)
				}
				allArgs = append(allArgs, branchStopLoss)
				branchLabels = append(branchLabels, fmt.Sprintf("L2:CMDB_TOPOLOGY_SUBGRAPH(%s)", b.ScopeValue))
			}
		}

		// L3: Collaborative participation union (ticket_participant)
		if intent.UserID > 0 && intent.EntityRef != "" {
			branchSQLs = append(branchSQLs,
				"SELECT id FROM (SELECT record_id AS id FROM ticket_participant WHERE tenant_id = ? AND entity_ref = ? AND user_id = ? ORDER BY record_id DESC LIMIT ?) b_l3",
			)
			allArgs = append(allArgs, intent.TenantID, intent.EntityRef, intent.UserID, branchStopLoss)
			branchLabels = append(branchLabels, fmt.Sprintf("L3:TICKET_PARTICIPANT(user=%d)", intent.UserID))
		}
	}

	if len(branchSQLs) == 0 {
		return nil, ErrAccessDenied
	}

	rawSQL := fmt.Sprintf(
		"WITH scoped_ids AS (\n  %s\n)\nSELECT r.id, r.tenant_id, r.record_no, r.title_json, r.state, r.org_path, r.support_group_id, r.site_region, r.cmdb_class_path, r.cmdb_ci_id, r.owner_phone, r.internal_cost, r.created_at_utc\nFROM iam_scope_demo_record r\nINNER JOIN scoped_ids s ON r.id = s.id\nWHERE r.tenant_id = ?\nORDER BY r.id DESC\nLIMIT ? OFFSET ?",
		strings.Join(branchSQLs, "\n  UNION\n  "),
	)
	allArgs = append(allArgs, intent.TenantID, intent.Limit, intent.Offset)

	finalSQL, err := rebindPlaceholders(rawSQL, w.dialect)
	if err != nil {
		return nil, err
	}

	return &WovenQuery{
		SQL:               finalSQL,
		Args:              allArgs,
		AuthorizedRoles:   authorizedRoles,
		ActiveScopeBranch: branchLabels,
		L3ParticipantUsed: !hasTenantAll && intent.UserID > 0 && intent.EntityRef != "",
	}, nil
}

func rebindPlaceholders(query string, d dialect.Dialect) (string, error) {
	if d.Name() != dialect.DialectPostgres {
		return query, nil
	}
	return sq.Dollar.ReplacePlaceholders(query)
}

func parseIDList(csv string) []int64 {
	var out []int64
	for _, part := range strings.Split(csv, ",") {
		v, err := strconv.ParseInt(strings.TrimSpace(part), 10, 64)
		if err == nil && v > 0 {
			out = append(out, v)
		}
	}
	return out
}

// ScopedRepo enforces the full L0 -> L1 -> L2 -> L3 -> L4 zero-trust permission funnel
// on every query without ever exposing a raw *sql.DB.
type ScopedRepo struct {
	db     *dialect.ScopedDB
	funnel *FunnelEngine
	weaver *ScopeWeaver
}

// NewScopedRepo creates a tenant- and scope-enforced repository.
func NewScopedRepo(db *dialect.ScopedDB, funnel *FunnelEngine) *ScopedRepo {
	return &ScopedRepo{
		db:     db,
		funnel: funnel,
		weaver: NewScopeWeaver(db.Dialect()),
	}
}

// LoadUserRoleBindings loads atomic (Subject, Role, DataScope) triples for a user AND
// all support groups the user belongs to, strictly isolated by L0 TenantContext.
func (r *ScopedRepo) LoadUserRoleBindings(ctx context.Context, userID int64) ([]RoleBinding, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}

	// 1. Direct user bindings
	qUser, argsUser, err := r.db.Builder().
		Select("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value").
		From("iam_role_binding").
		Where(sq.Eq{"tenant_id": tc.TenantID, "subject_type": "USER", "subject_id": userID}).
		OrderBy("id ASC").
		ToSql()
	if err != nil {
		return nil, err
	}
	var bindings []RoleBinding
	if err := r.db.SelectTenant(ctx, &bindings, qUser, argsUser...); err != nil {
		return nil, err
	}

	// 2. Support group inherited bindings
	qSG, argsSG, err := r.db.Builder().
		Select("support_group_id").
		From("iam_support_group_member").
		Where(sq.Eq{"tenant_id": tc.TenantID, "user_id": userID}).
		ToSql()
	if err != nil {
		return nil, err
	}
	var sgIDs []int64
	if err := r.db.SelectTenant(ctx, &sgIDs, qSG, argsSG...); err != nil {
		return nil, err
	}

	if len(sgIDs) > 0 {
		qGroupBind, argsGroupBind, err := r.db.Builder().
			Select("id", "tenant_id", "subject_type", "subject_id", "role_code", "scope_type", "scope_value").
			From("iam_role_binding").
			Where(sq.Eq{"tenant_id": tc.TenantID, "subject_type": "SUPPORT_GROUP", "subject_id": sgIDs}).
			OrderBy("id ASC").
			ToSql()
		if err != nil {
			return nil, err
		}
		var sgBindings []RoleBinding
		if err := r.db.SelectTenant(ctx, &sgBindings, qGroupBind, argsGroupBind...); err != nil {
			return nil, err
		}
		bindings = append(bindings, sgBindings...)
	}

	return bindings, nil
}

// QueryScopeDemoRecords executes the full 5-layer permission funnel (L0 -> L1 -> L2 -> L3 -> L4)
// and returns the filtered, L4-masked records alongside ScopeWeaver CTE diagnostics.
func (r *ScopedRepo) QueryScopeDemoRecords(ctx context.Context, intent AccessIntent) ([]ScopeDemoRecord, *WovenQuery, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, nil, err
	}
	// Hard-bind intent TenantID to verified L0 TenantContext
	intent.TenantID = tc.TenantID

	bindings, err := r.LoadUserRoleBindings(ctx, intent.UserID)
	if err != nil {
		return nil, nil, err
	}

	// L1 + L2 atomic triple filter (anti-Cartesian-product!)
	allowedBindings, authorizedRoles, err := r.funnel.FilterAuthorizedBindings(bindings, intent.Resource, intent.Action)
	if err != nil {
		return nil, nil, err
	}
	if len(allowedBindings) == 0 {
		return nil, nil, ErrAccessDenied
	}

	woven, err := r.weaver.WeaveScopeDemoQuery(intent, allowedBindings, authorizedRoles)
	if err != nil {
		return nil, nil, err
	}

	var rows []ScopeDemoRecord
	if err := r.db.SelectTenant(ctx, &rows, woven.SQL, woven.Args...); err != nil {
		return nil, woven, fmt.Errorf("execute ScopeWeaver CTE query: %w", err)
	}

	// Decode bilingual titles and apply L4 state-driven field policies & masking
	for i := range rows {
		var titleMap struct {
			ZhCN string `json:"zh-CN"`
			EnUS string `json:"en-US"`
		}
		if json.Unmarshal([]byte(rows[i].TitleJSON), &titleMap) == nil {
			rows[i].TitleZhCN = titleMap.ZhCN
			rows[i].TitleEnUS = titleMap.EnUS
		}
		r.funnel.ApplyL4Masking(&rows[i], authorizedRoles)
	}

	return rows, woven, nil
}
