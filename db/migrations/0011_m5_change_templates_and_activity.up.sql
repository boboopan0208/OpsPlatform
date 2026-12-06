-- OpsPlatform M5 Change Enhancement Migration (0011):
-- 1. Enrich chg_request with BMC Helix Change fields (impact, urgency, priority, reason, location, customer, service, coordinator)
-- 2. Add chg_template table supporting Personal (PERSONAL) & Public (PUBLIC) reusable change templates
-- 3. Add chg_activity table for full change audit trail & operator work notes (aligned with Incident Detail)
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

ALTER TABLE chg_request ADD COLUMN impact VARCHAR(32) NOT NULL DEFAULT '3-Moderate';
ALTER TABLE chg_request ADD COLUMN urgency VARCHAR(32) NOT NULL DEFAULT '3-Medium';
ALTER TABLE chg_request ADD COLUMN priority VARCHAR(16) NOT NULL DEFAULT 'P3';
ALTER TABLE chg_request ADD COLUMN change_reason VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE chg_request ADD COLUMN location_company VARCHAR(128) NOT NULL DEFAULT 'Apex Global';
ALTER TABLE chg_request ADD COLUMN location_site VARCHAR(128) NOT NULL DEFAULT 'CN-East / Shanghai';
ALTER TABLE chg_request ADD COLUMN customer_name VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE chg_request ADD COLUMN service_name VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE chg_request ADD COLUMN coordinator_group VARCHAR(128) NOT NULL DEFAULT 'IT Change Advisory Board';
ALTER TABLE chg_request ADD COLUMN template_id BIGINT NOT NULL DEFAULT 0;

CREATE TABLE chg_template (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    name VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    scope VARCHAR(24) NOT NULL DEFAULT 'PUBLIC',
    owner_user_id BIGINT NOT NULL,
    owner_name VARCHAR(128) NOT NULL,
    category VARCHAR(24) NOT NULL DEFAULT 'NORMAL',
    summary_template VARCHAR(256) NOT NULL,
    description_template TEXT NOT NULL,
    impact VARCHAR(32) NOT NULL DEFAULT '3-Moderate',
    urgency VARCHAR(32) NOT NULL DEFAULT '3-Medium',
    priority VARCHAR(16) NOT NULL DEFAULT 'P3',
    change_reason VARCHAR(128) NOT NULL DEFAULT '',
    location_company VARCHAR(128) NOT NULL DEFAULT 'Apex Global',
    location_site VARCHAR(128) NOT NULL DEFAULT 'CN-East / Shanghai',
    service_name VARCHAR(128) NOT NULL DEFAULT '',
    coordinator_group VARCHAR(128) NOT NULL DEFAULT 'IT Change Advisory Board',
    implementation_plan TEXT NOT NULL,
    rollback_plan TEXT NOT NULL,
    default_ci_ids_json TEXT NOT NULL DEFAULT '[]',
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_chg_template_tenant_scope ON chg_template (tenant_id, scope, owner_user_id);

CREATE TABLE chg_activity (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    change_id BIGINT NOT NULL,
    actor_name VARCHAR(128) NOT NULL,
    activity_type VARCHAR(32) NOT NULL DEFAULT 'NOTE',
    visibility VARCHAR(16) NOT NULL DEFAULT 'PUBLIC',
    content TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_chg_activity_change ON chg_activity (tenant_id, change_id, created_at_utc);
