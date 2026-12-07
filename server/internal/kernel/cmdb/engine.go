package cmdb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

var (
	ErrAbstractClassInstantiation = errors.New("cannot instantiate an abstract CMDB class")
	ErrRelationshipConstraint     = errors.New("relationship violates class path or cardinality constraint")
	ErrCycleDetected              = errors.New("relationship rejected: cycle detected in CMDB dependency graph")
	ErrDuplicateRelation          = errors.New("relationship already exists between source and target CI")
	ErrSelfLoopNotAllowed         = errors.New("self-loop relationship is not allowed")
)

type dbClassRow struct {
	ID              int64     `db:"id"`
	TenantID        int64     `db:"tenant_id"`
	ClassKey        string    `db:"class_key"`
	ParentPath      string    `db:"parent_path"`
	ClassPath       string    `db:"class_path"`
	DisplayNameJSON string    `db:"display_name_json"`
	DescriptionJSON string    `db:"description_json"`
	IsAbstract      int       `db:"is_abstract"`
	Layer           string    `db:"layer"`
	IconKey         string    `db:"icon_key"`
	TraitsJSON      string    `db:"traits_json"`
	AttributesJSON  string    `db:"attributes_json"`
	CreatedAtUTC    time.Time `db:"created_at_utc"`
}

type dbRelClassRow struct {
	ID               int64     `db:"id"`
	TenantID         int64     `db:"tenant_id"`
	RelKey           string    `db:"rel_key"`
	DisplayNameJSON  string    `db:"display_name_json"`
	ForwardLabelJSON string    `db:"forward_label_json"`
	ReverseLabelJSON string    `db:"reverse_label_json"`
	SourceClassPath  string    `db:"source_class_path"`
	TargetClassPath  string    `db:"target_class_path"`
	Cardinality      string    `db:"cardinality"`
	FaultPropagation string    `db:"fault_propagation"`
	ImpactWeight     float64   `db:"impact_weight"`
	CreatedAtUTC     time.Time `db:"created_at_utc"`
}

type dbCIRow struct {
	ID               int64     `db:"id"`
	TenantID         int64     `db:"tenant_id"`
	CICode           string    `db:"ci_code"`
	ClassID          int64     `db:"class_id"`
	ClassPath        string    `db:"class_path"`
	NameJSON         string    `db:"name_json"`
	LifecycleStatus  string    `db:"lifecycle_status"`
	EnvTier          string    `db:"env_tier"`
	OwnerUserID      int64     `db:"owner_user_id"`
	OrgPath          string    `db:"org_path"`
	SupportGroupID   int64     `db:"support_group_id"`
	SiteRegion       string    `db:"site_region"`
	CustomFieldsJSON string    `db:"custom_fields_json"`
	CreatedAtUTC     time.Time `db:"created_at_utc"`
	UpdatedAtUTC     time.Time `db:"updated_at_utc"`
}

type dbRelRow struct {
	ID             int64     `db:"id"`
	TenantID       int64     `db:"tenant_id"`
	RelClassID     int64     `db:"rel_class_id"`
	RelKey         string    `db:"rel_key"`
	SourceCIID     int64     `db:"source_ci_id"`
	TargetCIID     int64     `db:"target_ci_id"`
	AttributesJSON string    `db:"attributes_json"`
	CreatedAtUTC   time.Time `db:"created_at_utc"`
}

type dbClosureRow struct {
	AncestorCIID   int64   `db:"ancestor_ci_id"`
	DescendantCIID int64   `db:"descendant_ci_id"`
	Depth          int     `db:"depth"`
	PathStr        string  `db:"path_str"`
	ImpactScore    float64 `db:"impact_score"`
}

// Engine implements the object-oriented CMDB & dynamic topology kernel.
type Engine struct {
	db *dialect.ScopedDB
}

// NewEngine creates a tenant-isolated CMDB engine.
func NewEngine(db *dialect.ScopedDB) *Engine {
	return &Engine{db: db}
}

func decodeI18n(raw string) metadata.I18nText {
	var out metadata.I18nText
	_ = json.Unmarshal([]byte(raw), &out)
	return out
}

// ListClasses returns all tenant CMDB classes with materialized-path inherited traits and attributes resolved.
func (e *Engine) ListClasses(ctx context.Context) ([]ClassMeta, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}

	q, args, err := e.db.Builder().
		Select("id", "tenant_id", "class_key", "parent_path", "class_path", "display_name_json", "description_json", "is_abstract", "layer", "icon_key", "traits_json", "attributes_json", "created_at_utc").
		From("cmdb_class_meta").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("class_path ASC").
		ToSql()
	if err != nil {
		return nil, err
	}

	var rows []dbClassRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}

	classes := make([]ClassMeta, 0, len(rows))
	for _, r := range rows {
		var traits []string
		_ = json.Unmarshal([]byte(r.TraitsJSON), &traits)
		if traits == nil {
			traits = []string{}
		}
		var attrs []ClassAttribute
		_ = json.Unmarshal([]byte(r.AttributesJSON), &attrs)
		if attrs == nil {
			attrs = []ClassAttribute{}
		}
		classes = append(classes, ClassMeta{
			ID:           r.ID,
			TenantID:     r.TenantID,
			ClassKey:     r.ClassKey,
			ParentPath:   r.ParentPath,
			ClassPath:    r.ClassPath,
			DisplayName:  decodeI18n(r.DisplayNameJSON),
			Description:  decodeI18n(r.DescriptionJSON),
			IsAbstract:   r.IsAbstract == 1,
			Layer:        r.Layer,
			IconKey:      normalizeIconKey(r.IconKey, r.ClassKey),
			Traits:       traits,
			Attributes:   attrs,
			CreatedAtUTC: r.CreatedAtUTC,
		})
	}

	// Resolve materialized-path inheritance (ancestors are prefixes of class_path)
	for i := range classes {
		traitSet := make(map[string]struct{})
		var mergedTraits []string
		attrMap := make(map[string]int)
		var mergedAttrs []ClassAttribute

		for _, candidate := range classes {
			if strings.HasPrefix(classes[i].ClassPath, candidate.ClassPath) {
				for _, tr := range candidate.Traits {
					if _, exists := traitSet[tr]; !exists {
						traitSet[tr] = struct{}{}
						mergedTraits = append(mergedTraits, tr)
					}
				}
				for _, attr := range candidate.Attributes {
					if idx, exists := attrMap[attr.Name]; exists {
						mergedAttrs[idx] = attr
					} else {
						attrMap[attr.Name] = len(mergedAttrs)
						mergedAttrs = append(mergedAttrs, attr)
					}
				}
			}
		}
		if mergedTraits == nil {
			mergedTraits = []string{}
		}
		if mergedAttrs == nil {
			mergedAttrs = []ClassAttribute{}
		}
		classes[i].InheritedTraits = mergedTraits
		classes[i].InheritedAttributes = mergedAttrs
	}

	return classes, nil
}

