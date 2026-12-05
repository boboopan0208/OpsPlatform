package dialect

import (
	"context"
	"fmt"
	"io/fs"
	"sort"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"
)

// Migration represents a versioned up/down SQL migration pair.
type Migration struct {
	Version string
	UpSQL   string
	DownSQL string
}

// Migrator executes ANSI SQL up/down migrations across all supported dialects.
type Migrator struct {
	scoped *ScopedDB
	fsys   fs.FS
}

// NewMigrator constructs a Migrator reading *.up.sql / *.down.sql from fsys.
func NewMigrator(scoped *ScopedDB, fsys fs.FS) *Migrator {
	return &Migrator{
		scoped: scoped,
		fsys:   fsys,
	}
}

func (m *Migrator) ensureTrackingTable(ctx context.Context) error {
	exists, err := m.scoped.TableExists(ctx, "schema_migrations")
	if err != nil {
		return fmt.Errorf("check schema_migrations table: %w", err)
	}
	if exists {
		return nil
	}
	const ddl = `CREATE TABLE schema_migrations (
		version VARCHAR(128) PRIMARY KEY,
		applied_at_utc TIMESTAMP NOT NULL
	)`
	if _, err := m.scoped.db.ExecContext(ctx, ddl); err != nil {
		return fmt.Errorf("create schema_migrations table: %w", err)
	}
	return nil
}

// Discover loads all migration pairs sorted ascending by version.
func (m *Migrator) Discover() ([]Migration, error) {
	entries, err := fs.ReadDir(m.fsys, ".")
	if err != nil {
		return nil, fmt.Errorf("read migrations directory: %w", err)
	}

	byVersion := make(map[string]*Migration)
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		switch {
		case strings.HasSuffix(name, ".up.sql"):
			version := strings.TrimSuffix(name, ".up.sql")
			data, err := fs.ReadFile(m.fsys, name)
			if err != nil {
				return nil, fmt.Errorf("read %s: %w", name, err)
			}
			mig := byVersion[version]
			if mig == nil {
				mig = &Migration{Version: version}
				byVersion[version] = mig
			}
			mig.UpSQL = string(data)
		case strings.HasSuffix(name, ".down.sql"):
			version := strings.TrimSuffix(name, ".down.sql")
			data, err := fs.ReadFile(m.fsys, name)
			if err != nil {
				return nil, fmt.Errorf("read %s: %w", name, err)
			}
			mig := byVersion[version]
			if mig == nil {
				mig = &Migration{Version: version}
				byVersion[version] = mig
			}
			mig.DownSQL = string(data)
		}
	}

	versions := make([]string, 0, len(byVersion))
	for v := range byVersion {
		versions = append(versions, v)
	}
	sort.Strings(versions)

	result := make([]Migration, 0, len(versions))
	for _, v := range versions {
		result = append(result, *byVersion[v])
	}
	return result, nil
}

// AppliedVersions returns currently applied migration versions in ascending order.
func (m *Migrator) AppliedVersions(ctx context.Context) ([]string, error) {
	if err := m.ensureTrackingTable(ctx); err != nil {
		return nil, err
	}
	var versions []string
	err := m.scoped.db.SelectContext(ctx, &versions, "SELECT version FROM schema_migrations ORDER BY version ASC")
	if err != nil {
		return nil, fmt.Errorf("query schema_migrations: %w", err)
	}
	return versions, nil
}

// Up applies all pending migrations in ascending order. Returns applied version names.
func (m *Migrator) Up(ctx context.Context) ([]string, error) {
	if err := m.ensureTrackingTable(ctx); err != nil {
		return nil, err
	}
	migs, err := m.Discover()
	if err != nil {
		return nil, err
	}
	appliedList, err := m.AppliedVersions(ctx)
	if err != nil {
		return nil, err
	}
	appliedSet := make(map[string]struct{}, len(appliedList))
	for _, v := range appliedList {
		appliedSet[v] = struct{}{}
	}

	var newlyApplied []string
	for _, mig := range migs {
		if _, ok := appliedSet[mig.Version]; ok {
			continue
		}
		if err := m.execStatements(ctx, mig.UpSQL); err != nil {
			return newlyApplied, fmt.Errorf("apply migration %s: %w", mig.Version, err)
		}
		insSQL, insArgs, err := m.scoped.Builder().
			Insert("schema_migrations").
			Columns("version", "applied_at_utc").
			Values(mig.Version, time.Now().UTC().Truncate(time.Second)).
			ToSql()
		if err != nil {
			return newlyApplied, err
		}
		if _, err := m.scoped.db.ExecContext(ctx, insSQL, insArgs...); err != nil {
			return newlyApplied, fmt.Errorf("record migration %s: %w", mig.Version, err)
		}
		newlyApplied = append(newlyApplied, mig.Version)
	}
	return newlyApplied, nil
}

// Down rolls back the last `steps` applied migrations (or all if steps <= 0).
func (m *Migrator) Down(ctx context.Context, steps int) ([]string, error) {
	if err := m.ensureTrackingTable(ctx); err != nil {
		return nil, err
	}
	migs, err := m.Discover()
	if err != nil {
		return nil, err
	}
	byVersion := make(map[string]Migration, len(migs))
	for _, mig := range migs {
		byVersion[mig.Version] = mig
	}

	appliedList, err := m.AppliedVersions(ctx)
	if err != nil {
		return nil, err
	}
	if len(appliedList) == 0 {
		return nil, nil
	}

	var rolledBack []string
	for i := len(appliedList) - 1; i >= 0; i-- {
		if steps > 0 && len(rolledBack) >= steps {
			break
		}
		v := appliedList[i]
		mig, ok := byVersion[v]
		if !ok {
			return rolledBack, fmt.Errorf("missing down migration file for version %s", v)
		}
		if err := m.execStatements(ctx, mig.DownSQL); err != nil {
			return rolledBack, fmt.Errorf("rollback migration %s: %w", v, err)
		}
		delSQL, delArgs, err := m.scoped.Builder().
			Delete("schema_migrations").
			Where(sq.Eq{"version": v}).
			ToSql()
		if err != nil {
			return rolledBack, err
		}
		if _, err := m.scoped.db.ExecContext(ctx, delSQL, delArgs...); err != nil {
			return rolledBack, fmt.Errorf("delete migration record %s: %w", v, err)
		}
		rolledBack = append(rolledBack, v)
	}
	return rolledBack, nil
}

func (m *Migrator) execStatements(ctx context.Context, script string) error {
	stmts := splitSQLStatements(script)
	for _, stmt := range stmts {
		if _, err := m.scoped.db.ExecContext(ctx, stmt); err != nil {
			return fmt.Errorf("exec %q: %w", truncateSQL(stmt), err)
		}
	}
	return nil
}

func splitSQLStatements(script string) []string {
	lines := strings.Split(script, "\n")
	var cleaned []string
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "--") {
			continue
		}
		cleaned = append(cleaned, line)
	}
	joined := strings.Join(cleaned, "\n")
	rawParts := strings.Split(joined, ";")
	var stmts []string
	for _, part := range rawParts {
		stmt := strings.TrimSpace(part)
		if stmt != "" {
			stmts = append(stmts, stmt)
		}
	}
	return stmts
}

func truncateSQL(s string) string {
	s = strings.Join(strings.Fields(s), " ")
	if len(s) > 80 {
		return s[:80] + "..."
	}
	return s
}
