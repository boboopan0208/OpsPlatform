package metadata

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io/fs"
	"path"
	"sort"
	"strings"
	"time"

	"github.com/santhosh-tekuri/jsonschema/v6"
)

const bundleManifestSchemaFile = "bundle-manifest.schema.json"

// Linter validates declarative Bundle manifests against bundle-manifest.schema.json
// plus cross-bundle semantic invariants.
type Linter struct {
	schema *jsonschema.Schema
}

// NewLinter compiles bundle-manifest.schema.json from schemasFS.
// schemasFS may contain either "bundle-manifest.schema.json" directly or under "v1/".
func NewLinter(schemasFS fs.FS) (*Linter, error) {
	raw, err := readSchemaFile(schemasFS, bundleManifestSchemaFile)
	if err != nil {
		return nil, err
	}

	doc, err := jsonschema.UnmarshalJSON(bytes.NewReader(raw))
	if err != nil {
		return nil, fmt.Errorf("parse bundle manifest JSON schema: %w", err)
	}

	c := jsonschema.NewCompiler()
	const schemaURL = "https://opsplatform.local/schemas/v1/bundle-manifest.schema.json"
	if err := c.AddResource(schemaURL, doc); err != nil {
		return nil, fmt.Errorf("register bundle manifest schema: %w", err)
	}

	compiled, err := c.Compile(schemaURL)
	if err != nil {
		return nil, fmt.Errorf("compile bundle manifest schema: %w", err)
	}
	return &Linter{schema: compiled}, nil
}

func readSchemaFile(schemasFS fs.FS, name string) ([]byte, error) {
	candidates := []string{name, path.Join("v1", name)}
	for _, candidate := range candidates {
		data, err := fs.ReadFile(schemasFS, candidate)
		if err == nil {
			return data, nil
		}
	}
	return nil, fmt.Errorf("schema file %q not found in schemas FS", name)
}

// LoadAndLint discovers all */bundle.json files in bundlesFS, validates each against
// the JSON Schema Draft 2020-12 contract, and verifies cross-bundle references.
func (l *Linter) LoadAndLint(bundlesFS fs.FS) ([]LoadedBundle, error) {
	var manifestPaths []string
	err := fs.WalkDir(bundlesFS, ".", func(p string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !d.IsDir() && path.Base(p) == "bundle.json" {
			manifestPaths = append(manifestPaths, p)
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("walk bundles filesystem: %w", err)
	}
	sort.Strings(manifestPaths)

	now := time.Now().UTC().Truncate(time.Second)
	loaded := make([]LoadedBundle, 0, len(manifestPaths))
	byID := make(map[string]int, len(manifestPaths))

	for _, mp := range manifestPaths {
		raw, err := fs.ReadFile(bundlesFS, mp)
		if err != nil {
			return nil, fmt.Errorf("read %s: %w", mp, err)
		}

		sum := sha256.Sum256(raw)
		lb := LoadedBundle{
			SourcePath:  mp,
			Checksum:    hex.EncodeToString(sum[:]),
			SchemaValid: true,
			LintErrors:  []string{},
			LoadedAtUTC: now,
		}

		var manifest BundleManifest
		if err := json.Unmarshal(raw, &manifest); err != nil {
			lb.SchemaValid = false
			lb.LintErrors = append(lb.LintErrors, fmt.Sprintf("invalid JSON syntax: %v", err))
			loaded = append(loaded, lb)
			continue
		}
		lb.Manifest = manifest

		doc, err := jsonschema.UnmarshalJSON(bytes.NewReader(raw))
		if err != nil {
			lb.SchemaValid = false
			lb.LintErrors = append(lb.LintErrors, fmt.Sprintf("JSON decode error: %v", err))
		} else if err := l.schema.Validate(doc); err != nil {
			lb.SchemaValid = false
			lb.LintErrors = append(lb.LintErrors, err.Error())
		}

		// Semantic rule 1: entity ref prefix must match bundle id
		for _, ent := range manifest.Entities {
			wantRef := manifest.ID + ":" + ent.Key
			if ent.Ref != wantRef {
				lb.SchemaValid = false
				lb.LintErrors = append(lb.LintErrors, fmt.Sprintf("entity %q ref %q must equal %q", ent.Key, ent.Ref, wantRef))
			}
		}

		// Semantic rule 2: duplicate bundle id detection
		if prevIdx, exists := byID[manifest.ID]; exists {
			lb.SchemaValid = false
			lb.LintErrors = append(lb.LintErrors, fmt.Sprintf("duplicate bundle id %q (already loaded from %s)", manifest.ID, loaded[prevIdx].SourcePath))
		} else if manifest.ID != "" {
			byID[manifest.ID] = len(loaded)
		}

		loaded = append(loaded, lb)
	}

	// Semantic rule 3: cross-bundle dependency existence check
	for i := range loaded {
		for _, dep := range loaded[i].Manifest.Dependencies {
			if _, ok := byID[dep]; !ok {
				loaded[i].SchemaValid = false
				loaded[i].LintErrors = append(loaded[i].LintErrors, fmt.Sprintf("unresolved bundle dependency %q", dep))
			}
		}
		for _, ent := range loaded[i].Manifest.Entities {
			for _, f := range append(append([]FieldSpec{}, ent.SystemFields...), ent.CustomFields...) {
				if f.TargetRef != "" {
					parts := strings.SplitN(f.TargetRef, ":", 2)
					if len(parts) == 2 {
						if _, ok := byID[parts[0]]; !ok {
							loaded[i].SchemaValid = false
							loaded[i].LintErrors = append(loaded[i].LintErrors, fmt.Sprintf("field %q references unknown bundle %q", f.Name, parts[0]))
						}
					}
				}
			}
		}
	}

	sort.Slice(loaded, func(i, j int) bool {
		return loaded[i].Manifest.ID < loaded[j].Manifest.ID
	})
	return loaded, nil
}