// CreateClassInput defines parameters for adding a new OO CMDB subclass.
type CreateClassInput struct {
	ClassKey    string
	ParentPath  string
	DisplayName metadata.I18nText
	Description metadata.I18nText
	IsAbstract  bool
	Layer       string
	IconKey     string
	Traits      []string
	Attributes  []ClassAttribute
}

func normalizeIconKey(iconKey, classKey string) string {
	k := strings.TrimSpace(iconKey)
	if k != "" {
		return k
	}
	switch strings.ToLower(strings.TrimSpace(classKey)) {
	case "businessservice":
		return "business_service"
	case "application":
		return "application"
	case "middleware":
		return "middleware"
	case "database":
		return "database"
	case "k8scluster":
		return "k8s_cluster"
	case "virtualmachine":
		return "virtual_machine"
	case "cloudservice":
		return "cloud_service"
	default:
		return "server"
	}
}

// UpdateClassIcon persists a configurable icon key for a CMDB class within the current tenant.
func (e *Engine) UpdateClassIcon(ctx context.Context, classID int64, iconKey string) (*ClassMeta, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	cleaned := strings.TrimSpace(iconKey)
	if cleaned == "" {
		return nil, fmt.Errorf("iconKey is required")
	}

	q, args, err := e.db.Builder().
		Update("cmdb_class_meta").
		Set("icon_key", cleaned).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": classID}).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}

	classes, err := e.ListClasses(ctx)
	if err != nil {
		return nil, err
	}
	for i := range classes {
		if classes[i].ID == classID {
			return &classes[i], nil
		}
	}
	return nil, fmt.Errorf("CMDB class %d not found in tenant", classID)
}

// CreateClass registers a new CMDB class under an existing parent materialized path.
func (e *Engine) CreateClass(ctx context.Context, in CreateClassInput) (*ClassMeta, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}

	key := strings.TrimSpace(in.ClassKey)
	if key == "" {
		return nil, fmt.Errorf("classKey is required")
	}
	parent := strings.TrimSpace(in.ParentPath)
	if parent == "" {
		parent = "/BaseElement/"
	}
	if !strings.HasPrefix(parent, "/") {
		parent = "/" + parent
	}
	if !strings.HasSuffix(parent, "/") {
		parent = parent + "/"
	}

	classes, err := e.ListClasses(ctx)
	if err != nil {
		return nil, err
	}
	parentFound := false
	parentLayer := "INFRASTRUCTURE"
	for _, c := range classes {
		if c.ClassPath == parent {
			parentFound = true
			if c.Layer != "" {
				parentLayer = c.Layer
			}
		}
	}
	if !parentFound {
		return nil, fmt.Errorf("parent class path %q does not exist", parent)
	}

	newPath := parent + key + "/"
	for _, c := range classes {
		if c.ClassPath == newPath || strings.EqualFold(c.ClassKey, key) {
			return nil, fmt.Errorf("CMDB class %q already exists", key)
		}
	}

	layer := strings.TrimSpace(in.Layer)
	if layer == "" {
		layer = parentLayer
	}
	traits := in.Traits
	if traits == nil {
		traits = []string{}
	}
	attrs := in.Attributes
	if attrs == nil {
		attrs = []ClassAttribute{}
	}

	nameJSON, _ := json.Marshal(in.DisplayName)
	descJSON, _ := json.Marshal(in.Description)
	traitsJSON, _ := json.Marshal(traits)
	attrsJSON, _ := json.Marshal(attrs)
	isAbs := 0
	if in.IsAbstract {
		isAbs = 1
	}

	now := time.Now().UTC().Truncate(time.Second)
	id := e.db.NextID()
	iconKey := normalizeIconKey(in.IconKey, key)
	q, args, err := e.db.Builder().
		Insert("cmdb_class_meta").
		Columns("id", "tenant_id", "class_key", "parent_path", "class_path", "display_name_json", "description_json", "is_abstract", "layer", "icon_key", "traits_json", "attributes_json", "created_at_utc").
		Values(id, tc.TenantID, key, parent, newPath, string(nameJSON), string(descJSON), isAbs, layer, iconKey, string(traitsJSON), string(attrsJSON), now).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}

	updated, err := e.ListClasses(ctx)
	if err != nil {
		return nil, err
	}
	for _, c := range updated {
		if c.ID == id {
			cp := c
			return &cp, nil
		}
	}
	return nil, fmt.Errorf("created class %d not found", id)
}

