-- Migration 0016: Universal Reusable Task Management, Global Field-Level Audit Trail, and Auto-Extensible Role Module Permission Matrix

CREATE TABLE IF NOT EXISTS sys_task (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    module_key VARCHAR(48) NOT NULL,
    record_id VARCHAR(64) NOT NULL,
    record_no VARCHAR(64) NOT NULL DEFAULT '',
    seq_no INT NOT NULL DEFAULT 1,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    assignee_user_id BIGINT NOT NULL DEFAULT 0,
    assignee_name VARCHAR(128) NOT NULL DEFAULT '',
    planned_start_utc VARCHAR(64) NOT NULL DEFAULT '',
    planned_end_utc VARCHAR(64) NOT NULL DEFAULT '',
    actual_completed_utc VARCHAR(64) NOT NULL DEFAULT '',
    created_by VARCHAR(128) NOT NULL DEFAULT '',
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sys_task_mod_rec ON sys_task (tenant_id, module_key, record_id, seq_no);

CREATE TABLE IF NOT EXISTS sys_field_audit_log (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    module_key VARCHAR(48) NOT NULL,
    record_id VARCHAR(64) NOT NULL,
    record_no VARCHAR(64) NOT NULL DEFAULT '',
    actor_user_id BIGINT NOT NULL DEFAULT 0,
    actor_name VARCHAR(128) NOT NULL DEFAULT '',
    action_type VARCHAR(32) NOT NULL DEFAULT 'UPDATE',
    field_key VARCHAR(64) NOT NULL DEFAULT '',
    field_label VARCHAR(128) NOT NULL DEFAULT '',
    old_value TEXT NOT NULL,
    new_value TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sys_field_audit_mod_rec ON sys_field_audit_log (tenant_id, module_key, record_id, created_at_utc);

CREATE TABLE IF NOT EXISTS iam_role_module_perm (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    role_code VARCHAR(64) NOT NULL,
    module_key VARCHAR(64) NOT NULL,
    can_view SMALLINT NOT NULL DEFAULT 1,
    can_create SMALLINT NOT NULL DEFAULT 0,
    can_edit SMALLINT NOT NULL DEFAULT 0,
    updated_by VARCHAR(128) NOT NULL DEFAULT '',
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_iam_role_mod_perm ON iam_role_module_perm (tenant_id, role_code, module_key);
