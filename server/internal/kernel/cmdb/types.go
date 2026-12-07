package cmdb

import (
	"time"

	"ops-platform/server/internal/kernel/metadata"
)

const MaxClosureHops = 5

// ClassAttribute defines a custom or inherited attribute on a CMDB class.
type ClassAttribute struct {
	Name     string            `json:"name"`
	Type     string            `json:"type"`
	Label    metadata.I18nText `json:"label"`
	Required bool              `json:"required,omitempty"`
}

// ClassMeta represents an OO CMDB class using materialized-path single inheritance + traits mixin.
type ClassMeta struct {
	ID                  int64             `json:"id"`
	TenantID            int64             `json:"tenantId"`
	ClassKey            string            `json:"classKey"`
	ParentPath          string            `json:"parentPath"`
	ClassPath           string            `json:"classPath"`
	DisplayName         metadata.I18nText `json:"displayName"`
	Description         metadata.I18nText `json:"description"`
	IsAbstract          bool              `json:"isAbstract"`
	Layer               string            `json:"layer"` // BUSINESS_SERVICE | APPLICATION | MIDDLEWARE | INFRASTRUCTURE
	IconKey             string            `json:"iconKey"`
	Traits              []string          `json:"traits"`
	InheritedTraits     []string          `json:"inheritedTraits"`
	Attributes          []ClassAttribute  `json:"attributes"`
	InheritedAttributes []ClassAttribute  `json:"inheritedAttributes"`
	CreatedAtUTC        time.Time         `json:"createdAtUtc"`
}

// RelClassMeta represents a first-class relationship type with semantic labels,
// source/target class path inheritance constraints, cardinality, and fault propagation rules.
type RelClassMeta struct {
	ID               int64             `json:"id"`
	TenantID         int64             `json:"tenantId"`
	RelKey           string            `json:"relKey"`
	DisplayName      metadata.I18nText `json:"displayName"`
	ForwardLabel     metadata.I18nText `json:"forwardLabel"`
	ReverseLabel     metadata.I18nText `json:"reverseLabel"`
	SourceClassPath  string            `json:"sourceClassPath"`
	TargetClassPath  string            `json:"targetClassPath"`
	Cardinality      string            `json:"cardinality"`      // 1:1 | 1:N | N:1 | M:N
	FaultPropagation string            `json:"faultPropagation"` // UPSTREAM | DOWNSTREAM | BIDIRECTIONAL | NONE
	ImpactWeight     float64           `json:"impactWeight"`
	CreatedAtUTC     time.Time         `json:"createdAtUtc"`
}

// CIInstance represents a hybrid-storage configuration item (physical columns + JSON customFields).
type CIInstance struct {
	ID              int64             `json:"id"`
	TenantID        int64             `json:"tenantId"`
	CICode          string            `json:"ciCode"`
	ClassID         int64             `json:"classId"`
	ClassKey        string            `json:"classKey"`
	ClassPath       string            `json:"classPath"`
	Layer           string            `json:"layer"`
	IconKey         string            `json:"iconKey"`
	Traits          []string          `json:"traits"`
	Name            metadata.I18nText `json:"name"`
	LifecycleStatus string            `json:"lifecycleStatus"`
	EnvTier         string            `json:"envTier"`
	OwnerUserID     int64             `json:"ownerUserId"`
	OrgPath         string            `json:"orgPath"`
	SupportGroupID  int64             `json:"supportGroupId"`
	SiteRegion      string            `json:"siteRegion"`
	CustomFields    map[string]any    `json:"customFields"`
	CreatedAtUTC    time.Time         `json:"createdAtUtc"`
	UpdatedAtUTC    time.Time         `json:"updatedAtUtc"`
}