// ListRelClasses lists all first-class relationship types in the current tenant.
func (e *Engine) ListRelClasses(ctx context.Context) ([]RelClassMeta, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}

	q, args, err := e.db.Builder().
		Select("id", "tenant_id", "rel_key", "display_name_json", "forward_label_json", "reverse_label_json", "source_class_path", "target_class_path", "cardinality", "fault_propagation", "impact_weight", "created_at_utc").
		From("cmdb_rel_class_meta").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("id ASC").
		ToSql()
	if err != nil {
		return nil, err
	}
	var rows []dbRelClassRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}

	out := make([]RelClassMeta, 0, len(rows))
	for _, r := range rows {
		out = append(out, RelClassMeta{
			ID:               r.ID,
			TenantID:         r.TenantID,
			RelKey:           r.RelKey,
			DisplayName:      decodeI18n(r.DisplayNameJSON),
			ForwardLabel:     decodeI18n(r.ForwardLabelJSON),
			ReverseLabel:     decodeI18n(r.ReverseLabelJSON),
			SourceClassPath:  r.SourceClassPath,
			TargetClassPath:  r.TargetClassPath,
			Cardinality:      r.Cardinality,
			FaultPropagation: r.FaultPropagation,
			ImpactWeight:     r.ImpactWeight,
			CreatedAtUTC:     r.CreatedAtUTC,
		})
	}
	return out, nil
}

// ListCIs queries hybrid-storage CIs with optional materialized-path subclass prefix filter & keyword search.
func (e *Engine) ListCIs(ctx context.Context, classPathPrefix, search string) ([]CIInstance, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}

	classes, err := e.ListClasses(ctx)
	if err != nil {
		return nil, err
	}
	classByID := make(map[int64]ClassMeta, len(classes))
	for _, c := range classes {
		classByID[c.ID] = c
	}

	qb := e.db.Builder().
		Select("id", "tenant_id", "ci_code", "class_id", "class_path", "name_json", "lifecycle_status", "env_tier", "owner_user_id", "org_path", "support_group_id", "site_region", "custom_fields_json", "created_at_utc", "updated_at_utc").
		From("cmdb_ci_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("id ASC")

	if p := strings.TrimSpace(classPathPrefix); p != "" {
		qb = qb.Where(sq.Like{"class_path": p + "%"})
	}

	q, args, err := qb.ToSql()
	if err != nil {
		return nil, err
	}

	var rows []dbCIRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}

	needle := strings.ToLower(strings.TrimSpace(search))
	out := make([]CIInstance, 0, len(rows))
	for _, r := range rows {
		name := decodeI18n(r.NameJSON)
		if needle != "" &&
			!strings.Contains(strings.ToLower(r.CICode), needle) &&
			!strings.Contains(strings.ToLower(name.ZhCN), needle) &&
			!strings.Contains(strings.ToLower(name.EnUS), needle) &&
			!strings.Contains(strings.ToLower(r.ClassPath), needle) {
			continue
		}
		custom := make(map[string]any)
		_ = json.Unmarshal([]byte(r.CustomFieldsJSON), &custom)

		cls := classByID[r.ClassID]
		traits := cls.InheritedTraits
		if traits == nil {
			traits = []string{}
		}
		out = append(out, CIInstance{
			ID:              r.ID,
			TenantID:        r.TenantID,
			CICode:          r.CICode,
			ClassID:         r.ClassID,
			ClassKey:        cls.ClassKey,
			ClassPath:       r.ClassPath,
			Layer:           cls.Layer,
			IconKey:         cls.IconKey,
			Traits:          traits,
			Name:            name,
			LifecycleStatus: r.LifecycleStatus,
			EnvTier:         r.EnvTier,
			OwnerUserID:     r.OwnerUserID,
			OrgPath:         r.OrgPath,
			SupportGroupID:  r.SupportGroupID,
			SiteRegion:      r.SiteRegion,
			CustomFields:    custom,
			CreatedAtUTC:    r.CreatedAtUTC,
			UpdatedAtUTC:    r.UpdatedAtUTC,
		})
	}
	return out, nil
}

// CreateCIInput defines fields for creating a hybrid-storage CI instance.
type CreateCIInput struct {
	CICode          string
	ClassKey        string
	Name            metadata.I18nText
	LifecycleStatus string
	EnvTier         string
	OwnerUserID     int64
	OrgPath         string
	SupportGroupID  int64
	SiteRegion      string
	CustomFields    map[string]any
}

