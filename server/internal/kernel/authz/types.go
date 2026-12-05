package authz

import "time"

// ScopeType enumerates the 6 standard L2 DataScopes defined in OpsPlatform architecture.
type ScopeType string

const (
	ScopeTenantAll            ScopeType = "TENANT_ALL"
	ScopeOrgSubtree           ScopeType = "ORG_SUBTREE"
	ScopeSupportGroup         ScopeType = "SUPPORT_GROUP"
	ScopeSiteRegion           ScopeType = "SITE_REGION"
	ScopeCMDBClassPath        ScopeType = "CMDB_CLASS_PATH"
	ScopeCMDBTopologySubgraph ScopeType = "CMDB_TOPOLOGY_SUBGRAPH"
)

// RoleBinding is the atomic (Subject, Role, DataScope) triple persisted in iam_role_binding.
// Keeping Role and DataScope atomically bound eliminates cross-role Cartesian product escalation.
type RoleBinding struct {
	ID          int64     `db:"id" json:"id"`
	TenantID    int64     `db:"tenant_id" json:"tenantId"`
	SubjectType string    `db:"subject_type" json:"subjectType"` // USER | SUPPORT_GROUP
	SubjectID   int64     `db:"subject_id" json:"subjectId"`
	RoleCode    string    `db:"role_code" json:"roleCode"`
	ScopeType   ScopeType `db:"scope_type" json:"scopeType"`
	ScopeValue  string    `db:"scope_value" json:"scopeValue"`
}

// AccessIntent is required by ScopedRepo on every data query to enforce L0..L4.
type AccessIntent struct {
	TenantID  int64
	UserID    int64
	Resource  string // e.g., "scope_record"
	Action    string // e.g., "read", "write"
	EntityRef string // e.g., "iam.demo:scope_record" for L3 ticket_participant union
	Limit     int
	Offset    int
}

// FieldAccessMode defines L4 state-driven field visibility & mutability.
type FieldAccessMode string

const (
	FieldWrite  FieldAccessMode = "WRITE"
	FieldRead   FieldAccessMode = "READ"
	FieldMask   FieldAccessMode = "MASK"
	FieldHidden FieldAccessMode = "HIDDEN"
)

// ScopeDemoRecord mirrors a row in iam_scope_demo_record used for M1 5-layer verification.
type ScopeDemoRecord struct {
	ID             int64     `db:"id" json:"id"`
	TenantID       int64     `db:"tenant_id" json:"tenantId"`
	RecordNo       string    `db:"record_no" json:"recordNo"`
	TitleJSON      string    `db:"title_json" json:"-"`
	TitleZhCN      string    `db:"-" json:"titleZhCn"`
	TitleEnUS      string    `db:"-" json:"titleEnUs"`
	State          string    `db:"state" json:"state"`
	OrgPath        string    `db:"org_path" json:"orgPath"`
	SupportGroupID int64     `db:"support_group_id" json:"supportGroupId"`
	SiteRegion     string    `db:"site_region" json:"siteRegion"`
	CMDBClassPath  string    `db:"cmdb_class_path" json:"cmdbClassPath"`
	CMDBCIID       int64     `db:"cmdb_ci_id" json:"cmdbCiId"`
	OwnerPhone     string    `db:"owner_phone" json:"ownerPhone"`
	InternalCost   string    `db:"internal_cost" json:"internalCost"`
	CreatedAtUTC   time.Time `db:"created_at_utc" json:"createdAtUtc"`
	FieldPolicies  map[string]FieldAccessMode `db:"-" json:"fieldPolicies"`
}

// WovenQuery holds the compiled CTE UNION SQL, arguments, and diagnostics.
type WovenQuery struct {
	SQL               string   `json:"sql"`
	Args              []any    `json:"-"`
	AuthorizedRoles   []string `json:"authorizedRoles"`
	ActiveScopeBranch []string `json:"activeScopeBranches"`
	L3ParticipantUsed bool     `json:"l3ParticipantUsed"`
}
