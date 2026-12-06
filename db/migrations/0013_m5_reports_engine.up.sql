-- OpsPlatform M5 Reports Engine Migration (0013):
-- Persistent editable preset & custom report definitions across all platform modules
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE core_report_definition (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    module_key VARCHAR(32) NOT NULL,
    name_json TEXT NOT NULL,
    description_json TEXT NOT NULL,
    chart_type VARCHAR(32) NOT NULL,
    group_by_field VARCHAR(64) NOT NULL,
    metric_type VARCHAR(32) NOT NULL,
    filters_json TEXT NOT NULL,
    is_preset INTEGER NOT NULL,
    created_by VARCHAR(128) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_report_tenant_mod ON core_report_definition (tenant_id, module_key);