// CreateCI validates class concreteness and persists a hybrid-storage CI instance.
func (e *Engine) CreateCI(ctx context.Context, in CreateCIInput) (*CIInstance, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}

	classes, err := e.ListClasses(ctx)
	if err != nil {
		return nil, err
	}
	var targetClass *ClassMeta
	for i := range classes {
		if strings.EqualFold(classes[i].ClassKey, strings.TrimSpace(in.ClassKey)) {
			targetClass = &classes[i]
			break
		}
	}
	if targetClass == nil {
		return nil, fmt.Errorf("CMDB class %q not found", in.ClassKey)
	}
	if targetClass.IsAbstract {
		return nil, fmt.Errorf("%w: %s", ErrAbstractClassInstantiation, targetClass.ClassKey)
	}

	ciCode := strings.TrimSpace(in.CICode)
	if ciCode == "" {
		return nil, fmt.Errorf("ciCode is required")
	}

	var dup int
	qDup, argsDup, _ := e.db.Builder().
		Select("COUNT(1)").From("cmdb_ci_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID, "ci_code": ciCode}).ToSql()
	if err := e.db.GetTenant(ctx, &dup, qDup, argsDup...); err != nil {
		return nil, err
	}
	if dup > 0 {
		return nil, fmt.Errorf("CI code %q already exists in tenant", ciCode)
	}

	status := strings.TrimSpace(in.LifecycleStatus)
	if status == "" {
		status = "ACTIVE"
	}
	envTier := strings.TrimSpace(in.EnvTier)
	if envTier == "" {
		envTier = "PROD"
	}
	orgPath := strings.TrimSpace(in.OrgPath)
	if orgPath == "" {
		orgPath = fmt.Sprintf("/%d/", tc.TenantID)
	}
	region := strings.TrimSpace(in.SiteRegion)
	if region == "" {
		region = "CN-EAST"
	}
	custom := in.CustomFields
	if custom == nil {
		custom = map[string]any{}
	}

	nameJSON, _ := json.Marshal(in.Name)
	customJSON, _ := json.Marshal(custom)
	now := time.Now().UTC().Truncate(time.Second)
	id := e.db.NextID()

	q, args, err := e.db.Builder().
		Insert("cmdb_ci_instance").
		Columns("id", "tenant_id", "ci_code", "class_id", "class_path", "name_json", "lifecycle_status", "env_tier", "owner_user_id", "org_path", "support_group_id", "site_region", "custom_fields_json", "created_at_utc", "updated_at_utc").
		Values(id, tc.TenantID, ciCode, targetClass.ID, targetClass.ClassPath, string(nameJSON), status, envTier, in.OwnerUserID, orgPath, in.SupportGroupID, region, string(customJSON), now, now).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}

	return &CIInstance{
		ID:              id,
		TenantID:        tc.TenantID,
		CICode:          ciCode,
		ClassID:         targetClass.ID,
		ClassKey:        targetClass.ClassKey,
		ClassPath:       targetClass.ClassPath,
		Layer:           targetClass.Layer,
		IconKey:         targetClass.IconKey,
		Traits:          targetClass.InheritedTraits,
		Name:            in.Name,
		LifecycleStatus: status,
		EnvTier:         envTier,
		OwnerUserID:     in.OwnerUserID,
		OrgPath:         orgPath,
		SupportGroupID:  in.SupportGroupID,
		SiteRegion:      region,
		CustomFields:    custom,
		CreatedAtUTC:    now,
		UpdatedAtUTC:    now,
	}, nil
}

// CreateRelationInput specifies a directed relationship to create.
type CreateRelationInput struct {
	RelKey     string
	SourceCIID int64
	TargetCIID int64
	Attributes map[string]any
}

