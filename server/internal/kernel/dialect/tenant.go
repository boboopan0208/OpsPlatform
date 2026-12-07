package dialect

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sync"
	"time"

	sq "github.com/Masterminds/squirrel"
	"github.com/jmoiron/sqlx"
)

type tenantContextKey struct{}

// ErrMissingTenantContext is returned whenever a tenant-scoped database operation
// is invoked without a valid TenantContext (L0 Zero-Trust hard isolation).
var ErrMissingTenantContext = errors.New("missing or invalid tenant context")

// TenantContext carries mandatory L0 isolation metadata across every kernel call.
type TenantContext struct {
	TenantID int64
	ActorID  string
	Locale   string
}

// WithTenantContext binds a TenantContext into ctx.
func WithTenantContext(ctx context.Context, tc TenantContext) context.Context {
	return context.WithValue(ctx, tenantContextKey{}, tc)
}

// TenantFromContext extracts and validates the TenantContext from ctx.
func TenantFromContext(ctx context.Context) (TenantContext, error) {
	tc, ok := ctx.Value(tenantContextKey{}).(TenantContext)
	if !ok || tc.TenantID <= 0 {
		return TenantContext{}, ErrMissingTenantContext
	}
	if tc.ActorID == "" {
		tc.ActorID = "system"
	}
	if tc.Locale == "" {
		tc.Locale = "zh-CN"
	}
	return tc, nil
}

// IDGenerator produces monotonic distributed BIGINT IDs (Snowflake variant)
// without relying on database AUTO_INCREMENT or SERIAL locks.
type IDGenerator struct {
	mu       sync.Mutex
	nodeID   int64
	lastMS   int64
	sequence int64
}

const customEpochMS int64 = 1735689600000 // 2025-01-01T00:00:00Z

// NewIDGenerator creates a monotonic BIGINT ID generator for a node (0..1023).
func NewIDGenerator(nodeID int64) *IDGenerator {
	return &IDGenerator{nodeID: nodeID & 0x3FF}
}

// NextID returns a strictly increasing positive int64 identifier.
func (g *IDGenerator) NextID() int64 {
	g.mu.Lock()
	defer g.mu.Unlock()

	now := time.Now().UTC().UnixMilli()
	if now < g.lastMS {
		now = g.lastMS
	}
	if now == g.lastMS {
		g.sequence = (g.sequence + 1) & 0xFFF
		if g.sequence == 0 {
			for now <= g.lastMS {
				now = time.Now().UTC().UnixMilli()
			}
		}
	} else {
		g.sequence = 0
	}
	g.lastMS = now

	ts := now - customEpochMS
	if ts < 0 {
		ts = now
	}
	return (ts << 22) | (g.nodeID << 12) | g.sequence
}

// ScopedDB hides the raw *sql.DB behind a dialect-aware, tenant-enforced facade.
type ScopedDB struct {
	db      *sqlx.DB
	dialect Dialect
	mode    string
	idGen   *IDGenerator
}

// Dialect returns the active database Dialect.
func (s *ScopedDB) Dialect() Dialect { return s.dialect }

// Mode returns "embedded-sqlite" or "external".
func (s *ScopedDB) Mode() string { return s.mode }

// Close closes the underlying connection pool.
func (s *ScopedDB) Close() error { return s.db.Close() }

// NextID generates a distributed monotonic BIGINT primary key.
func (s *ScopedDB) NextID() int64 { return s.idGen.NextID() }

// NodeID returns the 10-bit Snowflake node ID assigned to this stateless replica.
func (s *ScopedDB) NodeID() int64 { return s.idGen.nodeID }

// PoolStats returns live connection pool metrics for HA observability.
func (s *ScopedDB) PoolStats() sql.DBStats { return s.db.Stats() }

// Builder returns a Squirrel StatementBuilder configured with the active Dialect placeholders.
func (s *ScopedDB) Builder() sq.StatementBuilderType {
	return sq.StatementBuilder.PlaceholderFormat(s.dialect.PlaceholderFormat())
}

// Ping verifies database connectivity and returns the measured latency.
func (s *ScopedDB) Ping(ctx context.Context) (time.Duration, error) {
	start := time.Now()
	if err := s.db.PingContext(ctx); err != nil {
		return 0, err
	}
	return time.Since(start), nil
}

// BundleRegistryRecord mirrors a row in sys_bundle_registry.
type BundleRegistryRecord struct {
	ID              int64     `db:"id"`
	TenantID        int64     `db:"tenant_id"`
	BundleID        string    `db:"bundle_id"`
	BundleVersion   string    `db:"bundle_version"`
	DisplayNameJSON string    `db:"display_name_json"`
	Checksum        string    `db:"checksum"`
	Status          string    `db:"status"`
	CreatedAtUTC    time.Time `db:"created_at_utc"`
	UpdatedAtUTC    time.Time `db:"updated_at_utc"`
}

