package metadata_test

import (
	"os"
	"path/filepath"
	"testing"
	"testing/fstest"

	"ops-platform/server/internal/kernel/metadata"
)

func TestSampleBundlesPassSchemaAndSemanticLint(t *testing.T) {
	schemasDir := filepath.Join("..", "..", "..", "..", "schemas", "v1")
	bundlesDir := filepath.Join("..", "..", "..", "..", "bundles")

	linter, err := metadata.NewLinter(os.DirFS(schemasDir))
	if err != nil {
		t.Fatalf("NewLinter failed: %v", err)
	}

	bundles, err := linter.LoadAndLint(os.DirFS(bundlesDir))
	if err != nil {
		t.Fatalf("LoadAndLint failed: %v", err)
	}

	if len(bundles) != 3 {
		t.Fatalf("expected 3 sample bundles, got %d", len(bundles))
	}

	wantIDs := []string{"cmdb.core", "itsm.change", "itsm.incident"}
	for i, b := range bundles {
		if b.Manifest.ID != wantIDs[i] {
			t.Errorf("bundle[%d].ID = %q, want %q", i, b.Manifest.ID, wantIDs[i])
		}
		if !b.SchemaValid {
			t.Errorf("bundle %s failed schema validation: %v", b.Manifest.ID, b.LintErrors)
		}
		if b.Checksum == "" {
			t.Errorf("bundle %s expected non-empty checksum", b.Manifest.ID)
		}
	}

	// Verify dynamic Registry lookup & hot-reload
	reg := metadata.NewRegistry(linter, os.DirFS(bundlesDir), bundles)
	if _, ok := reg.Get("itsm.incident"); !ok {
		t.Fatal("expected registry to contain itsm.incident")
	}
	ent, ok := reg.ResolveEntityRef("cmdb.core:ci")
	if !ok || ent.Key != "ci" {
		t.Fatalf("expected ResolveEntityRef(cmdb.core:ci), got ok=%v ent=%+v", ok, ent)
	}
	reloaded, err := reg.Reload()
	if err != nil || len(reloaded) != 3 {
		t.Fatalf("Registry.Reload failed: len=%d err=%v", len(reloaded), err)
	}
	cnt, ts := reg.Stats()
	if cnt != 2 || ts.IsZero() {
		t.Fatalf("expected reloadCount=2, got cnt=%d ts=%v", cnt, ts)
	}
}

func TestLinterRejectsInvalidLicenseAndMissingI18n(t *testing.T) {
	schemasDir := filepath.Join("..", "..", "..", "..", "schemas", "v1")
	linter, err := metadata.NewLinter(os.DirFS(schemasDir))
	if err != nil {
		t.Fatalf("NewLinter failed: %v", err)
	}

	badFS := fstest.MapFS{
		"bad.pkg/bundle.json": &fstest.MapFile{
			Data: []byte(`{
				"schemaVersion": "v1",
				"id": "bad.pkg",
				"version": "0.1.0",
				"category": "itsm",
				"license": "GPL-3.0",
				"displayName": { "zh-CN": "违规包" },
				"description": { "zh-CN": "测试", "en-US": "Test" },
				"dependencies": ["missing.dep"],
				"entities": [
					{
						"key": "item",
						"ref": "wrong.ns:item",
						"displayName": { "zh-CN": "条目", "en-US": "Item" },
						"description": { "zh-CN": "描述", "en-US": "Desc" },
						"storageMode": "HYBRID",
						"systemFields": [
							{ "name": "code", "type": "string", "label": { "zh-CN": "编码", "en-US": "Code" } }
						],
						"progressiveViews": { "desktop": "SPLIT_PANE_65_35", "mobile": "ACTION_CARD_STREAM" }
					}
				]
			}`),
		},
	}

	bundles, err := linter.LoadAndLint(badFS)
	if err != nil {
		t.Fatalf("LoadAndLint unexpected error: %v", err)
	}
	if len(bundles) != 1 {
		t.Fatalf("expected 1 bundle, got %d", len(bundles))
	}
	if bundles[0].SchemaValid {
		t.Fatal("expected invalid bundle to fail lint")
	}
	if len(bundles[0].LintErrors) < 3 {
		t.Fatalf("expected schema + entity ref + dependency errors, got %v", bundles[0].LintErrors)
	}
}