// CreateRelation enforces first-class relationship constraints (source/target class inheritance,
// cardinality 1:1/1:N/N:1/M:N, self-loop rejection, WITH RECURSIVE cycle detection) and
// refreshes the 5-hop bounded precomputed closure table.
func (e *Engine) CreateRelation(ctx context.Context, in CreateRelationInput) (*RelInstance, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}

	if in.SourceCIID <= 0 || in.TargetCIID <= 0 {
		return nil, fmt.Errorf("sourceCiId and targetCiId are required")
	}
	if in.SourceCIID == in.TargetCIID {
		return nil, ErrSelfLoopNotAllowed
	}

	relClasses, err := e.ListRelClasses(ctx)
	if err != nil {
		return nil, err
	}
	var rc *RelClassMeta
	for i := range relClasses {
		if strings.EqualFold(relClasses[i].RelKey, strings.TrimSpace(in.RelKey)) {
			rc = &relClasses[i]
			break
		}
	}
	if rc == nil {
		return nil, fmt.Errorf("%w: unknown relationship class %q", ErrRelationshipConstraint, in.RelKey)
	}

	// Load source & target CIs strictly inside current tenant
	cis, err := e.ListCIs(ctx, "", "")
	if err != nil {
		return nil, err
	}
	ciMap := make(map[int64]CIInstance, len(cis))
	for _, c := range cis {
		ciMap[c.ID] = c
	}
	srcCI, okSrc := ciMap[in.SourceCIID]
	dstCI, okDst := ciMap[in.TargetCIID]
	if !okSrc || !okDst {
		return nil, fmt.Errorf("source or target CI not found in current tenant")
	}

	// 1. Source & Target Class Path Inheritance Constraint Check
	if !strings.HasPrefix(srcCI.ClassPath, rc.SourceClassPath) {
		return nil, fmt.Errorf("%w: source CI %s (%s) does not inherit from %s required by %s",
			ErrRelationshipConstraint, srcCI.CICode, srcCI.ClassPath, rc.SourceClassPath, rc.RelKey)
	}
	if !strings.HasPrefix(dstCI.ClassPath, rc.TargetClassPath) {
		return nil, fmt.Errorf("%w: target CI %s (%s) does not inherit from %s required by %s",
			ErrRelationshipConstraint, dstCI.CICode, dstCI.ClassPath, rc.TargetClassPath, rc.RelKey)
	}

	// 2. Duplicate check
	var dup int
	qDup, argsDup, _ := e.db.Builder().
		Select("COUNT(1)").From("cmdb_rel_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID, "rel_key": rc.RelKey, "source_ci_id": in.SourceCIID, "target_ci_id": in.TargetCIID}).ToSql()
	if err := e.db.GetTenant(ctx, &dup, qDup, argsDup...); err != nil {
		return nil, err
	}
	if dup > 0 {
		return nil, ErrDuplicateRelation
	}

	// 3. Cardinality Constraint Check (1:1, 1:N, N:1)
	if rc.Cardinality == "1:1" || rc.Cardinality == "N:1" {
		var outCnt int
		qOut, argsOut, _ := e.db.Builder().
			Select("COUNT(1)").From("cmdb_rel_instance").
			Where(sq.Eq{"tenant_id": tc.TenantID, "rel_key": rc.RelKey, "source_ci_id": in.SourceCIID}).ToSql()
		if err := e.db.GetTenant(ctx, &outCnt, qOut, argsOut...); err != nil {
			return nil, err
		}
		if outCnt > 0 {
			return nil, fmt.Errorf("%w: %s cardinality %s allows at most 1 outgoing relation from %s",
				ErrRelationshipConstraint, rc.RelKey, rc.Cardinality, srcCI.CICode)
		}
	}
	if rc.Cardinality == "1:1" || rc.Cardinality == "1:N" {
		var inCnt int
		qIn, argsIn, _ := e.db.Builder().
			Select("COUNT(1)").From("cmdb_rel_instance").
			Where(sq.Eq{"tenant_id": tc.TenantID, "rel_key": rc.RelKey, "target_ci_id": in.TargetCIID}).ToSql()
		if err := e.db.GetTenant(ctx, &inCnt, qIn, argsIn...); err != nil {
			return nil, err
		}
		if inCnt > 0 {
			return nil, fmt.Errorf("%w: %s cardinality %s allows at most 1 incoming relation to %s",
				ErrRelationshipConstraint, rc.RelKey, rc.Cardinality, dstCI.CICode)
		}
	}

	// 4. Cycle Detection via Portable WITH RECURSIVE (checks if targetCIID already reaches sourceCIID)
	createsCycle, err := e.wouldCreateCycleRecursive(ctx, tc.TenantID, in.SourceCIID, in.TargetCIID)
	if err != nil {
		return nil, err
	}
	if createsCycle {
		return nil, fmt.Errorf("%w: adding %s -> %s would close a dependency cycle", ErrCycleDetected, srcCI.CICode, dstCI.CICode)
	}

	attrs := in.Attributes
	if attrs == nil {
		attrs = map[string]any{}
	}
	attrsJSON, _ := json.Marshal(attrs)
	now := time.Now().UTC().Truncate(time.Second)
	id := e.db.NextID()

	qIns, argsIns, err := e.db.Builder().
		Insert("cmdb_rel_instance").
		Columns("id", "tenant_id", "rel_class_id", "rel_key", "source_ci_id", "target_ci_id", "attributes_json", "created_at_utc").
		Values(id, tc.TenantID, rc.ID, rc.RelKey, in.SourceCIID, in.TargetCIID, string(attrsJSON), now).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, qIns, argsIns...); err != nil {
		return nil, err
	}

	// 5. Refresh 5-hop bounded closure table
	if err := e.RebuildClosure(ctx); err != nil {
		return nil, err
	}

	return &RelInstance{
		ID:           id,
		TenantID:     tc.TenantID,
		RelClassID:   rc.ID,
		RelKey:       rc.RelKey,
		SourceCIID:   in.SourceCIID,
		TargetCIID:   in.TargetCIID,
		Attributes:   attrs,
		CreatedAtUTC: now,
	}, nil
}

// wouldCreateCycleRecursive executes a cross-DB portable WITH RECURSIVE traversal with
// string-path cycle guards to check whether targetCIID can already reach sourceCIID.
func (e *Engine) wouldCreateCycleRecursive(ctx context.Context, tenantID, sourceCIID, targetCIID int64) (bool, error) {
	// Portable ANSI SQL WITH RECURSIVE using string-path containment to prevent A->B->A infinite loops.
	rawSQL := `
WITH RECURSIVE reach(node_id, depth, path_str) AS (
    SELECT r.target_ci_id, 1, ',' || CAST(r.source_ci_id AS VARCHAR(32)) || ',' || CAST(r.target_ci_id AS VARCHAR(32)) || ','
    FROM cmdb_rel_instance r
    WHERE r.tenant_id = ? AND r.source_ci_id = ?
    UNION ALL
    SELECT r.target_ci_id, reach.depth + 1, reach.path_str || CAST(r.target_ci_id AS VARCHAR(32)) || ','
    FROM cmdb_rel_instance r
    INNER JOIN reach ON r.source_ci_id = reach.node_id
    WHERE r.tenant_id = ?
      AND reach.depth < 10
      AND reach.path_str NOT LIKE '%,' || CAST(r.target_ci_id AS VARCHAR(32)) || ',%'
)
SELECT COUNT(1) FROM reach WHERE node_id = ?`

	query := rawSQL
	if e.db.Dialect().Name() == dialect.DialectMySQL {
		query = strings.ReplaceAll(query, "||", ",")
		query = `
WITH RECURSIVE reach(node_id, depth, path_str) AS (
    SELECT r.target_ci_id, 1, CONCAT(',', CAST(r.source_ci_id AS CHAR(32)), ',', CAST(r.target_ci_id AS CHAR(32)), ',')
    FROM cmdb_rel_instance r
    WHERE r.tenant_id = ? AND r.source_ci_id = ?
    UNION ALL
    SELECT r.target_ci_id, reach.depth + 1, CONCAT(reach.path_str, CAST(r.target_ci_id AS CHAR(32)), ',')
    FROM cmdb_rel_instance r
    INNER JOIN reach ON r.source_ci_id = reach.node_id
    WHERE r.tenant_id = ?
      AND reach.depth < 10
      AND LOCATE(CONCAT(',', CAST(r.target_ci_id AS CHAR(32)), ','), reach.path_str) = 0
)
SELECT COUNT(1) FROM reach WHERE node_id = ?`
	} else if e.db.Dialect().Name() == dialect.DialectPostgres {
		var err error
		query, err = sq.Dollar.ReplacePlaceholders(rawSQL)
		if err != nil {
			return false, err
		}
	}

	var count int
	if err := e.db.GetTenant(ctx, &count, query, tenantID, targetCIID, tenantID, sourceCIID); err != nil {
		return false, fmt.Errorf("recursive cycle check failed: %w", err)
	}
	return count > 0, nil
}

