package api

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/metadata"
)

type CMDBClassesOutput struct {
	Body struct {
		TenantID      int64            `json:"tenantId"`
		Classes       []cmdb.ClassMeta `json:"classes"`
		ServerTimeUTC string           `json:"serverTimeUtc"`
	}
}

type CreateCMDBClassInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		ClassKey    string                `json:"classKey" required:"true"`
		ParentPath  string                `json:"parentPath,omitempty"`
		DisplayName metadata.I18nText     `json:"displayName" required:"true"`
		Description metadata.I18nText     `json:"description" required:"true"`
		IsAbstract  bool                  `json:"isAbstract,omitempty"`
		Layer       string                `json:"layer,omitempty"`
		IconKey     string                `json:"iconKey,omitempty"`
		Traits      []string              `json:"traits,omitempty"`
		Attributes  []cmdb.ClassAttribute `json:"attributes,omitempty"`
	}
}

type UpdateCMDBClassIconInput struct {
	Authorization string `header:"Authorization"`
	ClassID       int64  `path:"classId" doc:"CMDB class ID"`
	Body          struct {
		IconKey string `json:"iconKey" required:"true" doc:"Configurable icon key from OpsPlatform CMDB icon library"`
	}
}

type CreateCMDBClassOutput struct {
	Body struct {
		Class cmdb.ClassMeta `json:"class"`
	}
}

type CMDBRelClassesOutput struct {
	Body struct {
		TenantID      int64               `json:"tenantId"`
		RelClasses    []cmdb.RelClassMeta `json:"relClasses"`
		ServerTimeUTC string              `json:"serverTimeUtc"`
	}
}

type ListCIsInput struct {
	Authorization string `header:"Authorization"`
	ClassPath     string `query:"classPath" doc:"Optional materialized class path prefix filter"`
	Search        string `query:"search" doc:"Optional code/name search keyword"`
}

type CMDBCIsOutput struct {
	Body struct {
		TenantID      int64             `json:"tenantId"`
		Total         int               `json:"total"`
		Items         []cmdb.CIInstance `json:"items"`
		ServerTimeUTC string            `json:"serverTimeUtc"`
	}
}

type CreateCIInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		CICode          string            `json:"ciCode" required:"true"`
		ClassKey        string            `json:"classKey" required:"true"`
		Name            metadata.I18nText `json:"name" required:"true"`
		LifecycleStatus string            `json:"lifecycleStatus,omitempty"`
		EnvTier         string            `json:"envTier,omitempty"`
		SiteRegion      string            `json:"siteRegion,omitempty"`
		CustomFields    map[string]any    `json:"customFields,omitempty"`
	}
}

type CreateCIOutput struct {
	Body struct {
		Item cmdb.CIInstance `json:"item"`
	}
}

type CreateRelationInput struct {
	Authorization string `header:"Authorization"`
	Body          struct {
		RelKey     string         `json:"relKey" required:"true"`
		SourceCIID int64          `json:"sourceCiId" required:"true"`
		TargetCIID int64          `json:"targetCiId" required:"true"`
		Attributes map[string]any `json:"attributes,omitempty"`
	}
}

type CreateRelationOutput struct {
	Body struct {
		Relation cmdb.RelInstance `json:"relation"`
	}
}

type CMDBTopologyOutput struct {
	Body struct {
		Graph         cmdb.TopologyGraph `json:"graph"`
		ServerTimeUTC string             `json:"serverTimeUtc"`
	}
}

type CMDBImpactInput struct {
	Authorization string `header:"Authorization"`
	CIID          int64  `path:"ciId" doc:"Target CI ID to analyze upstream blast radius"`
	MaxHops       int    `query:"maxHops" doc:"Maximum traversal hops (1..5)"`
}

type CMDBImpactOutput struct {
	Body struct {
		Result        cmdb.ImpactAnalysisResult `json:"result"`
		ServerTimeUTC string                    `json:"serverTimeUtc"`
	}
}

