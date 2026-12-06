-- OpsPlatform M4 Enhancement Migration (0008):
-- 1. Enrich srv_catalog_item with DWP shelf section, role visibility, SLA policy binding & trigger mode
-- 2. Enrich srv_request with auto-enriched requester profile, category, IT assignee/group, resolution & metadata
-- 3. Add srv_request_activity table for IT Engineer <-> End User collaboration (PUBLIC vs INTERNAL)
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

ALTER TABLE srv_catalog_item ADD COLUMN section_group VARCHAR(64) NOT NULL DEFAULT 'FAVORITE';
ALTER TABLE srv_catalog_item ADD COLUMN visibility_scope VARCHAR(64) NOT NULL DEFAULT 'ALL_USERS';
ALTER TABLE srv_catalog_item ADD COLUMN visible_roles_json TEXT NOT NULL DEFAULT '["REQUESTER","OPS_ENGINEER","TENANT_ADMIN","SUPER_ADMIN"]';
ALTER TABLE srv_catalog_item ADD COLUMN sla_policy_code VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE srv_catalog_item ADD COLUMN trigger_target_type VARCHAR(64) NOT NULL DEFAULT 'WORKFLOW_AND_INCIDENT';
ALTER TABLE srv_catalog_item ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 100;

ALTER TABLE srv_request ADD COLUMN requester_email VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE srv_request ADD COLUMN requester_phone VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE srv_request ADD COLUMN requester_org_path VARCHAR(256) NOT NULL DEFAULT '';
ALTER TABLE srv_request ADD COLUMN requester_site_region VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE srv_request ADD COLUMN category VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE srv_request ADD COLUMN assignee_user_id BIGINT NOT NULL DEFAULT 0;
ALTER TABLE srv_request ADD COLUMN support_group_id BIGINT NOT NULL DEFAULT 0;
ALTER TABLE srv_request ADD COLUMN resolution_note TEXT NOT NULL DEFAULT '';
ALTER TABLE srv_request ADD COLUMN enriched_meta_json TEXT NOT NULL DEFAULT '{}';

CREATE TABLE srv_request_activity (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    request_id BIGINT NOT NULL,
    actor_id VARCHAR(128) NOT NULL,
    actor_name VARCHAR(128) NOT NULL,
    visibility VARCHAR(16) NOT NULL,
    content TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_srv_req_activity ON srv_request_activity (tenant_id, request_id, created_at_utc);
