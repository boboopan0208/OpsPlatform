package dialect

import (
	"context"
	"errors"
	"fmt"
	"strings"
)

// ErrMissingTenantPredicate is returned when a tenant-scoped SQL query lacks a tenant_id guard.
var ErrMissingTenantPredicate = errors.New("SQL query rejected by L0 guard: missing tenant_id predicate")

// ValidateTenantSQL enforces that any tenant-scoped query references tenant_id.
func ValidateTenantSQL(query string) error {
	if !strings.Contains(strings.ToLower(query), "tenant_id") {
		return ErrMissingTenantPredicate
	}
	return nil
}

// SelectTenant executes a tenant-scoped SELECT into dest, enforcing L0 TenantContext & tenant_id predicate.
func (s *ScopedDB) SelectTenant(ctx context.Context, dest any, query string, args ...any) error {
	if _, err := TenantFromContext(ctx); err != nil {
		return err
	}
	if err := ValidateTenantSQL(query); err != nil {
		return err
	}
	return s.db.SelectContext(ctx, dest, query, args...)
}

// GetTenant executes a tenant-scoped single-row SELECT into dest, enforcing L0 TenantContext & tenant_id predicate.
func (s *ScopedDB) GetTenant(ctx context.Context, dest any, query string, args ...any) error {
	if _, err := TenantFromContext(ctx); err != nil {
		return err
	}
	if err := ValidateTenantSQL(query); err != nil {
		return err
	}
	return s.db.GetContext(ctx, dest, query, args...)
}

// ExecTenant executes a tenant-scoped INSERT/UPDATE/DELETE, enforcing L0 TenantContext & tenant_id predicate.
func (s *ScopedDB) ExecTenant(ctx context.Context, query string, args ...any) error {
	if _, err := TenantFromContext(ctx); err != nil {
		return err
	}
	if err := ValidateTenantSQL(query); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx, query, args...)
	return err
}

// RunRollbackSandbox runs tenant-scoped SQL probes inside a real database transaction and ALWAYS rolls back,
// guaranteeing zero dirty data (used by M5 Vibecoding Gate 4).
func (s *ScopedDB) RunRollbackSandbox(ctx context.Context, fn func(exec func(query string, args ...any) error) error) error {
	if _, err := TenantFromContext(ctx); err != nil {
		return err
	}
	tx, err := s.db.BeginTxx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	execFn := func(query string, args ...any) error {
		if err := ValidateTenantSQL(query); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, s.db.Rebind(query), args...)
		return err
	}
	if err := fn(execFn); err != nil {
		return err
	}
	return tx.Rollback()
}

// TenantRecord mirrors a row in core_tenant (used during authentication bootstrap & org overview).
type TenantRecord struct {
	ID              int64  `db:"id"`
	Code            string `db:"code"`
	NameJSON        string `db:"name_json"`
	DefaultTimezone string `db:"default_timezone"`
	Status          string `db:"status"`
}

// LookupTenantByCode resolves a tenant by its public code during login.
func (s *ScopedDB) LookupTenantByCode(ctx context.Context, code string) (*TenantRecord, error) {
	query, args, err := s.Builder().
		Select("id", "code", "name_json", "default_timezone", "status").
		From("core_tenant").
		Where("code = ?", strings.TrimSpace(code)).
		Limit(1).
		ToSql()
	if err != nil {
		return nil, err
	}
	var rec TenantRecord
	if err := s.db.GetContext(ctx, &rec, query, args...); err != nil {
		return nil, fmt.Errorf("lookup tenant %q: %w", code, err)
	}
	return &rec, nil
}

// LookupTenantByID fetches a tenant metadata record by primary key.
func (s *ScopedDB) LookupTenantByID(ctx context.Context, tenantID int64) (*TenantRecord, error) {
	query, args, err := s.Builder().
		Select("id", "code", "name_json", "default_timezone", "status").
		From("core_tenant").
		Where("id = ?", tenantID).
		Limit(1).
		ToSql()
	if err != nil {
		return nil, err
	}
	var rec TenantRecord
	if err := s.db.GetContext(ctx, &rec, query, args...); err != nil {
		return nil, fmt.Errorf("lookup tenant %d: %w", tenantID, err)
	}
	return &rec, nil
}

// UpsertTenant inserts a tenant if not present (used by bootstrap seeding).
func (s *ScopedDB) UpsertTenant(ctx context.Context, rec TenantRecord, createdAtUTC any) error {
	var count int
	q, args, err := s.Builder().Select("COUNT(1)").From("core_tenant").Where("id = ?", rec.ID).ToSql()
	if err != nil {
		return err
	}
	if err := s.db.GetContext(ctx, &count, q, args...); err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	ins, insArgs, err := s.Builder().
		Insert("core_tenant").
		Columns("id", "code", "name_json", "default_timezone", "status", "created_at_utc").
		Values(rec.ID, rec.Code, rec.NameJSON, rec.DefaultTimezone, rec.Status, createdAtUTC).
		ToSql()
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, ins, insArgs...)
	return err
}