func (s *Server) registerM2Routes() {
	// 1. List OO CMDB classes with inherited attributes & traits
	huma.Register(s.api, huma.Operation{
		OperationID: "list-cmdb-classes",
		Method:      http.MethodGet,
		Path:        "/api/v1/cmdb/classes",
		Summary:     "List CMDB classes with materialized-path single inheritance and trait mixins",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*CMDBClassesOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		classes, err := s.cmdbEngine.ListClasses(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("list CMDB classes failed", err)
		}
		out := &CMDBClassesOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.Classes = classes
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 2. Create new CMDB subclass
	huma.Register(s.api, huma.Operation{
		OperationID: "create-cmdb-class",
		Method:      http.MethodPost,
		Path:        "/api/v1/cmdb/classes",
		Summary:     "Register a new OO CMDB subclass inheriting parent materialized path and traits",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *CreateCMDBClassInput) (*CreateCMDBClassOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		cls, err := s.cmdbEngine.CreateClass(tctx, cmdb.CreateClassInput{
			ClassKey:    input.Body.ClassKey,
			ParentPath:  input.Body.ParentPath,
			DisplayName: input.Body.DisplayName,
			Description: input.Body.Description,
			IsAbstract:  input.Body.IsAbstract,
			Layer:       input.Body.Layer,
			IconKey:     input.Body.IconKey,
			Traits:      input.Body.Traits,
			Attributes:  input.Body.Attributes,
		})
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &CreateCMDBClassOutput{}
		out.Body.Class = *cls
		return out, nil
	})

	// 2b. Configure/update a CMDB class icon (persisted and immediately reflected on topology canvas)
	huma.Register(s.api, huma.Operation{
		OperationID: "update-cmdb-class-icon",
		Method:      http.MethodPatch,
		Path:        "/api/v1/cmdb/classes/{classId}/icon",
		Summary:     "Configure a CMDB class icon key rendered on the topology canvas and Show/Hide panel",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *UpdateCMDBClassIconInput) (*CreateCMDBClassOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		cls, err := s.cmdbEngine.UpdateClassIcon(tctx, input.ClassID, input.Body.IconKey)
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &CreateCMDBClassOutput{}
		out.Body.Class = *cls
		return out, nil
	})

	// 3. List first-class relationship classes
	huma.Register(s.api, huma.Operation{
		OperationID: "list-cmdb-rel-classes",
		Method:      http.MethodGet,
		Path:        "/api/v1/cmdb/rel-classes",
		Summary:     "List first-class CMDB relationship types with cardinality and fault propagation weights",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*CMDBRelClassesOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		rels, err := s.cmdbEngine.ListRelClasses(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("list relationship classes failed", err)
		}
		out := &CMDBRelClassesOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.RelClasses = rels
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 4. List hybrid-storage CIs
	huma.Register(s.api, huma.Operation{
		OperationID: "list-cmdb-cis",
		Method:      http.MethodGet,
		Path:        "/api/v1/cmdb/cis",
		Summary:     "Query hybrid-storage CI instances with optional materialized class-path prefix filter",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *ListCIsInput) (*CMDBCIsOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		items, err := s.cmdbEngine.ListCIs(tctx, input.ClassPath, input.Search)
		if err != nil {
			return nil, huma.Error500InternalServerError("list CIs failed", err)
		}
		out := &CMDBCIsOutput{}
		out.Body.TenantID = claims.TenantID
		out.Body.Total = len(items)
		out.Body.Items = items
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 5. Create hybrid-storage CI instance
	huma.Register(s.api, huma.Operation{
		OperationID: "create-cmdb-ci",
		Method:      http.MethodPost,
		Path:        "/api/v1/cmdb/cis",
		Summary:     "Create a hybrid-storage CI instance (system columns + JSON customFields)",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *CreateCIInput) (*CreateCIOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		item, err := s.cmdbEngine.CreateCI(tctx, cmdb.CreateCIInput{
			CICode:          input.Body.CICode,
			ClassKey:        input.Body.ClassKey,
			Name:            input.Body.Name,
			LifecycleStatus: input.Body.LifecycleStatus,
			EnvTier:         input.Body.EnvTier,
			OwnerUserID:     claims.UserID,
			OrgPath:         claims.OrgPath,
			SiteRegion:      input.Body.SiteRegion,
			CustomFields:    input.Body.CustomFields,
		})
		if err != nil {
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &CreateCIOutput{}
		out.Body.Item = *item
		return out, nil
	})

	// 6. Create directed relationship (validates class constraints, cardinality, cycle guard, and updates 5-hop closure)
	huma.Register(s.api, huma.Operation{
		OperationID: "create-cmdb-relation",
		Method:      http.MethodPost,
		Path:        "/api/v1/cmdb/relations",
		Summary:     "Create a constrained CI relationship with cycle detection and automatic 5-hop closure refresh",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *CreateRelationInput) (*CreateRelationOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "write") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		rel, err := s.cmdbEngine.CreateRelation(tctx, cmdb.CreateRelationInput{
			RelKey:     input.Body.RelKey,
			SourceCIID: input.Body.SourceCIID,
			TargetCIID: input.Body.TargetCIID,
			Attributes: input.Body.Attributes,
		})
		if err != nil {
			if errors.Is(err, cmdb.ErrCycleDetected) || errors.Is(err, cmdb.ErrRelationshipConstraint) || errors.Is(err, cmdb.ErrDuplicateRelation) || errors.Is(err, cmdb.ErrSelfLoopNotAllowed) {
				return nil, huma.Error409Conflict(err.Error())
			}
			return nil, huma.Error400BadRequest(err.Error())
		}
		out := &CreateRelationOutput{}
		out.Body.Relation = *rel
		return out, nil
	})

	// 7. Full tenant layered topology graph for AntV G6 v5
	huma.Register(s.api, huma.Operation{
		OperationID: "get-cmdb-topology",
		Method:      http.MethodGet,
		Path:        "/api/v1/cmdb/topology",
		Summary:     "Fetch layered CMDB service topology graph (nodes + bilingual edges + closure stats) for AntV G6 v5",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *AuthHeaderInput) (*CMDBTopologyOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		graph, err := s.cmdbEngine.QueryTopologyGraph(tctx)
		if err != nil {
			return nil, huma.Error500InternalServerError("query topology graph failed", err)
		}
		out := &CMDBTopologyOutput{}
		out.Body.Graph = *graph
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})

	// 8. 5-Hop Closure + WITH RECURSIVE Blast-Radius Impact Analysis
	huma.Register(s.api, huma.Operation{
		OperationID: "analyze-cmdb-impact",
		Method:      http.MethodGet,
		Path:        "/api/v1/cmdb/impact/{ciId}",
		Summary:     "Run millisecond upstream blast-radius impact analysis via 5-hop closure table & WITH RECURSIVE",
		Tags:        []string{"CMDB & Topology"},
	}, func(ctx context.Context, input *CMDBImpactInput) (*CMDBImpactOutput, error) {
		claims, tctx, err := s.authenticateBearer(ctx, input.Authorization)
		if err != nil {
			return nil, err
		}
		if !s.hasL1Permission(tctx, claims.UserID, "cmdb", "read") {
			return nil, huma.Error403Forbidden("forbidden by Casbin L1 policy")
		}
		res, err := s.cmdbEngine.AnalyzeImpact(tctx, input.CIID, input.MaxHops)
		if err != nil {
			return nil, huma.Error404NotFound(err.Error())
		}
		out := &CMDBImpactOutput{}
		out.Body.Result = *res
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		return out, nil
	})
}
