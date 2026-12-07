package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"math"
	"net/http"
	"os"
	"path"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"

	"ops-platform/server/internal/kernel/ai"
	"ops-platform/server/internal/kernel/attachment"
	"ops-platform/server/internal/kernel/auth"
	"ops-platform/server/internal/kernel/authz"
	"ops-platform/server/internal/kernel/catalog"
	"ops-platform/server/internal/kernel/change"
	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/governance"
	"ops-platform/server/internal/kernel/incident"
	"ops-platform/server/internal/kernel/integration"
	"ops-platform/server/internal/kernel/license"
	"ops-platform/server/internal/kernel/metadata"
	"ops-platform/server/internal/kernel/report"
	"ops-platform/server/internal/kernel/sla"
	"ops-platform/server/internal/kernel/vibecoding"
	"ops-platform/server/internal/kernel/workflow"
)

const DefaultDemoTenantID int64 = 1001

// Server bundles the Huma v2 contract API and embedded PWA static handler.
type Server struct {
	version        string
	instanceID     string
	startedAtUTC   time.Time
	db             *dialect.ScopedDB
	registry       *metadata.Registry
	webFS          fs.FS
	tokens         *auth.TokenManager
	funnel         *authz.FunnelEngine
	scopedRepo     *authz.ScopedRepo
	cmdbEngine     *cmdb.Engine
	slaEngine      *sla.Engine
	incidentSvc    *incident.Service
	licenseSvc     *license.Service
	wfEngine       *workflow.Engine
	catalogSvc     *catalog.Service
	changeSvc      *change.Service
	aiEngine       *ai.Engine
	vibeEngine     *vibecoding.Engine
	attachSvc      *attachment.Service
	reportSvc      *report.Service
	integrationSvc *integration.Service
	govSvc         *governance.Service
	api            huma.API
	handler        http.Handler
}

// NewServer builds the contract-first Huma v2 API plus SPA static router.
func NewServer(version string, db *dialect.ScopedDB, bundles []metadata.LoadedBundle, webFS fs.FS) *Server {
	return NewServerWithRegistry(version, db, metadata.NewRegistry(nil, nil, bundles), webFS)
}

func resolveInstanceID() string {
	if v := strings.TrimSpace(os.Getenv("OPS_INSTANCE_ID")); v != "" {
		return v
	}
	host, err := os.Hostname()
	if err != nil || strings.TrimSpace(host) == "" {
		host = "ops-node"
	}
	return fmt.Sprintf("%s-%d", host, os.Getpid())
}