// UpsertBundleRecord inserts or updates a bundle registry record strictly scoped to TenantContext.
func (s *ScopedDB) UpsertBundleRecord(ctx context.Context, bundleID, version, displayNameJSON, checksum, status string) error {
	tc, err := TenantFromContext(ctx)
	if err != nil {
		return err
	}

	now := time.Now().UTC().Truncate(time.Second)

	selSQL, selArgs, err := s.Builder().
		Select("id").
		From("sys_bundle_registry").
		Where(sq.Eq{"tenant_id": tc.TenantID, "bundle_id": bundleID}).
		Limit(1).
		ToSql()
	if err != nil {
		return err
	}

	var existingID int64
	getErr := s.db.GetContext(ctx, &existingID, selSQL, selArgs...)
	if getErr == nil && existingID > 0 {
		updSQL, updArgs, err := s.Builder().
			Update("sys_bundle_registry").
			Set("bundle_version", version).
			Set("display_name_json", displayNameJSON).
			Set("checksum", checksum).
			Set("status", status).
			Set("updated_at_utc", now).
			Where(sq.Eq{"id": existingID, "tenant_id": tc.TenantID}).
			ToSql()
		if err != nil {
			return err
		}
		_, err = s.db.ExecContext(ctx, updSQL, updArgs...)
		return err
	}

	insSQL, insArgs, err := s.Builder().
		Insert("sys_bundle_registry").
		Columns("id", "tenant_id", "bundle_id", "bundle_version", "display_name_json", "checksum", "status", "created_at_utc", "updated_at_utc").
		Values(s.NextID(), tc.TenantID, bundleID, version, displayNameJSON, checksum, status, now, now).
		ToSql()
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, insSQL, insArgs...)
	return err
}

// ListBundleRecords lists registered bundles strictly for the TenantContext in ctx.
func (s *ScopedDB) ListBundleRecords(ctx context.Context) ([]BundleRegistryRecord, error) {
	tc, err := TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}

	query, args, err := s.Builder().
		Select("id", "tenant_id", "bundle_id", "bundle_version", "display_name_json", "checksum", "status", "created_at_utc", "updated_at_utc").
		From("sys_bundle_registry").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("bundle_id ASC").
		ToSql()
	if err != nil {
		return nil, err
	}

	var rows []BundleRegistryRecord
	if err := s.db.SelectContext(ctx, &rows, query, args...); err != nil {
		return nil, fmt.Errorf("list bundle records: %w", err)
	}
	return rows, nil
}

// RecordHealthProbe appends a health probe observation under TenantContext.
func (s *ScopedDB) RecordHealthProbe(ctx context.Context, nodeID, status string, latencyMS int64) error {
	tc, err := TenantFromContext(ctx)
	if err != nil {
		return err
	}

	now := time.Now().UTC().Truncate(time.Second)
	query, args, err := s.Builder().
		Insert("sys_health_probe").
		Columns("id", "tenant_id", "node_id", "dialect", "status", "latency_ms", "created_at_utc").
		Values(s.NextID(), tc.TenantID, nodeID, string(s.dialect.Name()), status, latencyMS, now).
		ToSql()
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, query, args...)
	return err
}

// AppendAuditLog writes a tenant-scoped kernel audit event.
func (s *ScopedDB) AppendAuditLog(ctx context.Context, action, resourceRef, payloadJSON string) error {
	tc, err := TenantFromContext(ctx)
	if err != nil {
		return err
	}

	now := time.Now().UTC().Truncate(time.Second)
	query, args, err := s.Builder().
		Insert("sys_audit_log").
		Columns("id", "tenant_id", "actor_id", "action", "resource_ref", "payload_json", "created_at_utc").
		Values(s.NextID(), tc.TenantID, tc.ActorID, action, resourceRef, payloadJSON, now).
		ToSql()
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, query, args...)
	return err
}

// TableExists checks whether a given table currently exists in the connected database.
func (s *ScopedDB) TableExists(ctx context.Context, tableName string) (bool, error) {
	var count int
	var query string
	switch s.dialect.Name() {
	case DialectSQLite:
		query = "SELECT COUNT(1) FROM sqlite_master WHERE type = 'table' AND name = ?"
	case DialectPostgres:
		query = "SELECT COUNT(1) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1"
	case DialectMySQL:
		query = "SELECT COUNT(1) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?"
	default:
		return false, fmt.Errorf("unsupported dialect %s", s.dialect.Name())
	}
	if err := s.db.GetContext(ctx, &count, query, tableName); err != nil {
		return false, err
	}
	return count > 0, nil
}