// RebuildClosure computes and persists the 5-hop bounded precomputed closure table
// cmdb_topology_closure for the current tenant with strict path-based anti-cycle protection.
func (e *Engine) RebuildClosure(ctx context.Context) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}

	relClasses, err := e.ListRelClasses(ctx)
	if err != nil {
		return err
	}
	weightByKey := make(map[string]float64, len(relClasses))
	propByKey := make(map[string]string, len(relClasses))
	for _, rc := range relClasses {
		weightByKey[rc.RelKey] = rc.ImpactWeight
		propByKey[rc.RelKey] = rc.FaultPropagation
	}

	qRel, argsRel, _ := e.db.Builder().
		Select("id", "tenant_id", "rel_class_id", "rel_key", "source_ci_id", "target_ci_id", "attributes_json", "created_at_utc").
		From("cmdb_rel_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("id ASC").
		ToSql()
	var edges []dbRelRow
	if err := e.db.SelectTenant(ctx, &edges, qRel, argsRel...); err != nil {
		return err
	}

	type adjEdge struct {
		target int64
		weight float64
	}
	adj := make(map[int64][]adjEdge)
	nodeSet := make(map[int64]struct{})
	for _, edge := range edges {
		prop := propByKey[edge.RelKey]
		if prop == "NONE" {
			continue
		}
		w := weightByKey[edge.RelKey]
		if w <= 0 {
			w = 0.8
		}
		adj[edge.SourceCIID] = append(adj[edge.SourceCIID], adjEdge{target: edge.TargetCIID, weight: w})
		nodeSet[edge.SourceCIID] = struct{}{}
		nodeSet[edge.TargetCIID] = struct{}{}
	}

	// Clear existing tenant closure rows
	qDel, argsDel, _ := e.db.Builder().
		Delete("cmdb_topology_closure").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		ToSql()
	if err := e.db.ExecTenant(ctx, qDel, argsDel...); err != nil {
		return err
	}

	type pairKey struct {
		ancestor   int64
		descendant int64
	}
	type bestPath struct {
		depth int
		path  string
		score float64
	}
	best := make(map[pairKey]bestPath)

	// Bounded 5-hop DFS with explicit cycle-guard visited set
	var dfs func(root, curr int64, depth int, score float64, pathIDs []int64, visited map[int64]bool)
	dfs = func(root, curr int64, depth int, score float64, pathIDs []int64, visited map[int64]bool) {
		if depth >= MaxClosureHops {
			return
		}
		for _, nxt := range adj[curr] {
			if visited[nxt.target] {
				continue // Cycle guard!
			}
			nextDepth := depth + 1
			nextScore := math.Round(score*nxt.weight*1000) / 1000
			nextPath := append(append([]int64{}, pathIDs...), nxt.target)

			pk := pairKey{ancestor: root, descendant: nxt.target}
			existing, exists := best[pk]
			if !exists || nextScore > existing.score || (nextScore == existing.score && nextDepth < existing.depth) {
				best[pk] = bestPath{
					depth: nextDepth,
					path:  formatIDPath(nextPath),
					score: nextScore,
				}
			}

			visited[nxt.target] = true
			dfs(root, nxt.target, nextDepth, nextScore, nextPath, visited)
			delete(visited, nxt.target)
		}
	}

	roots := make([]int64, 0, len(nodeSet))
	for id := range nodeSet {
		roots = append(roots, id)
	}
	sort.Slice(roots, func(i, j int) bool { return roots[i] < roots[j] })

	for _, root := range roots {
		visited := map[int64]bool{root: true}
		dfs(root, root, 0, 1.0, []int64{root}, visited)
	}

	now := time.Now().UTC().Truncate(time.Second)
	for pk, bp := range best {
		qIns, argsIns, err := e.db.Builder().
			Insert("cmdb_topology_closure").
			Columns("id", "tenant_id", "ancestor_ci_id", "descendant_ci_id", "depth", "path_str", "impact_score", "updated_at_utc").
			Values(e.db.NextID(), tc.TenantID, pk.ancestor, pk.descendant, bp.depth, bp.path, bp.score, now).
			ToSql()
		if err != nil {
			return err
		}
		if err := e.db.ExecTenant(ctx, qIns, argsIns...); err != nil {
			return err
		}
	}
	return nil
}

func formatIDPath(ids []int64) string {
	parts := make([]string, len(ids))
	for i, id := range ids {
		parts[i] = strconv.FormatInt(id, 10)
	}
	return "," + strings.Join(parts, ",") + ","
}

func parseIDPath(pathStr string) []int64 {
	var ids []int64
	for _, p := range strings.Split(strings.Trim(pathStr, ","), ",") {
		if v, err := strconv.ParseInt(strings.TrimSpace(p), 10, 64); err == nil && v > 0 {
			ids = append(ids, v)
		}
	}
	return ids
}

