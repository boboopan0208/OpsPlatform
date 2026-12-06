package cmdb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

// CIRelatedAssetDTO describes a related CI linked via cmdb_rel_instance.
type CIRelatedAssetDTO struct {
	RelationID   int64             `json:"relationId"`
	RelKey       string            `json:"relKey"`
	Direction    string            `json:"direction"` // PARENT (incoming) | CHILD (outgoing)
	Label        metadata.I18nText `json:"label"`
	OtherCIID    int64             `json:"otherCiId"`
	OtherCICode  string            `json:"otherCiCode"`
	OtherCIName  metadata.I18nText `json:"otherCiName"`
	OtherClass   string            `json:"otherClassKey"`
	OtherLayer   string            `json:"otherLayer"`
	OtherIconKey string            `json:"otherIconKey"`
	OtherStatus  string            `json:"otherStatus"`
	OtherEnvTier string            `json:"otherEnvTier"`
}

// CIRecordLinkDTO describes a cross-module record linked to a CI (Incident / Change / Service Request).
type CIRecordLinkDTO struct {
	ID           string `json:"id"`
	TargetType   string `json:"targetType"` // INCIDENT | CHANGE | SERVICE_REQUEST
	TargetID     string `json:"targetId"`
	TargetNo     string `json:"targetNo"`
	TargetTitle  string `json:"targetTitle"`
	TargetState  string `json:"targetState"`
	RelationType string `json:"relationType"`
	AutoLinked   bool   `json:"autoLinked"`
	CreatedBy    string `json:"createdBy"`
	CreatedAtUTC string `json:"createdAtUtc"`
}

// CIPersonLinkDTO describes a related person or support group for a CI.
type CIPersonLinkDTO struct {
	ID           string `json:"id"`
	PersonType   string `json:"personType"` // USER | SUPPORT_GROUP
	TargetID     int64  `json:"targetId"`
	TargetName   string `json:"targetName"`
	RoleLabel    string `json:"roleLabel"`
	CreatedAtUTC string `json:"createdAtUtc"`
}

// CIActivityDTO represents an activity / work note / relation log entry on a CI.
type CIActivityDTO struct {
	ID           string `json:"id"`
	CIID         int64  `json:"ciId"`
	ActivityType string `json:"activityType"` // NOTE | SYSTEM | RELATION | UPDATE
	Content      string `json:"content"`
	AuthorUserID int64  `json:"authorUserId"`
	AuthorName   string `json:"authorName"`
	CreatedAtUTC string `json:"createdAtUtc"`
}

// CIProfileDTO enriches CIInstance with BMC-style asset/CMDB detail fields.
type CIProfileDTO struct {
	CIInstance
	CompanyName     string `json:"companyName"`
	SiteName        string `json:"siteName"`
	Description     string `json:"description"`
	Impact          string `json:"impact"`
	Urgency         string `json:"urgency"`
	ProductCategory string `json:"productCategory"`
	TagNumber       string `json:"tagNumber"`
	SerialNumber    string `json:"serialNumber"`
	Manufacturer    string `json:"manufacturer"`
}

// CIDetailDTO bundles a CI's full BMC 65/35 detail view.
type CIDetailDTO struct {
	CI            CIProfileDTO        `json:"ci"`
	RelatedAssets []CIRelatedAssetDTO `json:"relatedAssets"`
	RelatedItems  []CIRecordLinkDTO   `json:"relatedItems"`
	People        []CIPersonLinkDTO   `json:"people"`
	Activities    []CIActivityDTO     `json:"activities"`
}

// UpdateCIInput supports inline editing of CI metadata & custom fields.
type UpdateCIInput struct {
	Name            *metadata.I18nText `json:"name,omitempty"`
	LifecycleStatus *string            `json:"lifecycleStatus,omitempty"`
	EnvTier         *string            `json:"envTier,omitempty"`
	SiteRegion      *string            `json:"siteRegion,omitempty"`
	CompanyName     *string            `json:"companyName,omitempty"`
	SiteName        *string            `json:"siteName,omitempty"`
	Description     *string            `json:"description,omitempty"`
	Impact          *string            `json:"impact,omitempty"`
	Urgency         *string            `json:"urgency,omitempty"`
	ProductCategory *string            `json:"productCategory,omitempty"`
	TagNumber       *string            `json:"tagNumber,omitempty"`
	SerialNumber    *string            `json:"serialNumber,omitempty"`
	Manufacturer    *string            `json:"manufacturer,omitempty"`
	CustomFields    map[string]any     `json:"customFields,omitempty"`
}