// NewServerWithRegistry builds Server backed by a hot-reloadable dynamic Bundle Registry.
func NewServerWithRegistry(version string, db *dialect.ScopedDB, registry *metadata.Registry, webFS fs.FS) *Server {
	if version == "" {
		version = "v1.0.0-GA"
	}
	if registry == nil {
		registry = metadata.NewRegistry(nil, nil, nil)
	}

	apiMux := http.NewServeMux()
	cfg := huma.DefaultConfig("OpsPlatform Kernel API", version)
	cfg.Info.Description = "Lightweight Enterprise AIOps Service Management Platform (OpsPlatform) contract-first OpenAPI 3.1 specification."
	cfg.OpenAPIPath = "/api/v1/openapi"
	cfg.DocsPath = "/api/v1/docs"
	cfg.SchemasPath = "/api/v1/schemas"

	humaAPI := humago.New(apiMux, cfg)
	funnel, _ := authz.NewFunnelEngine()
	var repo *authz.ScopedRepo
	var cmdbEng *cmdb.Engine
	var slaEng *sla.Engine
	var incSvc *incident.Service
	var licSvc *license.Service
	var wfEng *workflow.Engine
	var catSvc *catalog.Service
	var chgSvc *change.Service
	var aiEng *ai.Engine
	var vibeEng *vibecoding.Engine
	var attSvc *attachment.Service
	var rptSvc *report.Service
	var intSvc *integration.Service
	var govSvc *governance.Service
	if db != nil {
		if funnel != nil {
			repo = authz.NewScopedRepo(db, funnel)
		}
		cmdbEng = cmdb.NewEngine(db)
		slaEng = sla.NewEngine(db)
		incSvc = incident.NewService(db, slaEng, cmdbEng)
		licSvc = license.NewService(db, "")
		wfEng = workflow.NewEngine(db, cmdbEng)
		catSvc = catalog.NewService(db, wfEng, incSvc, slaEng)
		chgSvc = change.NewService(db, cmdbEng, wfEng)
		aiEng = ai.NewEngine(db, cmdbEng, incSvc, chgSvc)
		vibeEng = vibecoding.NewEngine(db, registry, wfEng)
		attSvc = attachment.NewService(db, "")
		rptSvc = report.NewService(db)
		intSvc = integration.NewService(db)
		govSvc = governance.NewService(db)
	}

	s := &Server{
		version:        version,
		instanceID:     resolveInstanceID(),
		startedAtUTC:   time.Now().UTC(),
		db:             db,
		registry:       registry,
		webFS:          webFS,
		tokens:         auth.NewTokenManager("", 12*time.Hour),
		funnel:         funnel,
		scopedRepo:     repo,
		cmdbEngine:     cmdbEng,
		slaEngine:      slaEng,
		incidentSvc:    incSvc,
		licenseSvc:     licSvc,
		wfEngine:       wfEng,
		catalogSvc:     catSvc,
		changeSvc:      chgSvc,
		aiEngine:       aiEng,
		vibeEngine:     vibeEng,
		attachSvc:      attSvc,
		reportSvc:      rptSvc,
		integrationSvc: intSvc,
		govSvc:         govSvc,
		api:            humaAPI,
	}

	s.registerRoutes()
	s.registerM1Routes()
	s.registerM2Routes()
	s.registerM3Routes()
	s.registerM4Routes()
	s.registerM5Routes()
	s.registerEnterpriseRoutes(apiMux)
	s.registerGovernanceRoutes()
	s.handler = s.buildRootHandler(apiMux)
	return s
}

// Handler returns the root http.Handler serving /api/v1/* and the embedded PWA.
func (s *Server) Handler() http.Handler {
	return s.handler
}

// ExportOpenAPIYAML exports the Huma v2 OpenAPI 3.1 contract as deterministic YAML.
func (s *Server) ExportOpenAPIYAML() ([]byte, error) {
	return s.api.OpenAPI().YAML()
}

// HealthRequest captures optional tenant override header.
type HealthRequest struct {
	TenantID string `header:"X-Tenant-ID" doc:"Optional tenant identifier; defaults to 1001 in M0 demo mode"`
}

// DatabaseHealth summarizes live DB probe status.
type DatabaseHealth struct {
	Dialect   string  `json:"dialect" doc:"Active database dialect (sqlite, postgres, mysql)"`
	Mode      string  `json:"mode" doc:"Database deployment mode (embedded-sqlite or external)"`
	Status    string  `json:"status" doc:"Connection health status (up or down)"`
	LatencyMS float64 `json:"latencyMs" doc:"Real database ping round-trip latency in milliseconds"`
}

// RuntimeInfo describes the Go static binary runtime environment.
type RuntimeInfo struct {
	GOOS       string `json:"goos"`
	GOARCH     string `json:"goarch"`
	GoVersion  string `json:"goVersion"`
	CGOEnabled bool   `json:"cgoEnabled"`
}

// BundleHealthSummary provides a concise bilingual bundle status in health responses.
type BundleHealthSummary struct {
	ID          string            `json:"id"`
	Version     string            `json:"version"`
	Category    string            `json:"category"`
	SchemaValid bool              `json:"schemaValid"`
	DisplayName metadata.I18nText `json:"displayName"`
}

