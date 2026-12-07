package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"math"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"ops-platform/server"
	"ops-platform/server/internal/api"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

// Version may be overridden at link time via -ldflags "-X main.Version=..."
var Version = "v1.0.0-GA"

func main() {
	if len(os.Args) < 2 {
		printUsage()
		os.Exit(1)
	}

	cmd := os.Args[1]
	args := os.Args[2:]

	var err error
	switch cmd {
	case "serve":
		err = runServe(args)
	case "migrate":
		err = runMigrate(args)
	case "bundle":
		err = runBundle(args)
	case "openapi":
		err = runOpenAPI(args)
	case "bench":
		err = runBench(args)
	case "version", "--version", "-v":
		fmt.Println(Version)
		return
	default:
		printUsage()
		os.Exit(1)
	}

	if err != nil {
		log.Fatalf("[platformd] ERROR: %v", err)
	}
}

func printUsage() {
	fmt.Println("OpsPlatform Kernel CLI (" + Version + ")")
	fmt.Println("Usage:")
	fmt.Println("  platformd serve [--addr :8080] [--dialect auto|sqlite|postgres|mysql] [--dsn ...]")
	fmt.Println("                  [--data-dir ./data] [--bundles-dir ...] [--schemas-dir ...] [--migrations-dir ...] [--web-dir ...]")
	fmt.Println("  platformd migrate up|down [--steps 1] [--dialect auto|sqlite|postgres|mysql] [--dsn ...] [--data-dir ./data] [--migrations-dir ...]")
	fmt.Println("  platformd bundle lint [--bundles-dir ...] [--schemas-dir ...]")
	fmt.Println("  platformd openapi export [--output schemas/openapi/openapi.v1.yaml]")
	fmt.Println("  platformd bench [--targets http://127.0.0.1:8080,http://127.0.0.1:8081] [--concurrency 16] [--requests 320]")
	fmt.Println("  platformd version")
}

func resolveFS(overrideDir string, embeddedFn func() (fs.FS, error), probeFile string) (fs.FS, string, error) {
	if strings.TrimSpace(overrideDir) != "" {
		abs, err := filepath.Abs(overrideDir)
		if err != nil {
			return nil, "", err
		}
		return os.DirFS(abs), "external:" + abs, nil
	}
	emb, err := embeddedFn()
	if err != nil {
		return nil, "", err
	}
	if probeFile == "" || hasNonGitkeepContent(emb, probeFile) {
		return emb, "embedded", nil
	}
	return emb, "embedded", nil
}

func hasNonGitkeepContent(fsys fs.FS, target string) bool {
	if _, err := fs.Stat(fsys, target); err == nil {
		return true
	}
	return false
}

