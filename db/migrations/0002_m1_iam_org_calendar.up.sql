-- OpsPlatform M1 Migration: Multi-Tenant IAM, Org/SupportGroup/Site Timezone,
-- China Work Calendar with Makeup Workdays, and 5-Layer Zero-Trust ScopeWeaver Tables
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE core_tenant (
    id BIGINT PRIMARY KEY,
    code VARCHAR(64) NOT NULL,
    name_json TEXT NOT NULL,
    default_timezone VARCHAR(64) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_tenant_code ON core_tenant (code);

CREATE TABLE core_site (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    name_json TEXT NOT NULL,
    region_code VARCHAR(64) NOT NULL,
    timezone VARCHAR(64) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_site_tenant_region ON core_site (tenant_id, region_code);

CREATE TABLE core_org_unit (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    parent_id BIGINT NOT NULL,
    org_path VARCHAR(512) NOT NULL,
    code VARCHAR(64) NOT NULL,
    name_json TEXT NOT NULL,
    site_id BIGINT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_org_unit_tenant_path ON core_org_unit (tenant_id, org_path);

CREATE TABLE core_work_schedule (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    name_json TEXT NOT NULL,
    timezone VARCHAR(64) NOT NULL,
    weekly_shifts_json TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_work_schedule_tenant_code ON core_work_schedule (tenant_id, code);

CREATE TABLE core_schedule_override (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    schedule_id BIGINT NOT NULL,
    override_date VARCHAR(10) NOT NULL,
    override_type VARCHAR(32) NOT NULL,
    shifts_json TEXT NOT NULL,
    reason_json TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_schedule_override_sched_date ON core_schedule_override (tenant_id, schedule_id, override_date);

CREATE TABLE core_support_group (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    org_unit_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    name_json TEXT NOT NULL,
    site_id BIGINT NOT NULL,
    schedule_id BIGINT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_core_support_group_tenant ON core_support_group (tenant_id, org_unit_id);

CREATE TABLE iam_user (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    username VARCHAR(128) NOT NULL,
    email VARCHAR(255) NOT NULL,
    display_name_json TEXT NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    org_unit_id BIGINT NOT NULL,
    site_id BIGINT NOT NULL,
    preferred_timezone VARCHAR(64) NOT NULL,
    preferred_locale VARCHAR(16) NOT NULL,
    oidc_subject VARCHAR(255) NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_iam_user_tenant_username ON iam_user (tenant_id, username);

CREATE TABLE iam_support_group_member (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    support_group_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    member_role VARCHAR(32) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_iam_sg_member_tenant_user ON iam_support_group_member (tenant_id, user_id);

CREATE TABLE iam_role_binding (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    subject_type VARCHAR(32) NOT NULL,
    subject_id BIGINT NOT NULL,
    role_code VARCHAR(64) NOT NULL,
    scope_type VARCHAR(64) NOT NULL,
    scope_value VARCHAR(512) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_iam_role_binding_subject ON iam_role_binding (tenant_id, subject_type, subject_id);

CREATE TABLE iam_oidc_provider (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    display_name_json TEXT NOT NULL,
    issuer_url VARCHAR(512) NOT NULL,
    client_id VARCHAR(255) NOT NULL,
    redirect_url VARCHAR(512) NOT NULL,
    scopes VARCHAR(255) NOT NULL,
    enabled INTEGER NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_iam_oidc_provider_tenant ON iam_oidc_provider (tenant_id, code);

CREATE TABLE ticket_participant (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    entity_ref VARCHAR(128) NOT NULL,
    record_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    participation_role VARCHAR(32) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_ticket_participant_lookup ON ticket_participant (tenant_id, entity_ref, user_id, record_id);

CREATE TABLE iam_scope_demo_record (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    record_no VARCHAR(64) NOT NULL,
    title_json TEXT NOT NULL,
    state VARCHAR(32) NOT NULL,
    org_path VARCHAR(512) NOT NULL,
    support_group_id BIGINT NOT NULL,
    site_region VARCHAR(64) NOT NULL,
    cmdb_class_path VARCHAR(512) NOT NULL,
    cmdb_ci_id BIGINT NOT NULL,
    owner_phone VARCHAR(64) NOT NULL,
    internal_cost VARCHAR(64) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_scope_demo_tenant_org ON iam_scope_demo_record (tenant_id, org_path);
CREATE INDEX idx_scope_demo_tenant_sg ON iam_scope_demo_record (tenant_id, support_group_id);
CREATE INDEX idx_scope_demo_tenant_region ON iam_scope_demo_record (tenant_id, site_region);
CREATE INDEX idx_scope_demo_tenant_cmdb ON iam_scope_demo_record (tenant_id, cmdb_class_path);
CREATE INDEX idx_scope_demo_tenant_ci ON iam_scope_demo_record (tenant_id, cmdb_ci_id);
