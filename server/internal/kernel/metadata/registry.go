package metadata

import (
	"fmt"
	"io/fs"
	"strings"
	"sync"
	"time"
)

// Registry is the runtime dynamic Bundle loader and metadata symbol cache.
// It supports zero-downtime hot-reloading after JSON Schema Draft 2020-12 & semantic validation.
type Registry struct {
	mu           sync.RWMutex
	linter       *Linter
	bundlesFS    fs.FS
	bundles      []LoadedBundle
	byID         map[string]LoadedBundle
	byEntityRef  map[string]EntitySpec
	reloadCount  int
	lastReloadAt time.Time
}

// NewRegistry builds a dynamic Bundle registry from initial bundles and optional hot-reload sources.
func NewRegistry(linter *Linter, bundlesFS fs.FS, initial []LoadedBundle) *Registry {
	r := &Registry{
		linter:      linter,
		bundlesFS:   bundlesFS,
		byID:        make(map[string]LoadedBundle),
		byEntityRef: make(map[string]EntitySpec),
	}
	r.applyLocked(initial)
	return r
}

func (r *Registry) applyLocked(items []LoadedBundle) {
	cp := make([]LoadedBundle, len(items))
	copy(cp, items)
	byID := make(map[string]LoadedBundle, len(cp))
	byRef := make(map[string]EntitySpec)
	for _, b := range cp {
		byID[b.Manifest.ID] = b
		for _, ent := range b.Manifest.Entities {
			byRef[ent.Ref] = ent
		}
	}
	r.bundles = cp
	r.byID = byID
	r.byEntityRef = byRef
	r.reloadCount++
	r.lastReloadAt = time.Now().UTC().Truncate(time.Second)
}

// List returns a snapshot of all currently loaded bundles.
func (r *Registry) List() []LoadedBundle {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]LoadedBundle, len(r.bundles))
	copy(out, r.bundles)
	return out
}

// Get returns a single loaded bundle by namespace ID.
func (r *Registry) Get(bundleID string) (LoadedBundle, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	b, ok := r.byID[strings.TrimSpace(bundleID)]
	return b, ok
}

// ResolveEntityRef looks up a cross-bundle entity reference like "cmdb.core:ci" or "itsm.incident:incident".
func (r *Registry) ResolveEntityRef(ref string) (EntitySpec, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	ent, ok := r.byEntityRef[strings.TrimSpace(ref)]
	return ent, ok
}

// Stats returns the hot-reload counter and last reload UTC timestamp.
func (r *Registry) Stats() (int, time.Time) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return r.reloadCount, r.lastReloadAt
}

// Reload re-reads and validates all bundles from the configured filesystem atomically.
// If any bundle fails schema validation, the previous known-good snapshot is preserved.
func (r *Registry) Reload() ([]LoadedBundle, error) {
	if r.linter == nil || r.bundlesFS == nil {
		return r.List(), nil
	}
	fresh, err := r.linter.LoadAndLint(r.bundlesFS)
	if err != nil {
		return nil, err
	}
	for _, b := range fresh {
		if !b.SchemaValid {
			return nil, fmt.Errorf("hot-reload rejected: bundle %s failed lint: %v", b.Manifest.ID, b.LintErrors)
		}
	}
	r.mu.Lock()
	r.applyLocked(fresh)
	r.mu.Unlock()
	return r.List(), nil
}