// QueryTopologyGraph loads the tenant's full dynamic service topology graph for AntV G6 v5.
func (e *Engine) QueryTopologyGraph(ctx context.Context) (*TopologyGraph, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}

	cis, err := e.ListCIs(ctx, "", "")
	if err != nil {
		return nil, err
	}
	relClasses, err := e.ListRelClasses(ctx)
	if err != nil {
		return nil, err
	}
	rcByKey := make(map[string]RelClassMeta, len(relClasses))
	for _, rc := range relClasses {
		rcByKey[rc.RelKey] = rc
	}

	qRel, argsRel, _ := e.db.Builder().
		Select("id", "tenant_id", "rel_class_id", "rel_key", "source_ci_id", "target_ci_id", "attributes_json", "created_at_utc").
		From("cmdb_rel_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("id ASC").
		ToSql()
	var relRows []dbRelRow
	if err := e.db.SelectTenant(ctx, &relRows, qRel, argsRel...); err != nil {
		return nil, err
	}

	var closureCnt int
	qCnt, argsCnt, _ := e.db.Builder().
		Select("COUNT(1)").From("cmdb_topology_closure").
		Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
	_ = e.db.GetTenant(ctx, &closureCnt, qCnt, argsCnt...)

	nodes := make([]TopologyNode, 0, len(cis))
	for _, ci := range cis {
		nodes = append(nodes, TopologyNode{
			ID:              ci.ID,
			CICode:          ci.CICode,
			Name:            ci.Name,
			ClassKey:        ci.ClassKey,
			ClassPath:       ci.ClassPath,
			Layer:           ci.Layer,
			IconKey:         ci.IconKey,
			LifecycleStatus: ci.LifecycleStatus,
			EnvTier:         ci.EnvTier,
			SiteRegion:      ci.SiteRegion,
			Traits:          ci.Traits,
			CustomFields:    ci.CustomFields,
		})
	}

	edges := make([]TopologyEdge, 0, len(relRows))
	for _, r := range relRows {
		rc := rcByKey[r.RelKey]
		edges = append(edges, TopologyEdge{
			ID:               r.ID,
			RelKey:           r.RelKey,
			SourceCIID:       r.SourceCIID,
			TargetCIID:       r.TargetCIID,
			ForwardLabel:     rc.ForwardLabel,
			ReverseLabel:     rc.ReverseLabel,
			FaultPropagation: rc.FaultPropagation,
			ImpactWeight:     rc.ImpactWeight,
		})
	}

	return &TopologyGraph{
		TenantID:     tc.TenantID,
		Nodes:        nodes,
		Edges:        edges,
		ClosureCount: closureCnt,
		MaxHops:      MaxClosureHops,
	}, nil
}