// CenteredSubgraphResult returns the ±N-hop (default ±3-hop) topology centered on a specific CI.
type CenteredSubgraphResult struct {
	CenterCIID     int64           `json:"centerCiId"`
	MaxHops        int             `json:"maxHops"`
	Nodes          []TopologyNode  `json:"nodes"`
	Edges          []TopologyEdge  `json:"edges"`
	NodeDepths     map[int64]int   `json:"nodeDepths"`
	NeighborCounts map[int64]int   `json:"neighborCounts"`
}

type dbCIProfileExtra struct {
	CompanyName     string `db:"company_name"`
	SiteName        string `db:"site_name"`
	Description     string `db:"description"`
	Impact          string `db:"impact"`
	Urgency         string `db:"urgency"`
	ProductCategory string `db:"product_category"`
	TagNumber       string `db:"tag_number"`
	SerialNumber    string `db:"serial_number"`
	Manufacturer    string `db:"manufacturer"`
}

type dbCIActivityRow struct {
	ID           int64     `db:"id"`
	CIID         int64     `db:"ci_id"`
	ActivityType string    `db:"activity_type"`
	Content      string    `db:"content"`
	AuthorUserID int64     `db:"author_user_id"`
	AuthorName   string    `db:"author_name"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

type dbCIRecordLinkRow struct {
	ID           int64     `db:"id"`
	TargetType   string    `db:"target_type"`
	TargetID     string    `db:"target_id"`
	TargetNo     string    `db:"target_no"`
	TargetTitle  string    `db:"target_title"`
	RelationType string    `db:"relation_type"`
	CreatedBy    string    `db:"created_by"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

type dbCIPersonLinkRow struct {
	ID           int64     `db:"id"`
	PersonType   string    `db:"person_type"`
	TargetID     int64     `db:"target_id"`
	TargetName   string    `db:"target_name"`
	RoleLabel    string    `db:"role_label"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

// GetCIDetail loads full CI metadata, related CIs, auto+manual cross-module links, people, and activity timeline.
func (e *Engine) GetCIDetail(ctx context.Context, ciID int64) (*CIDetailDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	cis, err := e.ListCIs(ctx, "", "")
	if err != nil {
		return nil, err
	}
	byID := make(map[int64]CIInstance, len(cis))
	for _, c := range cis {
		byID[c.ID] = c
	}
	target, ok := byID[ciID]
	if !ok {
		return nil, errors.New("CI not found")
	}

	// Hydrate extended BMC fields
	var ext dbCIProfileExtra
	qExt, aExt, _ := e.db.Builder().
		Select("company_name", "site_name", "description", "impact", "urgency", "product_category", "tag_number", "serial_number", "manufacturer").
		From("cmdb_ci_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": ciID}).
		Limit(1).
		ToSql()
	_ = e.db.GetTenant(ctx, &ext, qExt, aExt...)
	if strings.TrimSpace(ext.CompanyName) == "" {
		ext.CompanyName = "Apex Global HQ"
	}
	if strings.TrimSpace(ext.ProductCategory) == "" {
		ext.ProductCategory = strings.Trim(target.ClassPath, "/")
	}

	profile := CIProfileDTO{
		CIInstance:      target,
		CompanyName:     ext.CompanyName,
		SiteName:        ext.SiteName,
		Description:     ext.Description,
		Impact:          ext.Impact,
		Urgency:         ext.Urgency,
		ProductCategory: ext.ProductCategory,
		TagNumber:       ext.TagNumber,
		SerialNumber:    ext.SerialNumber,
		Manufacturer:    ext.Manufacturer,
	}

	// Related CIs (Assets)
	relClasses, _ := e.ListRelClasses(ctx)
	relMetaByKey := make(map[string]RelClassMeta, len(relClasses))
	for _, rc := range relClasses {
		relMetaByKey[rc.RelKey] = rc
	}
	graph, _ := e.QueryTopologyGraph(ctx)
	relatedAssets := make([]CIRelatedAssetDTO, 0)
	if graph != nil {
		for _, ed := range graph.Edges {
			if ed.SourceCIID == ciID {
				if other, ok := byID[ed.TargetCIID]; ok {
					lbl := ed.ForwardLabel
					if rc, ok := relMetaByKey[ed.RelKey]; ok {
						lbl = rc.ForwardLabel
					}
					relatedAssets = append(relatedAssets, CIRelatedAssetDTO{
						RelationID: ed.ID, RelKey: ed.RelKey, Direction: "CHILD", Label: lbl,
						OtherCIID: other.ID, OtherCICode: other.CICode, OtherCIName: other.Name,
						OtherClass: other.ClassKey, OtherLayer: other.Layer, OtherIconKey: other.IconKey,
						OtherStatus: other.LifecycleStatus, OtherEnvTier: other.EnvTier,
					})
				}
			} else if ed.TargetCIID == ciID {
				if other, ok := byID[ed.SourceCIID]; ok {
					lbl := ed.ReverseLabel
					if rc, ok := relMetaByKey[ed.RelKey]; ok {
						lbl = rc.ReverseLabel
					}
					relatedAssets = append(relatedAssets, CIRelatedAssetDTO{
						RelationID: ed.ID, RelKey: ed.RelKey, Direction: "PARENT", Label: lbl,
						OtherCIID: other.ID, OtherCICode: other.CICode, OtherCIName: other.Name,
						OtherClass: other.ClassKey, OtherLayer: other.Layer, OtherIconKey: other.IconKey,
						OtherStatus: other.LifecycleStatus, OtherEnvTier: other.EnvTier,
					})
				}
			}
		}
	}

	// Related Cross-Module Items (auto-discovered from Incidents / Changes / Service Requests + manual links)
	relatedItems := make([]CIRecordLinkDTO, 0)
	seenKey := make(map[string]bool)

	type incRow struct {
		ID           int64     `db:"id"`
		TicketNo     string    `db:"ticket_no"`
		Title        string    `db:"title"`
		State        string    `db:"state"`
		CreatedAtUTC time.Time `db:"created_at_utc"`
	}
	var incRows []incRow
	qInc, aInc, _ := e.db.Builder().
		Select("id", "ticket_no", "title", "state", "created_at_utc").
		From("itsm_incident").
		Where(sq.Eq{"tenant_id": tc.TenantID, "primary_ci_id": ciID}).
		OrderBy("created_at_utc DESC").
		ToSql()
	if err := e.db.SelectTenant(ctx, &incRows, qInc, aInc...); err == nil {
		for _, r := range incRows {
			k := fmt.Sprintf("INCIDENT:%d", r.ID)
			seenKey[k] = true
			relatedItems = append(relatedItems, CIRecordLinkDTO{
				ID:           fmt.Sprintf("auto-inc-%d", r.ID),
				TargetType:   "INCIDENT",
				TargetID:     fmt.Sprintf("%d", r.ID),
				TargetNo:     r.TicketNo,
				TargetTitle:  r.Title,
				TargetState:  r.State,
				RelationType: "IMPACTED_BY",
				AutoLinked:   true,
				CreatedBy:    "system",
				CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
			})
		}
	}

	type chgRow struct {
		ID           int64     `db:"id"`
		ChangeNo     string    `db:"change_no"`
		Title        string    `db:"title"`
		State        string    `db:"state"`
		CreatedAtUTC time.Time `db:"created_at_utc"`
	}
	var chgRows []chgRow
	qChg, aChg, _ := e.db.Builder().
		Select("c.id", "c.change_no", "c.title", "c.state", "c.created_at_utc").
		From("chg_request c").
		Join("chg_ci_attr_staging s ON s.change_id = c.id AND s.tenant_id = c.tenant_id").
		Where(sq.Eq{"c.tenant_id": tc.TenantID, "s.ci_id": ciID}).
		OrderBy("c.created_at_utc DESC").
		ToSql()
	if err := e.db.SelectTenant(ctx, &chgRows, qChg, aChg...); err == nil {
		for _, r := range chgRows {
			k := fmt.Sprintf("CHANGE:%d", r.ID)
			if seenKey[k] {
				continue
			}
			seenKey[k] = true
			relatedItems = append(relatedItems, CIRecordLinkDTO{
				ID:           fmt.Sprintf("auto-chg-%d", r.ID),
				TargetType:   "CHANGE",
				TargetID:     fmt.Sprintf("%d", r.ID),
				TargetNo:     r.ChangeNo,
				TargetTitle:  r.Title,
				TargetState:  r.State,
				RelationType: "CHANGED_BY",
				AutoLinked:   true,
				CreatedBy:    "system",
				CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
			})
		}
	}

	var manualLinks []dbCIRecordLinkRow
	qML, aML, _ := e.db.Builder().
		Select("id", "target_type", "target_id", "target_no", "target_title", "relation_type", "created_by", "created_at_utc").
		From("cmdb_ci_record_link").
		Where(sq.Eq{"tenant_id": tc.TenantID, "ci_id": ciID}).
		OrderBy("created_at_utc DESC").
		ToSql()
	if err := e.db.SelectTenant(ctx, &manualLinks, qML, aML...); err == nil {
		for _, r := range manualLinks {
			k := fmt.Sprintf("%s:%s", r.TargetType, r.TargetID)
			if seenKey[k] {
				continue
			}
			seenKey[k] = true
			relatedItems = append(relatedItems, CIRecordLinkDTO{
				ID:           fmt.Sprintf("%d", r.ID),
				TargetType:   r.TargetType,
				TargetID:     r.TargetID,
				TargetNo:     r.TargetNo,
				TargetTitle:  r.TargetTitle,
				TargetState:  "LINKED",
				RelationType: r.RelationType,
				AutoLinked:   false,
				CreatedBy:    r.CreatedBy,
				CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
			})
		}
	}

	// People Links
	var pRows []dbCIPersonLinkRow
	qP, aP, _ := e.db.Builder().
		Select("id", "person_type", "target_id", "target_name", "role_label", "created_at_utc").
		From("cmdb_ci_person_link").
		Where(sq.Eq{"tenant_id": tc.TenantID, "ci_id": ciID}).
		OrderBy("created_at_utc DESC").
		ToSql()
	_ = e.db.SelectTenant(ctx, &pRows, qP, aP...)
	people := make([]CIPersonLinkDTO, 0, len(pRows))
	for _, r := range pRows {
		people = append(people, CIPersonLinkDTO{
			ID:           fmt.Sprintf("%d", r.ID),
			PersonType:   r.PersonType,
			TargetID:     r.TargetID,
			TargetName:   r.TargetName,
			RoleLabel:    r.RoleLabel,
			CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
		})
	}

	// Activities
	var actRows []dbCIActivityRow
	qAct, aAct, _ := e.db.Builder().
		Select("id", "ci_id", "activity_type", "content", "author_user_id", "author_name", "created_at_utc").
		From("cmdb_ci_activity").
		Where(sq.Eq{"tenant_id": tc.TenantID, "ci_id": ciID}).
		OrderBy("created_at_utc DESC").
		ToSql()
	_ = e.db.SelectTenant(ctx, &actRows, qAct, aAct...)
	activities := make([]CIActivityDTO, 0, len(actRows))
	for _, r := range actRows {
		activities = append(activities, CIActivityDTO{
			ID:           fmt.Sprintf("%d", r.ID),
			CIID:         r.CIID,
			ActivityType: r.ActivityType,
			Content:      r.Content,
			AuthorUserID: r.AuthorUserID,
			AuthorName:   r.AuthorName,
			CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
		})
	}

	return &CIDetailDTO{
		CI:            profile,
		RelatedAssets: relatedAssets,
		RelatedItems:  relatedItems,
		People:        people,
		Activities:    activities,
	}, nil
}

// UpdateCI inline-updates CI profile metadata and custom fields, recording an activity entry.
func (e *Engine) UpdateCI(ctx context.Context, ciID int64, in UpdateCIInput, actorUserID int64, actorName string) (*CIDetailDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC().Truncate(time.Second)
	upd := e.db.Builder().Update("cmdb_ci_instance").Set("updated_at_utc", now)
	changed := make([]string, 0)
	if in.Name != nil && strings.TrimSpace(in.Name.ZhCN) != "" {
		b, _ := json.Marshal(in.Name)
		upd = upd.Set("name_json", string(b))
		changed = append(changed, "name")
	}
	if in.LifecycleStatus != nil && strings.TrimSpace(*in.LifecycleStatus) != "" {
		upd = upd.Set("lifecycle_status", strings.ToUpper(strings.TrimSpace(*in.LifecycleStatus)))
		changed = append(changed, "status")
	}
	if in.EnvTier != nil && strings.TrimSpace(*in.EnvTier) != "" {
		upd = upd.Set("env_tier", strings.ToUpper(strings.TrimSpace(*in.EnvTier)))
		changed = append(changed, "envTier")
	}
	if in.SiteRegion != nil {
		upd = upd.Set("site_region", strings.TrimSpace(*in.SiteRegion))
		changed = append(changed, "siteRegion")
	}
	if in.CompanyName != nil {
		upd = upd.Set("company_name", strings.TrimSpace(*in.CompanyName))
		changed = append(changed, "company")
	}
	if in.SiteName != nil {
		upd = upd.Set("site_name", strings.TrimSpace(*in.SiteName))
		changed = append(changed, "site")
	}
	if in.Description != nil {
		upd = upd.Set("description", strings.TrimSpace(*in.Description))
		changed = append(changed, "description")
	}
	if in.Impact != nil {
		upd = upd.Set("impact", strings.TrimSpace(*in.Impact))
		changed = append(changed, "impact")
	}
	if in.Urgency != nil {
		upd = upd.Set("urgency", strings.TrimSpace(*in.Urgency))
		changed = append(changed, "urgency")
	}
	if in.ProductCategory != nil {
		upd = upd.Set("product_category", strings.TrimSpace(*in.ProductCategory))
		changed = append(changed, "productCategory")
	}
	if in.TagNumber != nil {
		upd = upd.Set("tag_number", strings.TrimSpace(*in.TagNumber))
		changed = append(changed, "tagNumber")
	}
	if in.SerialNumber != nil {
		upd = upd.Set("serial_number", strings.TrimSpace(*in.SerialNumber))
		changed = append(changed, "serialNumber")
	}
	if in.Manufacturer != nil {
		upd = upd.Set("manufacturer", strings.TrimSpace(*in.Manufacturer))
		changed = append(changed, "manufacturer")
	}
	if in.CustomFields != nil {
		b, _ := json.Marshal(in.CustomFields)
		upd = upd.Set("custom_fields_json", string(b))
		changed = append(changed, "customFields")
	}
	q, args, _ := upd.Where(sq.Eq{"tenant_id": tc.TenantID, "id": ciID}).ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	if len(changed) > 0 {
		_, _ = e.AddCIActivity(ctx, ciID, "UPDATE", fmt.Sprintf("Updated fields: %s", strings.Join(changed, ", ")), actorUserID, actorName)
	}
	return e.GetCIDetail(ctx, ciID)
}

// AddCIActivity appends a note or system activity entry to a CI's Activity stream.
func (e *Engine) AddCIActivity(ctx context.Context, ciID int64, actType, content string, actorUserID int64, actorName string) (*CIActivityDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	txt := strings.TrimSpace(content)
	if txt == "" {
		return nil, errors.New("activity content is required")
	}
	at := strings.ToUpper(strings.TrimSpace(actType))
	if at == "" {
		at = "NOTE"
	}
	if strings.TrimSpace(actorName) == "" {
		actorName = "admin"
	}
	id := e.db.NextID()
	now := time.Now().UTC().Truncate(time.Second)
	q, args, _ := e.db.Builder().
		Insert("cmdb_ci_activity").
		Columns("id", "tenant_id", "ci_id", "activity_type", "content", "author_user_id", "author_name", "created_at_utc").
		Values(id, tc.TenantID, ciID, at, txt, actorUserID, actorName, now).
		ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	return &CIActivityDTO{
		ID: fmt.Sprintf("%d", id), CIID: ciID, ActivityType: at, Content: txt,
		AuthorUserID: actorUserID, AuthorName: actorName, CreatedAtUTC: now.Format(time.RFC3339),
	}, nil
}

// LinkCIRecord associates an Incident, Change, or Service Request with a CI.
func (e *Engine) LinkCIRecord(ctx context.Context, ciID int64, targetType, targetID, targetNo, targetTitle, relType, actor string) (*CIRecordLinkDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	tt := strings.ToUpper(strings.TrimSpace(targetType))
	switch tt {
	case "INCIDENT", "CHANGE", "SERVICE_REQUEST":
	default:
		return nil, fmt.Errorf("invalid targetType %q", targetType)
	}
	if strings.TrimSpace(relType) == "" {
		relType = "RELATED_TO"
	}
	if strings.TrimSpace(actor) == "" {
		actor = "admin"
	}
	id := e.db.NextID()
	now := time.Now().UTC().Truncate(time.Second)
	q, args, _ := e.db.Builder().
		Insert("cmdb_ci_record_link").
		Columns("id", "tenant_id", "ci_id", "target_type", "target_id", "target_no", "target_title", "relation_type", "created_by", "created_at_utc").
		Values(id, tc.TenantID, ciID, tt, strings.TrimSpace(targetID), strings.TrimSpace(targetNo), strings.TrimSpace(targetTitle), relType, actor, now).
		ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	_, _ = e.AddCIActivity(ctx, ciID, "RELATION", fmt.Sprintf("Related to %s (%s) by %s", targetNo, tt, actor), 0, actor)
	return &CIRecordLinkDTO{
		ID: fmt.Sprintf("%d", id), TargetType: tt, TargetID: targetID, TargetNo: targetNo,
		TargetTitle: targetTitle, TargetState: "LINKED", RelationType: relType,
		AutoLinked: false, CreatedBy: actor, CreatedAtUTC: now.Format(time.RFC3339),
	}, nil
}

// UnlinkCIRecord removes a manual cross-module record link.
func (e *Engine) UnlinkCIRecord(ctx context.Context, ciID, linkID int64, actor string) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	q, args, _ := e.db.Builder().
		Delete("cmdb_ci_record_link").
		Where(sq.Eq{"tenant_id": tc.TenantID, "ci_id": ciID, "id": linkID}).
		ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return err
	}
	_, _ = e.AddCIActivity(ctx, ciID, "RELATION", fmt.Sprintf("Unrelated record link #%d by %s", linkID, actor), 0, actor)
	return nil
}

// LinkCIPerson associates a user or support group with a CI (e.g., Owned by, Managed by, Supported by).
func (e *Engine) LinkCIPerson(ctx context.Context, ciID int64, personType string, targetID int64, targetName, roleLabel, actor string) (*CIPersonLinkDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	pt := strings.ToUpper(strings.TrimSpace(personType))
	if pt != "USER" && pt != "SUPPORT_GROUP" {
		pt = "USER"
	}
	if strings.TrimSpace(roleLabel) == "" {
		roleLabel = "Supported by"
	}
	id := e.db.NextID()
	now := time.Now().UTC().Truncate(time.Second)
	q, args, _ := e.db.Builder().
		Insert("cmdb_ci_person_link").
		Columns("id", "tenant_id", "ci_id", "person_type", "target_id", "target_name", "role_label", "created_at_utc").
		Values(id, tc.TenantID, ciID, pt, targetID, strings.TrimSpace(targetName), roleLabel, now).
		ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	_, _ = e.AddCIActivity(ctx, ciID, "RELATION", fmt.Sprintf("Associated %s %s (%s)", pt, targetName, roleLabel), 0, actor)
	return &CIPersonLinkDTO{
		ID: fmt.Sprintf("%d", id), PersonType: pt, TargetID: targetID,
		TargetName: targetName, RoleLabel: roleLabel, CreatedAtUTC: now.Format(time.RFC3339),
	}, nil
}

// UnlinkCIPerson removes a CI person/group association.
func (e *Engine) UnlinkCIPerson(ctx context.Context, ciID, linkID int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	q, args, _ := e.db.Builder().
		Delete("cmdb_ci_person_link").
		Where(sq.Eq{"tenant_id": tc.TenantID, "ci_id": ciID, "id": linkID}).
		ToSql()
	return e.db.ExecTenant(ctx, q, args...)
}

// DeleteRelation permanently removes a CI-to-CI relationship and rebuilds the precomputed closure table.
func (e *Engine) DeleteRelation(ctx context.Context, relID int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	q, args, _ := e.db.Builder().
		Delete("cmdb_rel_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": relID}).
		ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return err
	}
	return e.RebuildClosure(ctx)
}

// GetCenteredSubgraph performs bidirectional BFS up to maxHops (default 3: ±3 layers upstream & downstream)
// around centerCIID and returns the subgraph plus each node's total neighbor count in the full CMDB graph.
func (e *Engine) GetCenteredSubgraph(ctx context.Context, centerCIID int64, maxHops int) (*CenteredSubgraphResult, error) {
	if maxHops <= 0 {
		maxHops = 3
	}
	if maxHops > MaxClosureHops {
		maxHops = MaxClosureHops
	}
	graph, err := e.QueryTopologyGraph(ctx)
	if err != nil {
		return nil, err
	}
	nodeByID := make(map[int64]TopologyNode, len(graph.Nodes))
	for _, n := range graph.Nodes {
		nodeByID[n.ID] = n
	}
	if _, ok := nodeByID[centerCIID]; !ok {
		return nil, errors.New("center CI not found")
	}

	// Build undirected adjacency list for bidirectional upstream/downstream traversal
	adj := make(map[int64][]int64, len(graph.Nodes))
	for _, ed := range graph.Edges {
		adj[ed.SourceCIID] = append(adj[ed.SourceCIID], ed.TargetCIID)
		adj[ed.TargetCIID] = append(adj[ed.TargetCIID], ed.SourceCIID)
	}

	depths := map[int64]int{centerCIID: 0}
	queue := []int64{centerCIID}
	for len(queue) > 0 {
		curr := queue[0]
		queue = queue[1:]
		d := depths[curr]
		if d >= maxHops {
			continue
		}
		for _, nxt := range adj[curr] {
			if _, seen := depths[nxt]; !seen {
				depths[nxt] = d + 1
				queue = append(queue, nxt)
			}
		}
	}

	nodes := make([]TopologyNode, 0, len(depths))
	neighborCounts := make(map[int64]int, len(depths))
	for id := range depths {
		if n, ok := nodeByID[id]; ok {
			nodes = append(nodes, n)
			// Count unique neighbors in full graph
			uniq := make(map[int64]bool)
			for _, nb := range adj[id] {
				uniq[nb] = true
			}
			neighborCounts[id] = len(uniq)
		}
	}
	edges := make([]TopologyEdge, 0)
	for _, ed := range graph.Edges {
		_, okS := depths[ed.SourceCIID]
		_, okT := depths[ed.TargetCIID]
		if okS && okT {
			edges = append(edges, ed)
		}
	}

	return &CenteredSubgraphResult{
		CenterCIID:     centerCIID,
		MaxHops:        maxHops,
		Nodes:          nodes,
		Edges:          edges,
		NodeDepths:     depths,
		NeighborCounts: neighborCounts,
	}, nil
}

// ExpandNodeNeighbors returns the 1-hop immediate upstream and downstream neighbors of ciID
// so double-clicking a node in CI Explorer dynamically loads its connected CIs.
func (e *Engine) ExpandNodeNeighbors(ctx context.Context, ciID int64) (*CenteredSubgraphResult, error) {
	return e.GetCenteredSubgraph(ctx, ciID, 1)
}
