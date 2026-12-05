package metadata

import "time"

// I18nText represents mandatory bilingual metadata (zh-CN and en-US).
type I18nText struct {
	ZhCN string `json:"zh-CN"`
	EnUS string `json:"en-US"`
}

// FieldSpec defines a system or custom entity field in a Bundle manifest.
type FieldSpec struct {
	Name      string   `json:"name"`
	Type      string   `json:"type"`
	Label     I18nText `json:"label"`
	Required  bool     `json:"required,omitempty"`
	Indexed   bool     `json:"indexed,omitempty"`
	TargetRef string   `json:"targetRef,omitempty"`
}

// ProgressiveViews declares desktop and mobile rendering strategies.
type ProgressiveViews struct {
	Desktop string `json:"desktop"`
	Mobile  string `json:"mobile"`
}

// EntitySpec defines a declarative business entity owned by a Bundle.
type EntitySpec struct {
	Key              string           `json:"key"`
	Ref              string           `json:"ref"`
	DisplayName      I18nText         `json:"displayName"`
	Description      I18nText         `json:"description"`
	StorageMode      string           `json:"storageMode"`
	SystemFields     []FieldSpec      `json:"systemFields"`
	CustomFields     []FieldSpec      `json:"customFields,omitempty"`
	ProgressiveViews ProgressiveViews `json:"progressiveViews"`
}

// BundleManifest mirrors schemas/v1/bundle-manifest.schema.json.
type BundleManifest struct {
	SchemaVersion string       `json:"schemaVersion"`
	ID            string       `json:"id"`
	Version       string       `json:"version"`
	Category      string       `json:"category"`
	License       string       `json:"license"`
	DisplayName   I18nText     `json:"displayName"`
	Description   I18nText     `json:"description"`
	Dependencies  []string     `json:"dependencies,omitempty"`
	Capabilities  []string     `json:"capabilities,omitempty"`
	Entities      []EntitySpec `json:"entities"`
}

// LoadedBundle pairs a parsed BundleManifest with its validation result and checksum.
type LoadedBundle struct {
	Manifest    BundleManifest `json:"manifest"`
	SourcePath  string         `json:"sourcePath"`
	Checksum    string         `json:"checksum"`
	SchemaValid bool           `json:"schemaValid"`
	LintErrors  []string       `json:"lintErrors"`
	LoadedAtUTC time.Time      `json:"loadedAtUtc"`
}
