package server

import (
	"embed"
	"io/fs"
)

//go:embed all:embedded/web
var embeddedWebFS embed.FS

//go:embed all:embedded/bundles
var embeddedBundlesFS embed.FS

//go:embed all:embedded/schemas
var embeddedSchemasFS embed.FS

//go:embed all:embedded/migrations
var embeddedMigrationsFS embed.FS

// EmbeddedWebFS returns the embedded frontend PWA dist filesystem.
func EmbeddedWebFS() (fs.FS, error) {
	return fs.Sub(embeddedWebFS, "embedded/web")
}

// EmbeddedBundlesFS returns the embedded sample bundles filesystem.
func EmbeddedBundlesFS() (fs.FS, error) {
	return fs.Sub(embeddedBundlesFS, "embedded/bundles")
}

// EmbeddedSchemasFS returns the embedded JSON schema filesystem.
func EmbeddedSchemasFS() (fs.FS, error) {
	return fs.Sub(embeddedSchemasFS, "embedded/schemas")
}

// EmbeddedMigrationsFS returns the embedded SQL migrations filesystem.
func EmbeddedMigrationsFS() (fs.FS, error) {
	return fs.Sub(embeddedMigrationsFS, "embedded/migrations")
}