// AnalyzeImpact calculates the upstream blast radius of a target CI using the 5-hop
// precomputed closure table AND cross-verifies via portable WITH RECURSIVE SQL.
func (e *Engine) AnalyzeImpact(ctx context.Context, targetCIID int64, maxHops int) (*ImpactAnalysisResult, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if maxHops <= 0 || maxHops > MaxClosureHops {
		maxHops = MaxClosureHops
	}

	cis, err := e.ListCIs(ctx, "", "")
	if err != nil {
		return nil, err
	}
	ciByID := make(map[int64]CIInstance, len(cis))
	for _, c := range cis {
		ciByID[c.ID] = c
	}
	targetCI, ok := ciByID[targetCIID]
	if !ok {
		return nil, fmt.Errorf("target CI %d not found in tenant", targetCIID)
	}

	// 1. Millisecond lookup on 5-hop precomputed closure table
	started := time.Now()
	qClosure, argsClosure, err := e.db.Builder().
		Select("ancestor_ci_id", "descendant_ci_id", "depth", "path_str", "impact_score").
		From("cmdb_topology_closure").
		Where(sq.Eq{"tenant_id": tc.TenantID, "descendant_ci_id": targetCIID}).
		Where(sq.LtOrEq{"depth": maxHops}).
		OrderBy("depth ASC, impact_score DESC, ancestor_ci_id ASC").
		ToSql()
	if err != nil {
		return nil, err
	}
	var closureRows []dbClosureRow
	if err := e.db.SelectTenant(ctx, &closureRows, qClosure, argsClosure...); err != nil {
		return nil, err
	}
	latencyMS := math.Round((float64(time.Since(started).Microseconds())/1000.0)*100) / 100

	qRel, argsRel, _ := e.db.Builder().
		Select("id", "tenant_id", "rel_class_id", "rel_key", "source_ci_id", "target_ci_id", "attributes_json", "created_at_utc").
		From("cmdb_rel_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		ToSql()
	var allRels []dbRelRow
	_ = e.db.SelectTenant(ctx, &allRels, qRel, argsRel...)

	relClasses, _ := e.ListRelClasses(ctx)
	rcByKey := make(map[string]RelClassMeta, len(relClasses))
	for _, rc := range relClasses {
		rcByKey[rc.RelKey] = rc
	}
	relByPair := make(map[[2]int64]dbRelRow, len(allRels))
	for _, r := range allRels {
		relByPair[[2]int64{r.SourceCIID, r.TargetCIID}] = r
	}

	// 2. Collect impacted node list with relationship strength chain and impacted edge IDs
	impactedNodes := make([]ImpactedNode, 0, len(closureRows))
	impactedPairSet := make(map[[2]int64]struct{})
	for _, cr := range closureRows {
		anc, exists := ciByID[cr.AncestorCIID]
		if !exists {
			continue
		}
		pathIDs := parseIDPath(cr.PathStr)
		chain := make([]ImpactChainStep, 0, len(pathIDs))
		for i := 0; i+1 < len(pathIDs); i++ {
			pair := [2]int64{pathIDs[i], pathIDs[i+1]}
			impactedPairSet[pair] = struct{}{}
			if rel, ok := relByPair[pair]; ok {
				rc := rcByKey[rel.RelKey]
				w := rc.ImpactWeight
				if w <= 0 {
					w = 0.8
				}
				strength := "WEAK"
				if w >= 0.85 {
					strength = "STRONG"
				} else if w >= 0.55 {
					strength = "MEDIUM"
				}
				chain = append(chain, ImpactChainStep{
					SourceCIID:    pair[0],
					SourceCICode:  ciByID[pair[0]].CICode,
					TargetCIID:    pair[1],
					TargetCICode:  ciByID[pair[1]].CICode,
					RelKey:        rel.RelKey,
					RelLabel:      rc.ForwardLabel,
					ImpactWeight:  w,
					StrengthLevel: strength,
				})
			}
		}
		level := "LOW"
		if cr.ImpactScore >= 0.80 {
			level = "CRITICAL"
		} else if cr.ImpactScore >= 0.55 {
			level = "HIGH"
		} else if cr.ImpactScore >= 0.30 {
			level = "MEDIUM"
		}
		impactedNodes = append(impactedNodes, ImpactedNode{
			CIID:          anc.ID,
			CICode:        anc.CICode,
			Name:          anc.Name,
			ClassPath:     anc.ClassPath,
			Layer:         anc.Layer,
			Depth:         cr.Depth,
			ImpactScore:   cr.ImpactScore,
			ImpactPercent: int(math.Round(cr.ImpactScore * 100)),
			ImpactLevel:   level,
			PathCIIDs:     pathIDs,
			RelationChain: chain,
		})
	}

	impactedEdgeIDs := make([]int64, 0)
	for _, r := range allRels {
		if _, ok := impactedPairSet[[2]int64{r.SourceCIID, r.TargetCIID}]; ok {
			impactedEdgeIDs = append(impactedEdgeIDs, r.ID)
		}
	}

	// 3. Cross-verify upstream count with portable WITH RECURSIVE query (cycle-safe)
	recCount, err := e.countUpstreamRecursive(ctx, tc.TenantID, targetCIID, maxHops)
	if err != nil {
		return nil, err
	}

	return &ImpactAnalysisResult{
		TargetCI:               targetCI,
		MaxHops:                maxHops,
		ImpactedNodes:          impactedNodes,
		ImpactedEdgeIDs:        impactedEdgeIDs,
		ClosureQueryLatencyMS:  latencyMS,
		RecursiveVerifiedCount: recCount,
	}, nil
}

func (e *Engine) countUpstreamRecursive(ctx context.Context, tenantID, targetCIID int64, maxHops int) (int, error) {
	rawSQL := `
WITH RECURSIVE upstream(ci_id, depth, path_str) AS (
    SELECT r.source_ci_id, 1, ',' || CAST(r.target_ci_id AS VARCHAR(32)) || ',' || CAST(r.source_ci_id AS VARCHAR(32)) || ','
    FROM cmdb_rel_instance r
    WHERE r.tenant_id = ? AND r.target_ci_id = ?
    UNION ALL
    SELECT r.source_ci_id, upstream.depth + 1, upstream.path_str || CAST(r.source_ci_id AS VARCHAR(32)) || ','
    FROM cmdb_rel_instance r
    INNER JOIN upstream ON r.target_ci_id = upstream.ci_id
    WHERE r.tenant_id = ?
      AND upstream.depth < ?
      AND upstream.path_str NOT LIKE '%,' || CAST(r.source_ci_id AS VARCHAR(32)) || ',%'
)
SELECT COUNT(DISTINCT ci_id) FROM upstream`

	query := rawSQL
	if e.db.Dialect().Name() == dialect.DialectMySQL {
		query = `
WITH RECURSIVE upstream(ci_id, depth, path_str) AS (
    SELECT r.source_ci_id, 1, CONCAT(',', CAST(r.target_ci_id AS CHAR(32)), ',', CAST(r.source_ci_id AS CHAR(32)), ',')
    FROM cmdb_rel_instance r
    WHERE r.tenant_id = ? AND r.target_ci_id = ?
    UNION ALL
    SELECT r.source_ci_id, upstream.depth + 1, CONCAT(upstream.path_str, CAST(r.source_ci_id AS CHAR(32)), ',')
    FROM cmdb_rel_instance r
    INNER JOIN upstream ON r.target_ci_id = upstream.ci_id
    WHERE r.tenant_id = ?
      AND upstream.depth < ?
      AND LOCATE(CONCAT(',', CAST(r.source_ci_id AS CHAR(32)), ','), upstream.path_str) = 0
)
SELECT COUNT(DISTINCT ci_id) FROM upstream`
	} else if e.db.Dialect().Name() == dialect.DialectPostgres {
		var err error
		query, err = sq.Dollar.ReplacePlaceholders(rawSQL)
		if err != nil {
			return 0, err
		}
	}

	var count int
	if err := e.db.GetTenant(ctx, &count, query, tenantID, targetCIID, tenantID, maxHops); err != nil {
		return 0, fmt.Errorf("countUpstreamRecursive failed: %w", err)
	}
	return count, nil
}
