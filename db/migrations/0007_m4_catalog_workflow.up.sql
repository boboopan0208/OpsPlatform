-- OpsPlatform M4 Migration: DWPC Service Catalog, Dynamic Questionnaire Requests,
-- and Dual-Layer Hybrid 7-Node DAG Workflow Engine (5 Mandatory Tables)
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE srv_catalog_item (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    bundle_id VARCHAR(128) NOT NULL,
    category VARCHAR(64) NOT NULL,
    icon_key VARCHAR(64) NOT NULL,
    name_json TEXT NOT NULL,
    description_json TEXT NOT NULL,
    questionnaire_json TEXT NOT NULL,
    workflow_key VARCHAR(128) NOT NULL,
    default_priority VARCHAR(16) NOT NULL,
    sla_hint_json TEXT NOT NULL,
    spawn_incident INTEGER NOT NULL DEFAULT 1,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_srv_catalog_tenant_cat ON srv_catalog_item (tenant_id, category, enabled);

CREATE TABLE srv_request (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    request_no VARCHAR(64) NOT NULL,
    catalog_item_id BIGINT NOT NULL,
    requester_user_id BIGINT NOT NULL,
    requester_name VARCHAR(128) NOT NULL,
    title VARCHAR(255) NOT NULL,
    state VARCHAR(32) NOT NULL,
    priority VARCHAR(16) NOT NULL,
    primary_ci_id BIGINT NOT NULL,
    answers_json TEXT NOT NULL,
    incident_id BIGINT NOT NULL DEFAULT 0,
    workflow_instance_id BIGINT NOT NULL DEFAULT 0,
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_srv_request_tenant_state ON srv_request (tenant_id, state, created_at_utc);

-- 5 Mandatory Workflow Persistence Tables (Immutable Definitions + Token Concurrency + Tasks + Step Logs)

CREATE TABLE wf_definition (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    def_key VARCHAR(128) NOT NULL,
    version INTEGER NOT NULL,
    name_json TEXT NOT NULL,
    description_json TEXT NOT NULL,
    bundle_id VARCHAR(128) NOT NULL,
    dag_json TEXT NOT NULL,
    ui_layout_json TEXT NOT NULL,
    status VARCHAR(32) NOT NULL,
    is_immutable INTEGER NOT NULL DEFAULT 1,
    created_by VARCHAR(128) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_wf_def_tenant_key_ver ON wf_definition (tenant_id, def_key, version);

CREATE TABLE wf_instance (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    instance_no VARCHAR(64) NOT NULL,
    definition_id BIGINT NOT NULL,
    def_key VARCHAR(128) NOT NULL,
    def_version INTEGER NOT NULL,
    entity_ref VARCHAR(128) NOT NULL,
    record_id BIGINT NOT NULL,
    title VARCHAR(255) NOT NULL,
    state VARCHAR(32) NOT NULL,
    context_json TEXT NOT NULL,
    initiator_user_id BIGINT NOT NULL,
    initiator_name VARCHAR(128) NOT NULL,
    started_at_utc TIMESTAMP NOT NULL,
    completed_at_utc TIMESTAMP,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_wf_inst_tenant_state ON wf_instance (tenant_id, state, started_at_utc);

CREATE TABLE wf_token (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    instance_id BIGINT NOT NULL,
    node_id VARCHAR(128) NOT NULL,
    status VARCHAR(32) NOT NULL,
    row_version BIGINT NOT NULL DEFAULT 1,
    branch_key VARCHAR(128) NOT NULL,
    payload_json TEXT NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_wf_token_inst_node ON wf_token (tenant_id, instance_id, node_id, status);

CREATE TABLE wf_user_task (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    instance_id BIGINT NOT NULL,
    token_id BIGINT NOT NULL,
    node_id VARCHAR(128) NOT NULL,
    node_type VARCHAR(32) NOT NULL,
    title VARCHAR(255) NOT NULL,
    assignee_user_id BIGINT NOT NULL,
    assignee_name VARCHAR(128) NOT NULL,
    approval_mode VARCHAR(32) NOT NULL,
    quorum_percent INTEGER NOT NULL DEFAULT 100,
    status VARCHAR(32) NOT NULL,
    decision VARCHAR(32) NOT NULL,
    comment TEXT NOT NULL,
    parent_task_id BIGINT NOT NULL DEFAULT 0,
    due_at_utc TIMESTAMP,
    created_at_utc TIMESTAMP NOT NULL,
    completed_at_utc TIMESTAMP
);

CREATE INDEX idx_wf_task_tenant_assignee ON wf_user_task (tenant_id, assignee_user_id, status);
CREATE INDEX idx_wf_task_inst_node ON wf_user_task (tenant_id, instance_id, node_id, status);

CREATE TABLE wf_step_log (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    instance_id BIGINT NOT NULL,
    node_id VARCHAR(128) NOT NULL,
    node_type VARCHAR(32) NOT NULL,
    action VARCHAR(64) NOT NULL,
    actor_name VARCHAR(128) NOT NULL,
    detail_json TEXT NOT NULL,
    duration_ms BIGINT NOT NULL DEFAULT 0,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_wf_step_log_inst ON wf_step_log (tenant_id, instance_id, created_at_utc);
