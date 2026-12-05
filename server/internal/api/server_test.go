package api_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"

	"ops-platform/server/internal/api"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

func setupTestServer(t *testing.T) (*api.Server, func()) {
	t.Helper()

	dbPath := filepath.Join(t.TempDir(), "api_test.db")
	scoped, err := dialect.OpenScopedDB(dialect.Config{
		Dialect: string(dialect.DialectSQLite),
		DSN:     dbPath,
		Mode:    "embedded-sqlite",
	})
	if err != nil {
		t.Fatalf("OpenScopedDB failed: %v", err)
	}

	migrationsDir := filepath.Join("..", "..", "..", "db", "migrations")
	mig := dialect.NewMigrator(scoped, os.DirFS(migrationsDir))
	if _, err := mig.Up(context.Background()); err != nil {
		_ = scoped.Close()
		t.Fatalf("migrate up failed: %v", err)
	}

	schemasDir := filepath.Join("..", "..", "..", "schemas", "v1")
	bundlesDir := filepath.Join("..", "..", "..", "bundles")
	linter, err := metadata.NewLinter(os.DirFS(schemasDir))
	if err != nil {
		_ = scoped.Close()
		t.Fatalf("NewLinter failed: %v", err)
	}
	bundles, err := linter.LoadAndLint(os.DirFS(bundlesDir))
	if err != nil {
		_ = scoped.Close()
		t.Fatalf("LoadAndLint failed: %v", err)
	}

	mockWebFS := fstest.MapFS{
		"index.html":           &fstest.MapFile{Data: []byte("<!doctype html><html><body>OpsPlatform</body></html>")},
		"manifest.webmanifest": &fstest.MapFile{Data: []byte(`{"name":"OpsPlatform"}`)},
	}

	srv := api.NewServer("v0.1.0-alpha", scoped, bundles, mockWebFS)
	return srv, func() { _ = scoped.Close() }
}

func TestSystemHealthAndBundlesEndpoints(t *testing.T) {
	srv, cleanup := setupTestServer(t)
	defer cleanup()

	// 1. GET /api/v1/system/health
	req := httptest.NewRequest(http.MethodGet, "/api/v1/system/health", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/system/health status = %d, body = %s", rec.Code, rec.Body.String())
	}

	var health api.HealthResponseBody
	if err := json.Unmarshal(rec.Body.Bytes(), &health); err != nil {
		t.Fatalf("decode health JSON: %v", err)
	}
	if health.Status != "ok" || health.Version != "v0.1.0-alpha" {
		t.Fatalf("unexpected health status/version: %+v", health)
	}
	if health.Database.Dialect != "sqlite" || health.Database.Status != "up" {
		t.Fatalf("unexpected database health: %+v", health.Database)
	}
	if len(health.Bundles) != 3 {
		t.Fatalf("expected 3 bundles in health response, got %d", len(health.Bundles))
	}

	// 2. GET /api/v1/system/bundles
	reqB := httptest.NewRequest(http.MethodGet, "/api/v1/system/bundles", nil)
	recB := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recB, reqB)

	if recB.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/system/bundles status = %d, body = %s", recB.Code, recB.Body.String())
	}
	var bundlesResp api.BundlesResponseBody
	if err := json.Unmarshal(recB.Body.Bytes(), &bundlesResp); err != nil {
		t.Fatalf("decode bundles JSON: %v", err)
	}
	if !bundlesResp.AllValid || bundlesResp.Total != 3 {
		t.Fatalf("expected 3 valid bundles, got total=%d allValid=%v", bundlesResp.Total, bundlesResp.AllValid)
	}

	// 3. GET /api/v1/docs & ExportOpenAPIYAML
	reqDocs := httptest.NewRequest(http.MethodGet, "/api/v1/docs", nil)
	recDocs := httptest.NewRecorder()
	srv.Handler().ServeHTTP(recDocs, reqDocs)
	if recDocs.Code != http.StatusOK {
		t.Fatalf("GET /api/v1/docs status = %d", recDocs.Code)
	}

	yamlBytes, err := srv.ExportOpenAPIYAML()
	if err != nil {
		t.Fatalf("ExportOpenAPIYAML failed: %v", err)
	}
	yamlText := string(yamlBytes)
	if !strings.Contains(yamlText, "openapi: 3.1") || !strings.Contains(yamlText, "/api/v1/system/health") {
		t.Fatalf("exported OpenAPI YAML missing expected fields:\n%s", yamlText)
	}

	// 4. Static index.html and manifest.webmanifest
	for _, p := range []string{"/", "/manifest.webmanifest", "/workbench/demo"} {
		r := httptest.NewRequest(http.MethodGet, p, nil)
		w := httptest.NewRecorder()
		srv.Handler().ServeHTTP(w, r)
		if w.Code != http.StatusOK {
			t.Fatalf("GET %s status = %d, want 200", p, w.Code)
		}
	}
}
