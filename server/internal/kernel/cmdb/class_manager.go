package cmdb

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

var (
	ErrClassNotFound    = errors.New("CMDB class not found")
	ErrClassHasChildren = errors.New("cannot delete CMDB class that still has child subclasses")
	ErrClassHasCIs      = errors.New("cannot delete CMDB class that still has active CI instances")
)

// UpdateClassInput edits metadata, traits, icon, and custom attribute schema of an existing CMDB class.
type UpdateClassInput struct {
	DisplayName *metadata.I18nText `json:"displayName,omitempty"`
	Description *metadata.I18nText `json:"description,omitempty"`
	Layer       *string            `json:"layer,omitempty"`
	IconKey     *string            `json:"iconKey,omitempty"`
	IsAbstract  *bool              `json:"isAbstract,omitempty"`
	Traits      []string           `json:"traits,omitempty"`
	Attributes  []ClassAttribute   `json:"attributes,omitempty"`
}

// UpdateClass updates a CMDB class's display name, description, layer, icon, traits, and attribute definitions.
// Changes immediately propagate to all subclasses via ListClasses materialized-path inheritance!
func (e *Engine) UpdateClass(ctx context.Context, classID int64, in UpdateClassInput) (*ClassMeta, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	var existing int
	qChk, aChk, _ := e.db.Builder().
		Select("COUNT(1)").
		From("cmdb_class_meta").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": classID}).
		ToSql()
	if err := e.db.GetTenant(ctx, &existing, qChk, aChk...); err != nil {
		return nil, err
	}
	if existing == 0 {
		return nil, ErrClassNotFound
	}

	upd := e.db.Builder().Update("cmdb_class_meta")
	changed := false
	if in.DisplayName != nil && strings.TrimSpace(in.DisplayName.ZhCN) != "" {
		dn := *in.DisplayName
		if strings.TrimSpace(dn.EnUS) == "" {
			dn.EnUS = dn.ZhCN
		}
		b, _ := json.Marshal(dn)
		upd = upd.Set("display_name_json", string(b))
		changed = true
	}
	if in.Description != nil {
		ds := *in.Description
		if strings.TrimSpace(ds.EnUS) == "" {
			ds.EnUS = ds.ZhCN
		}
		b, _ := json.Marshal(ds)
		upd = upd.Set("description_json", string(b))
		changed = true
	}
	if in.Layer != nil && strings.TrimSpace(*in.Layer) != "" {
		upd = upd.Set("layer", strings.ToUpper(strings.TrimSpace(*in.Layer)))
		changed = true
	}
	if in.IconKey != nil && strings.TrimSpace(*in.IconKey) != "" {
		upd = upd.Set("icon_key", strings.TrimSpace(*in.IconKey))
		changed = true
	}
	if in.IsAbstract != nil {
		v := 0
		if *in.IsAbstract {
			v = 1
		}
		upd = upd.Set("is_abstract", v)
		changed = true
	}
	if in.Traits != nil {
		b, _ := json.Marshal(in.Traits)
		upd = upd.Set("traits_json", string(b))
		changed = true
	}
	if in.Attributes != nil {
		cleaned := make([]ClassAttribute, 0, len(in.Attributes))
		seen := make(map[string]bool)
		for _, attr := range in.Attributes {
			name := strings.TrimSpace(attr.Name)
			if name == "" || seen[name] {
				continue
			}
			seen[name] = true
			if strings.TrimSpace(attr.Type) == "" {
				attr.Type = "string"
			}
			if strings.TrimSpace(attr.Label.ZhCN) == "" {
				attr.Label.ZhCN = name
			}
			if strings.TrimSpace(attr.Label.EnUS) == "" {
				attr.Label.EnUS = attr.Label.ZhCN
			}
			cleaned = append(cleaned, ClassAttribute{
				Name:     name,
				Type:     strings.ToLower(strings.TrimSpace(attr.Type)),
				Label:    attr.Label,
				Required: attr.Required,
			})
		}
		b, _ := json.Marshal(cleaned)
		upd = upd.Set("attributes_json", string(b))
		changed = true
	}
	if !changed {
		return nil, errors.New("no fields provided to update")
	}

	q, args, _ := upd.Where(sq.Eq{"tenant_id": tc.TenantID, "id": classID}).ToSql()
	if err := e.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}

	classes, err := e.ListClasses(ctx)
	if err != nil {
		return nil, err
	}
	for _, c := range classes {
		if c.ID == classID {
			cp := c
			return &cp, nil
		}
	}
	return nil, ErrClassNotFound
}

// DeleteClass deletes a CMDB class after ensuring it has no subclasses and no CI instances.
func (e *Engine) DeleteClass(ctx context.Context, classID int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	var classPath string
	qPath, aPath, _ := e.db.Builder().
		Select("class_path").
		From("cmdb_class_meta").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": classID}).
		Limit(1).
		ToSql()
	if err := e.db.GetTenant(ctx, &classPath, qPath, aPath...); err != nil {
		return ErrClassNotFound
	}
	if classPath == "/BaseElement/" {
		return errors.New("root BaseElement class cannot be deleted")
	}

	var childCnt int
	qChild, aChild, _ := e.db.Builder().
		Select("COUNT(1)").
		From("cmdb_class_meta").
		Where(sq.Eq{"tenant_id": tc.TenantID, "parent_path": classPath}).
		ToSql()
	if err := e.db.GetTenant(ctx, &childCnt, qChild, aChild...); err != nil {
		return err
	}
	if childCnt > 0 {
		return fmt.Errorf("%w (%d subclasses)", ErrClassHasChildren, childCnt)
	}

	var ciCnt int
	qCI, aCI, _ := e.db.Builder().
		Select("COUNT(1)").
		From("cmdb_ci_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID, "class_id": classID}).
		ToSql()
	if err := e.db.GetTenant(ctx, &ciCnt, qCI, aCI...); err != nil {
		return err
	}
	if ciCnt > 0 {
		return fmt.Errorf("%w (%d CI instances)", ErrClassHasCIs, ciCnt)
	}

	qDel, aDel, _ := e.db.Builder().
		Delete("cmdb_class_meta").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": classID}).
		ToSql()
	return e.db.ExecTenant(ctx, qDel, aDel...)
}