// HealthResponseBody is the JSON payload for GET /api/v1/system/health.
type HealthResponseBody struct {
	Status        string                `json:"status" doc:"Overall system status (ok or degraded)"`
	Version       string                `json:"version" doc:"Platform semantic version"`
	TenantID      int64                 `json:"tenantId" doc:"Active tenant context ID"`
	Database      DatabaseHealth        `json:"database"`
	Runtime       RuntimeInfo           `json:"runtime"`
	Bundles       []BundleHealthSummary `json:"bundles"`
	ServerTimeUTC string                `json:"serverTimeUtc" doc:"Current server timestamp strictly in UTC RFC3339 format"`
}

// HealthOutput wraps the Huma HTTP response for health checks.
type HealthOutput struct {
	Body HealthResponseBody
}

// BundlesRequest captures optional tenant header.
type BundlesRequest struct {
	TenantID string `header:"X-Tenant-ID" doc:"Optional tenant identifier; defaults to 1001 in M0 demo mode"`
}

// BundleDetailItem exposes full bilingual bundle metadata and schema lint status.
type BundleDetailItem struct {
	ID           string                `json:"id"`
	Version      string                `json:"version"`
	Category     string                `json:"category"`
	License      string                `json:"license"`
	DisplayName  metadata.I18nText     `json:"displayName"`
	Description  metadata.I18nText     `json:"description"`
	Dependencies []string              `json:"dependencies"`
	Capabilities []string              `json:"capabilities"`
	Entities     []metadata.EntitySpec `json:"entities"`
	Checksum     string                `json:"checksum"`
	SchemaValid  bool                  `json:"schemaValid"`
	LintErrors   []string              `json:"lintErrors"`
}

// BundlesResponseBody is the JSON payload for GET /api/v1/system/bundles.
type BundlesResponseBody struct {
	Version       string             `json:"version"`
	TenantID      int64              `json:"tenantId"`
	Total         int                `json:"total"`
	AllValid      bool               `json:"allValid"`
	Bundles       []BundleDetailItem `json:"bundles"`
	ServerTimeUTC string             `json:"serverTimeUtc"`
}

// BundlesOutput wraps the Huma HTTP response for bundles listing.
type BundlesOutput struct {
	Body BundlesResponseBody
}