// RelInstance represents a directed relationship edge between two CIs.
type RelInstance struct {
	ID           int64          `json:"id"`
	TenantID     int64          `json:"tenantId"`
	RelClassID   int64          `json:"relClassId"`
	RelKey       string         `json:"relKey"`
	SourceCIID   int64          `json:"sourceCiId"`
	TargetCIID   int64          `json:"targetCiId"`
	Attributes   map[string]any `json:"attributes"`
	CreatedAtUTC time.Time      `json:"createdAtUtc"`
}

// TopologyNode is a G6-ready graph node enriched with swimlane layer and bilingual metadata.
type TopologyNode struct {
	ID              int64             `json:"id"`
	CICode          string            `json:"ciCode"`
	Name            metadata.I18nText `json:"name"`
	ClassKey        string            `json:"classKey"`
	ClassPath       string            `json:"classPath"`
	Layer           string            `json:"layer"`
	IconKey         string            `json:"iconKey"`
	LifecycleStatus string            `json:"lifecycleStatus"`
	EnvTier         string            `json:"envTier"`
	SiteRegion      string            `json:"siteRegion"`
	Traits          []string          `json:"traits"`
	CustomFields    map[string]any    `json:"customFields"`
}

// TopologyEdge is a G6-ready graph edge with bilingual forward/reverse semantics and fault weight.
type TopologyEdge struct {
	ID               int64             `json:"id"`
	RelKey           string            `json:"relKey"`
	SourceCIID       int64             `json:"sourceCiId"`
	TargetCIID       int64             `json:"targetCiId"`
	ForwardLabel     metadata.I18nText `json:"forwardLabel"`
	ReverseLabel     metadata.I18nText `json:"reverseLabel"`
	FaultPropagation string            `json:"faultPropagation"`
	ImpactWeight     float64           `json:"impactWeight"`
}

// TopologyGraph bundles all swimlane nodes, edges, and closure table stats for a tenant.
type TopologyGraph struct {
	TenantID     int64          `json:"tenantId"`
	Nodes        []TopologyNode `json:"nodes"`
	Edges        []TopologyEdge `json:"edges"`
	ClosureCount int            `json:"closureCount"`
	MaxHops      int            `json:"maxHops"`
}

// ImpactChainStep explains a single dependency edge and its relationship strength in an impact path.
type ImpactChainStep struct {
	SourceCIID    int64             `json:"sourceCiId"`
	SourceCICode  string            `json:"sourceCiCode"`
	TargetCIID    int64             `json:"targetCiId"`
	TargetCICode  string            `json:"targetCiCode"`
	RelKey        string            `json:"relKey"`
	RelLabel      metadata.I18nText `json:"relLabel"`
	ImpactWeight  float64           `json:"impactWeight"`
	StrengthLevel string            `json:"strengthLevel"` // STRONG | MEDIUM | WEAK
}

// ImpactedNode describes an upstream CI impacted when a target CI fails or changes.
type ImpactedNode struct {
	CIID          int64             `json:"ciId"`
	CICode        string            `json:"ciCode"`
	Name          metadata.I18nText `json:"name"`
	ClassPath     string            `json:"classPath"`
	Layer         string            `json:"layer"`
	Depth         int               `json:"depth"`
	ImpactScore   float64           `json:"impactScore"`
	ImpactPercent int               `json:"impactPercent"`
	ImpactLevel   string            `json:"impactLevel"` // CRITICAL | HIGH | MEDIUM | LOW
	PathCIIDs     []int64           `json:"pathCiIds"`
	RelationChain []ImpactChainStep `json:"relationChain"`
}

// ImpactAnalysisResult summarizes blast radius from both 5-hop closure table & WITH RECURSIVE check.
type ImpactAnalysisResult struct {
	TargetCI               CIInstance     `json:"targetCi"`
	MaxHops                int            `json:"maxHops"`
	ImpactedNodes          []ImpactedNode `json:"impactedNodes"`
	ImpactedEdgeIDs        []int64        `json:"impactedEdgeIds"`
	ClosureQueryLatencyMS  float64        `json:"closureQueryLatencyMs"`
	RecursiveVerifiedCount int            `json:"recursiveVerifiedCount"`
}
