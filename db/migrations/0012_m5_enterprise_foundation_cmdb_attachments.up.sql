-- OpsPlatform M5 Enterprise Foundation Upgrade Migration (0012):
-- 1. Multi-layer Org Hierarchy: core_company, iam_role, and company/site/user enrichment
-- 2. Universal Attachments: core_attachment (max 5 files, <20MB per file)
-- 3. CMDB CI Detail, Activity Stream, Cross-Module Links & People Links
-- 4. Universal Module-to-Workflow Binding + Incident workflow_instance_id
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE core_company (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    name_json TEXT NOT NULL,
    company_type VARCHAR(32) NOT NULL,
    default_timezone VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_company_tenant_code ON core_company (tenant_id, code);

CREATE TABLE iam_role (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    role_code VARCHAR(64) NOT NULL,
    name_json TEXT NOT NULL,
    description_json TEXT NOT NULL,
    permissions_json TEXT NOT NULL,
    is_system INTEGER NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_iam_role_tenant_code ON iam_role (tenant_id, role_code);

ALTER TABLE core_site ADD COLUMN company_id BIGINT NOT NULL DEFAULT 0;
ALTER TABLE core_site ADD COLUMN site_group VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE core_org_unit ADD COLUMN company_id BIGINT NOT NULL DEFAULT 0;
ALTER TABLE iam_user ADD COLUMN company_id BIGINT NOT NULL DEFAULT 0;
ALTER TABLE iam_user ADD COLUMN job_title VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE iam_user ADD COLUMN phone VARCHAR(64) NOT NULL DEFAULT '';

CREATE TABLE core_attachment (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    entity_type VARCHAR(32) NOT NULL,
    record_id VARCHAR(64) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    content_type VARCHAR(128) NOT NULL,
    size_bytes BIGINT NOT NULL,
    storage_path VARCHAR(512) NOT NULL,
    uploaded_by BIGINT NOT NULL,
    uploaded_by_name VARCHAR(128) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_attachment_record ON core_attachment (tenant_id, entity_type, record_id);

ALTER TABLE cmdb_ci_instance ADD COLUMN company_name VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE cmdb_ci_instance ADD COLUMN site_name VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE cmdb_ci_instance ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE cmdb_ci_instance ADD COLUMN impact VARCHAR(64) NOT NULL DEFAULT '3-Moderate/Limited';
ALTER TABLE cmdb_ci_instance ADD COLUMN urgency VARCHAR(64) NOT NULL DEFAULT '3-Medium';
ALTER TABLE cmdb_ci_instance ADD COLUMN product_category VARCHAR(255) NOT NULL DEFAULT '';
ALTER TABLE cmdb_ci_instance ADD COLUMN tag_number VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE cmdb_ci_instance ADD COLUMN serial_number VARCHAR(128) NOT NULL DEFAULT '';
ALTER TABLE cmdb_ci_instance ADD COLUMN manufacturer VARCHAR(128) NOT NULL DEFAULT '';

CREATE TABLE cmdb_ci_activity (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    ci_id BIGINT NOT NULL,
    activity_type VARCHAR(32) NOT NULL,
    content TEXT NOT NULL,
    author_user_id BIGINT NOT NULL,
    author_name VARCHAR(128) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_cmdb_ci_activity_ci ON cmdb_ci_activity (tenant_id, ci_id, created_at_utc);

CREATE TABLE cmdb_ci_record_link (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    ci_id BIGINT NOT NULL,
    target_type VARCHAR(32) NOT NULL,
    target_id VARCHAR(64) NOT NULL,
    target_no VARCHAR(64) NOT NULL,
    target_title VARCHAR(255) NOT NULL,
    relation_type VARCHAR(64) NOT NULL,
    created_by VARCHAR(128) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_cmdb_ci_record_link_ci ON cmdb_ci_record_link (tenant_id, ci_id);

CREATE TABLE cmdb_ci_person_link (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    ci_id BIGINT NOT NULL,
    person_type VARCHAR(32) NOT NULL,
    target_id BIGINT NOT NULL,
    target_name VARCHAR(128) NOT NULL,
    role_label VARCHAR(64) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_cmdb_ci_person_link_ci ON cmdb_ci_person_link (tenant_id, ci_id);

CREATE TABLE core_module_workflow_binding (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    module_key VARCHAR(64) NOT NULL,
    sub_key VARCHAR(64) NOT NULL,
    workflow_key VARCHAR(128) NOT NULL,
    auto_launch INTEGER NOT NULL,
    updated_by VARCHAR(128) NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_mod_wf_binding ON core_module_workflow_binding (tenant_id, module_key, sub_key);

ALTER TABLE itsm_incident ADD COLUMN workflow_instance_id BIGINT NOT NULL DEFAULT 0;