func runServe(args []string) error {
	defaultAddr := strings.TrimSpace(os.Getenv("OPS_ADDR"))
	if defaultAddr == "" {
		defaultAddr = ":8080"
	}
	defaultDataDir := strings.TrimSpace(os.Getenv("OPS_DATA_DIR"))
	if defaultDataDir == "" {
		defaultDataDir = "./data"
	}
	defaultSkipSeed := strings.EqualFold(strings.TrimSpace(os.Getenv("OPS_SKIP_SEED")), "true")

	fsFlags := flag.NewFlagSet("serve", flag.ContinueOnError)
	addr := fsFlags.String("addr", defaultAddr, "HTTP listen address (or OPS_ADDR)")
	dialectFlag := fsFlags.String("dialect", "auto", "Database dialect (auto|sqlite|postgres|mysql)")
	dsnFlag := fsFlags.String("dsn", "", "Database DSN")
	dataDir := fsFlags.String("data-dir", defaultDataDir, "Local fallback data directory for embedded SQLite (or OPS_DATA_DIR)")
	skipSeed := fsFlags.Bool("skip-seed", defaultSkipSeed, "Skip demo data seeding (recommended for clean production clusters)")
	bundlesDir := fsFlags.String("bundles-dir", "", "Optional external bundles directory override")
	schemasDir := fsFlags.String("schemas-dir", "", "Optional external schemas directory override")
	migrationsDir := fsFlags.String("migrations-dir", "", "Optional external migrations directory override")
	webDir := fsFlags.String("web-dir", "", "Optional external web dist directory override")

	if err := fsFlags.Parse(args); err != nil {
		return err
	}

	cfg := dialect.ResolveConfig(*dialectFlag, *dsnFlag, *dataDir)
	scopedDB, err := dialect.OpenScopedDB(cfg)
	if err != nil {
		return err
	}
	defer func() { _ = scopedDB.Close() }()

	ctx := context.Background()
	if _, err := scopedDB.Ping(ctx); err != nil {
		return fmt.Errorf("database ping failed (%s): %w", cfg.Dialect, err)
	}

	migFS, migSource, err := resolveFS(*migrationsDir, server.EmbeddedMigrationsFS, "0001_sys_kernel_init.up.sql")
	if err != nil {
		return err
	}
	migrator := dialect.NewMigrator(scopedDB, migFS)
	applied, err := migrator.Up(ctx)
	if err != nil {
		return fmt.Errorf("auto-migration failed: %w", err)
	}
	log.Printf("[platformd] DB ready: dialect=%s mode=%s migrations_source=%s newly_applied=%d",
		scopedDB.Dialect().Name(), scopedDB.Mode(), migSource, len(applied))

	if !*skipSeed {
		if err := api.SeedM1DemoData(ctx, scopedDB); err != nil {
			return fmt.Errorf("seed M1 demo data: %w", err)
		}
		if err := api.SeedM2CMDBData(ctx, scopedDB); err != nil {
			return fmt.Errorf("seed M2 CMDB data: %w", err)
		}
		if err := api.SeedM3IncidentAndSLAData(ctx, scopedDB); err != nil {
			return fmt.Errorf("seed M3 incident & SLA data: %w", err)
		}
		if err := api.SeedM4CatalogAndWorkflowData(ctx, scopedDB); err != nil {
			return fmt.Errorf("seed M4 catalog & workflow data: %w", err)
		}
		if err := api.SeedM5ChangeAndAIData(ctx, scopedDB); err != nil {
			return fmt.Errorf("seed M5 change & AI data: %w", err)
		}
		log.Printf("[platformd] M1 IAM + M2 CMDB + M3 Incident/SLA + M4 Catalog/Workflow + M5 Change/AI/Vibecoding ready")
	} else {
		log.Printf("[platformd] Demo seeding skipped (--skip-seed / OPS_SKIP_SEED=true)")
	}

	schemasFS, _, err := resolveFS(*schemasDir, server.EmbeddedSchemasFS, "bundle-manifest.schema.json")
	if err != nil {
		return err
	}
	bundlesFS, bundlesSource, err := resolveFS(*bundlesDir, server.EmbeddedBundlesFS, "cmdb.core/bundle.json")
	if err != nil {
		return err
	}
	linter, err := metadata.NewLinter(schemasFS)
	if err != nil {
		return err
	}
	bundles, err := linter.LoadAndLint(bundlesFS)
	if err != nil {
		return err
	}

	// Sync loaded bundles into sys_bundle_registry under default demo tenant
	demoCtx := dialect.WithTenantContext(ctx, dialect.TenantContext{
		TenantID: api.DefaultDemoTenantID,
		ActorID:  "platformd-bootstrap",
		Locale:   "zh-CN",
	})
	for _, b := range bundles {
		if !b.SchemaValid {
			log.Printf("[platformd] WARNING: bundle %s failed lint: %v", b.Manifest.ID, b.LintErrors)
			continue
		}
		nameBytes, _ := json.Marshal(b.Manifest.DisplayName)
		if err := scopedDB.UpsertBundleRecord(demoCtx, b.Manifest.ID, b.Manifest.Version, string(nameBytes), b.Checksum, "ACTIVE"); err != nil {
			return fmt.Errorf("register bundle %s: %w", b.Manifest.ID, err)
		}
	}
	log.Printf("[platformd] Loaded %d bundles (source=%s)", len(bundles), bundlesSource)

	webFS, webSource, err := resolveFS(*webDir, server.EmbeddedWebFS, "index.html")
	if err != nil {
		return err
	}
	log.Printf("[platformd] Web PWA assets ready (source=%s)", webSource)

	registry := metadata.NewRegistry(linter, bundlesFS, bundles)
	srv := api.NewServerWithRegistry(Version, scopedDB, registry, webFS)
	httpServer := &http.Server{
		Addr:              *addr,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	errCh := make(chan error, 1)
	go func() {
		log.Printf("[platformd] OpsPlatform %s listening on http://localhost%s (API docs: http://localhost%s/api/v1/docs, probes: /healthz /readyz)", Version, normalizeDisplayAddr(*addr), normalizeDisplayAddr(*addr))
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)

	select {
	case err := <-errCh:
		return err
	case sig := <-sigCh:
		log.Printf("[platformd] Received %s, shutting down gracefully...", sig)
		shutCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		return httpServer.Shutdown(shutCtx)
	}
}

func normalizeDisplayAddr(addr string) string {
	if strings.HasPrefix(addr, ":") {
		return addr
	}
	if idx := strings.LastIndex(addr, ":"); idx >= 0 {
		return addr[idx:]
	}
	return ":" + addr
}

func runMigrate(args []string) error {
	if len(args) < 1 {
		return errors.New("migrate requires subcommand: up or down")
	}
	action := args[0]
	fsFlags := flag.NewFlagSet("migrate", flag.ContinueOnError)
	dialectFlag := fsFlags.String("dialect", "auto", "Database dialect (auto|sqlite|postgres|mysql)")
	dsnFlag := fsFlags.String("dsn", "", "Database DSN")
	dataDir := fsFlags.String("data-dir", "./data", "Local fallback data directory")
	migrationsDir := fsFlags.String("migrations-dir", "", "Optional external migrations directory")
	steps := fsFlags.Int("steps", 1, "Number of down migration steps (0 = all)")
	if err := fsFlags.Parse(args[1:]); err != nil {
		return err
	}

	cfg := dialect.ResolveConfig(*dialectFlag, *dsnFlag, *dataDir)
	scopedDB, err := dialect.OpenScopedDB(cfg)
	if err != nil {
		return err
	}
	defer func() { _ = scopedDB.Close() }()

	migFS, _, err := resolveFS(*migrationsDir, server.EmbeddedMigrationsFS, "0001_sys_kernel_init.up.sql")
	if err != nil {
		return err
	}
	migrator := dialect.NewMigrator(scopedDB, migFS)
	ctx := context.Background()

	switch action {
	case "up":
		applied, err := migrator.Up(ctx)
		if err != nil {
			return err
		}
		fmt.Printf("migrate up (%s): applied %d migration(s): %v\n", scopedDB.Dialect().Name(), len(applied), applied)
		return nil
	case "down":
		rolled, err := migrator.Down(ctx, *steps)
		if err != nil {
			return err
		}
		fmt.Printf("migrate down (%s): rolled back %d migration(s): %v\n", scopedDB.Dialect().Name(), len(rolled), rolled)
		return nil
	default:
		return fmt.Errorf("unknown migrate action %q (expected up or down)", action)
	}
}

func runBundle(args []string) error {
	if len(args) < 1 || args[0] != "lint" {
		return errors.New("bundle requires subcommand: lint")
	}
	fsFlags := flag.NewFlagSet("bundle lint", flag.ContinueOnError)
	bundlesDir := fsFlags.String("bundles-dir", "", "Optional external bundles directory")
	schemasDir := fsFlags.String("schemas-dir", "", "Optional external schemas directory")
	if err := fsFlags.Parse(args[1:]); err != nil {
		return err
	}

	schemasFS, _, err := resolveFS(*schemasDir, server.EmbeddedSchemasFS, "bundle-manifest.schema.json")
	if err != nil {
		return err
	}
	bundlesFS, _, err := resolveFS(*bundlesDir, server.EmbeddedBundlesFS, "cmdb.core/bundle.json")
	if err != nil {
		return err
	}
	linter, err := metadata.NewLinter(schemasFS)
	if err != nil {
		return err
	}
	bundles, err := linter.LoadAndLint(bundlesFS)
	if err != nil {
		return err
	}
	if len(bundles) == 0 {
		return errors.New("no bundle.json files discovered")
	}

	hasErrors := false
	for _, b := range bundles {
		if b.SchemaValid {
			fmt.Printf("[PASS] %s (%s) — %s / %s [sha256:%s]\n",
				b.Manifest.ID, b.Manifest.Version, b.Manifest.DisplayName.ZhCN, b.Manifest.DisplayName.EnUS, b.Checksum[:12])
		} else {
			hasErrors = true
			fmt.Printf("[FAIL] %s (%s):\n", b.Manifest.ID, b.SourcePath)
			for _, e := range b.LintErrors {
				fmt.Printf("  - %s\n", e)
			}
		}
	}
	if hasErrors {
		return errors.New("one or more bundles failed schema validation")
	}
	fmt.Printf("All %d bundle(s) passed JSON Schema Draft 2020-12 & semantic lint.\n", len(bundles))
	return nil
}

func runOpenAPI(args []string) error {
	if len(args) < 1 || args[0] != "export" {
		return errors.New("openapi requires subcommand: export")
	}
	fsFlags := flag.NewFlagSet("openapi export", flag.ContinueOnError)
	output := fsFlags.String("output", "", "Output YAML file path (prints to stdout if empty)")
	if err := fsFlags.Parse(args[1:]); err != nil {
		return err
	}

	srv := api.NewServer(Version, nil, nil, nil)
	yamlBytes, err := srv.ExportOpenAPIYAML()
	if err != nil {
		return fmt.Errorf("export OpenAPI 3.1 YAML: %w", err)
	}

	if strings.TrimSpace(*output) == "" {
		_, err = os.Stdout.Write(yamlBytes)
		return err
	}

	absOut, err := filepath.Abs(*output)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(absOut), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(absOut, yamlBytes, 0o644); err != nil {
		return err
	}
	fmt.Printf("Exported OpenAPI 3.1 contract to %s (%d bytes)\n", absOut, len(yamlBytes))
	return nil
}

// runBench executes a concurrent stateless multi-replica HTTP load benchmark against live platformd target(s).
func runBench(args []string) error {
	fsFlags := flag.NewFlagSet("bench", flag.ContinueOnError)
	targetsRaw := fsFlags.String("targets", "http://127.0.0.1:8080", "Comma-separated replica base URLs")
	concurrency := fsFlags.Int("concurrency", 16, "Concurrent worker goroutines")
	requests := fsFlags.Int("requests", 200, "Total HTTP requests across mixed workload")
	tenant := fsFlags.String("tenant", "demo", "Tenant code for authenticated API calls")
	username := fsFlags.String("username", "admin", "Username for authenticated API calls")
	password := fsFlags.String("password", "admin", "Password for authenticated API calls")
	asJSON := fsFlags.Bool("json", false, "Output structured JSON report")
	if err := fsFlags.Parse(args); err != nil {
		return err
	}

	var targets []string
	for _, raw := range strings.Split(*targetsRaw, ",") {
		t := strings.TrimRight(strings.TrimSpace(raw), "/")
		if t != "" {
			targets = append(targets, t)
		}
	}
	if len(targets) == 0 {
		return errors.New("at least one target URL is required")
	}
	if *concurrency < 1 {
		*concurrency = 1
	}
	if *requests < 1 {
		*requests = 1
	}

	client := &http.Client{
		Timeout: 15 * time.Second,
		Transport: &http.Transport{
			MaxIdleConns:        *concurrency * 2,
			MaxIdleConnsPerHost: *concurrency * 2,
			IdleConnTimeout:     60 * time.Second,
		},
	}

	// Authenticate once on Target #1 and verify token works across ALL stateless replicas!
	loginPayload, _ := json.Marshal(map[string]string{
		"tenantCode": *tenant,
		"username":   *username,
		"password":   *password,
	})
	resp, err := client.Post(targets[0]+"/api/v1/auth/login", "application/json", bytes.NewReader(loginPayload))
	if err != nil {
		return fmt.Errorf("login on %s failed: %w", targets[0], err)
	}
	loginBody, _ := io.ReadAll(resp.Body)
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("login on %s returned HTTP %d: %s", targets[0], resp.StatusCode, string(loginBody))
	}
	var loginOut struct {
		AccessToken string `json:"accessToken"`
	}
	if err := json.Unmarshal(loginBody, &loginOut); err != nil || loginOut.AccessToken == "" {
		return fmt.Errorf("parse accessToken failed: %s", string(loginBody))
	}

	endpoints := []string{
		"/readyz",
		"/api/v1/system/ha-status",
		"/api/v1/incidents",
		"/api/v1/cmdb/topology",
		"/api/v1/cmdb/impact/3210?maxHops=5",
		"/api/v1/reports",
		"/api/v1/changes",
		"/api/v1/catalog/items",
	}

	latenciesMS := make([]float64, *requests)
	var errCount int64
	var okCount int64
	replicaHits := make(map[string]int64)
	var replicaMu sync.Mutex

	jobs := make(chan int, *requests)
	for i := 0; i < *requests; i++ {
		jobs <- i
	}
	close(jobs)

	startAll := time.Now()
	var wg sync.WaitGroup
	for w := 0; w < *concurrency; w++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for idx := range jobs {
				base := targets[idx%len(targets)]
				ep := endpoints[idx%len(endpoints)]
				req, reqErr := http.NewRequest(http.MethodGet, base+ep, nil)
				if reqErr != nil {
					atomic.AddInt64(&errCount, 1)
					continue
				}
				req.Header.Set("Authorization", "Bearer "+loginOut.AccessToken)

				t0 := time.Now()
				r, doErr := client.Do(req)
				latMS := float64(time.Since(t0).Microseconds()) / 1000.0
				latenciesMS[idx] = latMS
				if doErr != nil {
					atomic.AddInt64(&errCount, 1)
					continue
				}
				_, _ = io.Copy(io.Discard, r.Body)
				_ = r.Body.Close()

				if r.StatusCode >= 200 && r.StatusCode < 300 {
					atomic.AddInt64(&okCount, 1)
				} else {
					atomic.AddInt64(&errCount, 1)
				}
				rep := r.Header.Get("X-OpsPlatform-Replica")
				if rep == "" {
					rep = base
				}
				replicaMu.Lock()
				replicaHits[rep]++
				replicaMu.Unlock()
			}
		}()
	}
	wg.Wait()
	elapsedSec := time.Since(startAll).Seconds()
	if elapsedSec <= 0 {
		elapsedSec = 0.001
	}

	sorted := append([]float64(nil), latenciesMS...)
	sort.Float64s(sorted)
	pct := func(p float64) float64 {
		if len(sorted) == 0 {
			return 0
		}
		i := int(math.Ceil(p*float64(len(sorted)))) - 1
		if i < 0 {
			i = 0
		}
		if i >= len(sorted) {
			i = len(sorted) - 1
		}
		return math.Round(sorted[i]*100) / 100
	}

	report := map[string]any{
		"version":       Version,
		"targets":       targets,
		"replicaCount":  len(targets),
		"concurrency":   *concurrency,
		"totalRequests": *requests,
		"succeeded":     okCount,
		"failed":        errCount,
		"errorRatePct":  math.Round(float64(errCount)*10000.0/float64(*requests)) / 100.0,
		"elapsedSec":    math.Round(elapsedSec*1000) / 1000,
		"qps":           math.Round(float64(okCount)/elapsedSec*10) / 10,
		"p50Ms":         pct(0.50),
		"p95Ms":         pct(0.95),
		"p99Ms":         pct(0.99),
		"replicaHits":   replicaHits,
	}

	if *asJSON {
		enc := json.NewEncoder(os.Stdout)
		enc.SetIndent("", "  ")
		_ = enc.Encode(report)
	} else {
		fmt.Printf("[BENCH] OpsPlatform %s Stateless HA Load Test\n", Version)
		fmt.Printf("  Targets (%d) : %s\n", len(targets), strings.Join(targets, ", "))
		fmt.Printf("  Workload    : %d requests @ %d concurrency (%.3fs)\n", *requests, *concurrency, report["elapsedSec"])
		fmt.Printf("  Throughput  : %.1f QPS | OK=%d ERR=%d (%.2f%%)\n", report["qps"], okCount, errCount, report["errorRatePct"])
		fmt.Printf("  Latency     : P50=%.2fms | P95=%.2fms | P99=%.2fms\n", report["p50Ms"], report["p95Ms"], report["p99Ms"])
		fmt.Printf("  Replicas    : %v\n", replicaHits)
	}

	if errCount > 0 {
		return fmt.Errorf("benchmark completed with %d failed request(s)", errCount)
	}
	return nil
}