func (s *Server) registerRoutes() {
	huma.Register(s.api, huma.Operation{
		OperationID: "get-system-health",
		Method:      http.MethodGet,
		Path:        "/api/v1/system/health",
		Summary:     "System health and database ping probe",
		Description: "Returns kernel version, active DB dialect, real database ping latency, validated bundles summary, OS/arch runtime info, and current UTC timestamp.",
		Tags:        []string{"System"},
	}, func(ctx context.Context, input *HealthRequest) (*HealthOutput, error) {
		tenantID := parseTenantID(input.TenantID)
		scopedCtx := dialect.WithTenantContext(ctx, dialect.TenantContext{
			TenantID: tenantID,
			ActorID:  "health-probe",
		})

		dbHealth := DatabaseHealth{
			Dialect:   "none",
			Mode:      "offline",
			Status:    "down",
			LatencyMS: 0,
		}
		overallStatus := "ok"

		if s.db != nil {
			dbHealth.Dialect = string(s.db.Dialect().Name())
			dbHealth.Mode = s.db.Mode()
			dur, err := s.db.Ping(scopedCtx)
			if err != nil {
				dbHealth.Status = "down"
				overallStatus = "degraded"
			} else {
				dbHealth.Status = "up"
				ms := float64(dur.Microseconds()) / 1000.0
				dbHealth.LatencyMS = math.Round(ms*100) / 100
			}
		} else {
			overallStatus = "degraded"
		}

		currentBundles := s.registry.List()
		summaries := make([]BundleHealthSummary, 0, len(currentBundles))
		for _, b := range currentBundles {
			if !b.SchemaValid {
				overallStatus = "degraded"
			}
			summaries = append(summaries, BundleHealthSummary{
				ID:          b.Manifest.ID,
				Version:     b.Manifest.Version,
				Category:    b.Manifest.Category,
				SchemaValid: b.SchemaValid,
				DisplayName: b.Manifest.DisplayName,
			})
		}

		return &HealthOutput{
			Body: HealthResponseBody{
				Status:   overallStatus,
				Version:  s.version,
				TenantID: tenantID,
				Database: dbHealth,
				Runtime: RuntimeInfo{
					GOOS:       runtime.GOOS,
					GOARCH:     runtime.GOARCH,
					GoVersion:  runtime.Version(),
					CGOEnabled: false,
				},
				Bundles:       summaries,
				ServerTimeUTC: time.Now().UTC().Format(time.RFC3339),
			},
		}, nil
	})

	huma.Register(s.api, huma.Operation{
		OperationID: "list-system-bundles",
		Method:      http.MethodGet,
		Path:        "/api/v1/system/bundles",
		Summary:     "List loaded declarative bundles",
		Description: "Returns bilingual metadata and JSON Schema validation status for all loaded sample application bundles.",
		Tags:        []string{"System"},
	}, func(_ context.Context, input *BundlesRequest) (*BundlesOutput, error) {
		tenantID := parseTenantID(input.TenantID)
		currentBundles := s.registry.List()
		items := make([]BundleDetailItem, 0, len(currentBundles))
		allValid := true

		for _, b := range currentBundles {
			if !b.SchemaValid {
				allValid = false
			}
			deps := b.Manifest.Dependencies
			if deps == nil {
				deps = []string{}
			}
			caps := b.Manifest.Capabilities
			if caps == nil {
				caps = []string{}
			}
			lintErrs := b.LintErrors
			if lintErrs == nil {
				lintErrs = []string{}
			}
			items = append(items, BundleDetailItem{
				ID:           b.Manifest.ID,
				Version:      b.Manifest.Version,
				Category:     b.Manifest.Category,
				License:      b.Manifest.License,
				DisplayName:  b.Manifest.DisplayName,
				Description:  b.Manifest.Description,
				Dependencies: deps,
				Capabilities: caps,
				Entities:     b.Manifest.Entities,
				Checksum:     b.Checksum,
				SchemaValid:  b.SchemaValid,
				LintErrors:   lintErrs,
			})
		}

		return &BundlesOutput{
			Body: BundlesResponseBody{
				Version:       s.version,
				TenantID:      tenantID,
				Total:         len(items),
				AllValid:      allValid,
				Bundles:       items,
				ServerTimeUTC: time.Now().UTC().Format(time.RFC3339),
			},
		}, nil
	})

	type HAStatusOutput struct {
		Body struct {
			Version         string      `json:"version"`
			InstanceID      string      `json:"instanceId"`
			NodeID          int64       `json:"nodeId"`
			Stateless       bool        `json:"stateless"`
			UptimeSeconds   int64       `json:"uptimeSeconds"`
			Goroutines      int         `json:"goroutines"`
			DBDialect       string      `json:"dbDialect"`
			DBMode          string      `json:"dbMode"`
			DBPoolOpen      int         `json:"dbPoolOpen"`
			DBPoolInUse     int         `json:"dbPoolInUse"`
			DBPoolIdle      int         `json:"dbPoolIdle"`
			DBPoolWaitCount int64       `json:"dbPoolWaitCount"`
			Runtime         RuntimeInfo `json:"runtime"`
			ServerTimeUTC   string      `json:"serverTimeUtc"`
		}
	}

	huma.Register(s.api, huma.Operation{
		OperationID: "getSystemHAStatus",
		Method:      http.MethodGet,
		Path:        "/api/v1/system/ha-status",
		Summary:     "Stateless multi-replica HA posture & DB connection pool metrics",
		Tags:        []string{"System"},
	}, func(_ context.Context, _ *struct{}) (*HAStatusOutput, error) {
		out := &HAStatusOutput{}
		out.Body.Version = s.version
		out.Body.InstanceID = s.instanceID
		out.Body.Stateless = true
		out.Body.UptimeSeconds = int64(time.Since(s.startedAtUTC).Seconds())
		out.Body.Goroutines = runtime.NumGoroutine()
		out.Body.Runtime = RuntimeInfo{
			GOOS:       runtime.GOOS,
			GOARCH:     runtime.GOARCH,
			GoVersion:  runtime.Version(),
			CGOEnabled: false,
		}
		out.Body.ServerTimeUTC = time.Now().UTC().Format(time.RFC3339)
		if s.db != nil {
			out.Body.NodeID = s.db.NodeID()
			out.Body.DBDialect = string(s.db.Dialect().Name())
			out.Body.DBMode = s.db.Mode()
			st := s.db.PoolStats()
			out.Body.DBPoolOpen = st.OpenConnections
			out.Body.DBPoolInUse = st.InUse
			out.Body.DBPoolIdle = st.Idle
			out.Body.DBPoolWaitCount = st.WaitCount
		}
		return out, nil
	})
}

