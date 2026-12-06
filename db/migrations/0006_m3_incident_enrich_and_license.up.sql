-- OpsPlatform M3 Enhancement Migration:
-- 1. Enrich itsm_incident with BMC Helix-style customer, classification, sentiment, resolution & major incident columns
-- 2. Add sys_license table for Super Admin cryptographic application license management (engineer seats + expiry)
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

ALTER TABLE itsm_incident ADD COLUMN customer_name VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE itsm_incident ADD COLUMN customer_email VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE itsm_incident ADD COLUMN customer_phone VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE itsm_incident ADD COLUMN incident_type VARCHAR(64) NOT NULL DEFAULT 'USER_SERVICE_RESTORATION';
ALTER TABLE itsm_incident ADD COLUMN reported_source VARCHAR(64) NOT NULL DEFAULT 'PORTAL';
ALTER TABLE itsm_incident ADD COLUMN sentiment VARCHAR(32) NOT NULL DEFAULT 'NEUTRAL';
ALTER TABLE itsm_incident ADD COLUMN resolution_note TEXT NOT NULL DEFAULT '';
ALTER TABLE itsm_incident ADD COLUMN major_incident INTEGER NOT NULL DEFAULT 0;

CREATE TABLE sys_license (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    license_key TEXT NOT NULL,
    customer_org VARCHAR(128) NOT NULL,
    edition VARCHAR(64) NOT NULL,
    max_engineers INTEGER NOT NULL,
    issued_at_utc TIMESTAMP NOT NULL,
    expires_at_utc TIMESTAMP NOT NULL,
    status VARCHAR(32) NOT NULL,
    issued_by VARCHAR(128) NOT NULL,
    sales_contact VARCHAR(255) NOT NULL,
    notes TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sys_license_tenant_status ON sys_license (tenant_id, status, expires_at_utc);
