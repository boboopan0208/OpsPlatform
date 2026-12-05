-- OpsPlatform M0 Kernel Initialization (ANSI SQL Subset)
-- Compatible with PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, and SQLite

CREATE TABLE sys_bundle_registry (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    bundle_id VARCHAR(128) NOT NULL,
    bundle_version VARCHAR(32) NOT NULL,
    display_name_json TEXT NOT NULL,
    checksum VARCHAR(128) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sys_bundle_registry_tenant ON sys_bundle_registry (tenant_id, bundle_id);

CREATE TABLE sys_audit_log (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    actor_id VARCHAR(128) NOT NULL,
    action VARCHAR(128) NOT NULL,
    resource_ref VARCHAR(255) NOT NULL,
    payload_json TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sys_audit_log_tenant_created ON sys_audit_log (tenant_id, created_at_utc);

CREATE TABLE sys_health_probe (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    node_id VARCHAR(128) NOT NULL,
    dialect VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    latency_ms BIGINT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sys_health_probe_tenant_created ON sys_health_probe (tenant_id, created_at_utc);
