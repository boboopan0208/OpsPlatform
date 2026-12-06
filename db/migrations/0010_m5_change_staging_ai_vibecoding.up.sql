-- OpsPlatform M5 Migration (0010):
-- 1. Change Management (Standard/Normal/Emergency configurable workflows + transactional CMDB CI attribute staging)
-- 2. Pure-Go Embedded AI Gateway & Zero-Privilege MCP L2 HITL Approvals
-- 3. Five-Gate Vibecoding Declarative Low-Code Sessions
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE chg_category_policy (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    category VARCHAR(24) NOT NULL,
    display_name_json TEXT NOT NULL,
    description_json TEXT NOT NULL,
    workflow_key VARCHAR(128) NOT NULL,
    auto_approve INTEGER NOT NULL DEFAULT 0,
    require_cab INTEGER NOT NULL DEFAULT 1,
    default_risk_level VARCHAR(16) NOT NULL DEFAULT 'MEDIUM',
    lead_time_hours INTEGER NOT NULL DEFAULT 24,
    updated_by VARCHAR(128) NOT NULL DEFAULT 'system',
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE UNIQUE INDEX idx_chg_cat_policy_tenant ON chg_category_policy (tenant_id, category);

CREATE TABLE chg_request (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    change_no VARCHAR(64) NOT NULL,
    title VARCHAR(256) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(24) NOT NULL,
    state VARCHAR(32) NOT NULL,
    risk_level VARCHAR(16) NOT NULL,
    blast_radius_count INTEGER NOT NULL DEFAULT 0,
    conflict_count INTEGER NOT NULL DEFAULT 0,
    planned_start_utc TIMESTAMP NOT NULL,
    planned_end_utc TIMESTAMP NOT NULL,
    implementation_plan TEXT NOT NULL,
    rollback_plan TEXT NOT NULL,
    requester_user_id BIGINT NOT NULL,
    requester_name VARCHAR(128) NOT NULL,
    assignee_user_id BIGINT NOT NULL DEFAULT 0,
    workflow_key VARCHAR(128) NOT NULL,
    workflow_instance_id BIGINT NOT NULL DEFAULT 0,
    cmdb_committed INTEGER NOT NULL DEFAULT 0,
    cmdb_committed_at_utc TIMESTAMP,
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE UNIQUE INDEX idx_chg_req_no ON chg_request (tenant_id, change_no);
CREATE INDEX idx_chg_req_window ON chg_request (tenant_id, state, planned_start_utc, planned_end_utc);

-- Transactional Staging Table for CI Attribute Modifications inside a Change Request:
-- Modified CI attributes NEVER write directly to cmdb_ci_instance; they are staged here
-- and atomically committed to production CMDB ONLY when the Change completes successfully.
CREATE TABLE chg_ci_attr_staging (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    change_id BIGINT NOT NULL,
    ci_id BIGINT NOT NULL,
    ci_code VARCHAR(128) NOT NULL,
    ci_name_json TEXT NOT NULL,
    before_snapshot_json TEXT NOT NULL,
    staged_patch_json TEXT NOT NULL,
    diff_json TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'STAGED',
    staged_by VARCHAR(128) NOT NULL,
    staged_at_utc TIMESTAMP NOT NULL,
    committed_at_utc TIMESTAMP
);

CREATE UNIQUE INDEX idx_chg_ci_staging_uniq ON chg_ci_attr_staging (tenant_id, change_id, ci_id);
CREATE INDEX idx_chg_ci_staging_ci ON chg_ci_attr_staging (tenant_id, ci_id, status);

CREATE TABLE ai_gateway_config (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    provider_mode VARCHAR(32) NOT NULL DEFAULT 'LOCAL_GROUNDED',
    fast_model VARCHAR(128) NOT NULL DEFAULT 'ops-fast-local',
    reasoning_model VARCHAR(128) NOT NULL DEFAULT 'ops-reasoning-local',
    coding_model VARCHAR(128) NOT NULL DEFAULT 'ops-coding-local',
    api_base_url VARCHAR(512) NOT NULL DEFAULT '',
    api_key_masked VARCHAR(256) NOT NULL DEFAULT '',
    pii_redaction_enabled INTEGER NOT NULL DEFAULT 1,
    updated_by VARCHAR(128) NOT NULL DEFAULT 'system',
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE UNIQUE INDEX idx_ai_gw_cfg_tenant ON ai_gateway_config (tenant_id);

CREATE TABLE ai_mcp_approval (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    tool_name VARCHAR(128) NOT NULL,
    risk_tier VARCHAR(24) NOT NULL,
    caller_user_id BIGINT NOT NULL,
    caller_name VARCHAR(128) NOT NULL,
    permission_envelope_json TEXT NOT NULL,
    args_json TEXT NOT NULL,
    status VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    result_json TEXT NOT NULL DEFAULT '{}',
    decided_by VARCHAR(128) NOT NULL DEFAULT '',
    created_at_utc TIMESTAMP NOT NULL,
    decided_at_utc TIMESTAMP
);

CREATE INDEX idx_ai_mcp_approval_tenant ON ai_mcp_approval (tenant_id, status, created_at_utc);

CREATE TABLE vibe_generation_session (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    prompt TEXT NOT NULL,
    target_bundle_id VARCHAR(128) NOT NULL,
    status VARCHAR(32) NOT NULL,
    healing_rounds INTEGER NOT NULL DEFAULT 0,
    gates_json TEXT NOT NULL,
    generated_bundle_json TEXT NOT NULL,
    diff_summary_json TEXT NOT NULL,
    published_at_utc TIMESTAMP,
    created_by VARCHAR(128) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_vibe_session_tenant ON vibe_generation_session (tenant_id, created_at_utc);