func parseTenantID(raw string) int64 {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return DefaultDemoTenantID
	}
	v, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || v <= 0 {
		return DefaultDemoTenantID
	}
	return v
}

func (s *Server) buildRootHandler(apiMux http.Handler) http.Handler {
	var fileServer http.Handler
	if s.webFS != nil {
		fileServer = http.FileServer(http.FS(s.webFS))
	}

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Allow local Vite dev server CORS cleanly during development & expose stateless replica identity
		w.Header().Set("X-OpsPlatform-Version", s.version)
		w.Header().Set("X-OpsPlatform-Replica", s.instanceID)

		// Kubernetes / Nginx load-balancer standard liveness & readiness probes
		if r.URL.Path == "/healthz" {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusOK)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status":     "ok",
				"version":    s.version,
				"instanceId": s.instanceID,
				"stateless":  true,
			})
			return
		}
		if r.URL.Path == "/readyz" {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			status := "ready"
			code := http.StatusOK
			dialectName := "none"
			latencyMs := 0.0
			if s.db != nil {
				dialectName = string(s.db.Dialect().Name())
				lat, err := s.db.Ping(r.Context())
				if err != nil {
					status = "not_ready"
					code = http.StatusServiceUnavailable
				} else {
					latencyMs = math.Round(float64(lat.Microseconds())/10.0) / 100.0
				}
			}
			w.WriteHeader(code)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"status":      status,
				"version":     s.version,
				"instanceId":  s.instanceID,
				"stateless":   true,
				"dbDialect":   dialectName,
				"dbLatencyMs": latencyMs,
			})
			return
		}

		if strings.HasPrefix(r.URL.Path, "/api/") {
			apiMux.ServeHTTP(w, r)
			return
		}

		if s.webFS == nil {
			http.NotFound(w, r)
			return
		}

		cleanPath := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		if cleanPath == "" || cleanPath == "." {
			cleanPath = "index.html"
		}

		if f, err := s.webFS.Open(cleanPath); err == nil {
			stat, statErr := f.Stat()
			_ = f.Close()
			if statErr == nil && !stat.IsDir() {
				applyStaticCacheHeaders(w, cleanPath)
				fileServer.ServeHTTP(w, r)
				return
			}
		}

		// SPA fallback to index.html for client-side routes
		indexBytes, err := fs.ReadFile(s.webFS, "index.html")
		if err != nil {
			http.Error(w, "OpsPlatform frontend bundle not embedded; run frontend build first.", http.StatusServiceUnavailable)
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(indexBytes)
	})
}

func applyStaticCacheHeaders(w http.ResponseWriter, cleanPath string) {
	switch {
	case cleanPath == "index.html" || cleanPath == "sw.js" || cleanPath == "registerSW.js" || cleanPath == "manifest.webmanifest":
		w.Header().Set("Cache-Control", "no-cache")
	case strings.HasPrefix(cleanPath, "assets/"):
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	}
	if strings.HasSuffix(cleanPath, ".webmanifest") {
		w.Header().Set("Content-Type", "application/manifest+json; charset=utf-8")
	}
}
