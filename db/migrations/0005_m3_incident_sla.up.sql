-- OpsPlatform M3 Migration: Incident State Machine, Activity Collaboration,
-- Event-Driven Zero-Polling SLA Runtime Tracker (timer_version O(1) invalidation)
-- and sys_delay_trigger (FOR UPDATE SKIP LOCKED)
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE itsm_incident (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    ticket_no VARCHAR(64) NOT NULL,
    bundle_id VARCHAR(128) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    state VARCHAR(32) NOT NULL,
    priority VARCHAR(16) NOT NULL,
    requester_user_id BIGINT NOT NULL,
    assignee_user_id BIGINT NOT NULL,
    support_group_id BIGINT NOT NULL,
    org_path VARCHAR(512) NOT NULL,
    site_region VARCHAR(64) NOT NULL,
    primary_ci_id BIGINT NOT NULL,
    schedule_id BIGINT NOT NULL,
    custom_fields_json TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL,
    resolved_at_utc TIMESTAMP
);

CREATE INDEX idx_itsm_incident_tenant_state ON itsm_incident (tenant_id, state, priority);
CREATE INDEX idx_itsm_incident_tenant_no ON itsm_incident (tenant_id, ticket_no);
CREATE INDEX idx_itsm_incident_tenant_ci ON itsm_incident (tenant_id, primary_ci_id);

CREATE TABLE itsm_incident_activity (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    incident_id BIGINT NOT NULL,
    actor_id VARCHAR(128) NOT NULL,
    actor_name VARCHAR(128) NOT NULL,
    activity_type VARCHAR(32) NOT NULL,
    visibility VARCHAR(16) NOT NULL,
    content TEXT NOT NULL,
    meta_json TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_itsm_activity_incident ON itsm_incident_activity (tenant_id, incident_id, created_at_utc);

CREATE TABLE sla_policy (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    name_json TEXT NOT NULL,
    match_expr VARCHAR(512) NOT NULL,
    response_minutes BIGINT NOT NULL,
    resolve_minutes BIGINT NOT NULL,
    warn_percent INTEGER NOT NULL,
    schedule_id BIGINT NOT NULL,
    priority_order INTEGER NOT NULL,
    enabled INTEGER NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sla_policy_tenant_order ON sla_policy (tenant_id, priority_order);

CREATE TABLE sla_runtime_tracker (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    entity_ref VARCHAR(128) NOT NULL,
    record_id BIGINT NOT NULL,
    policy_id BIGINT NOT NULL,
    metric_type VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    timer_version BIGINT NOT NULL,
    target_seconds BIGINT NOT NULL,
    elapsed_work_seconds BIGINT NOT NULL,
    last_state_change_utc TIMESTAMP NOT NULL,
    warn_at_utc TIMESTAMP,
    breach_at_utc TIMESTAMP,
    completed_at_utc TIMESTAMP,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sla_tracker_record ON sla_runtime_tracker (tenant_id, entity_ref, record_id);

CREATE TABLE sys_delay_trigger (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    tracker_id BIGINT NOT NULL,
    entity_ref VARCHAR(128) NOT NULL,
    record_id BIGINT NOT NULL,
    trigger_type VARCHAR(32) NOT NULL,
    timer_version BIGINT NOT NULL,
    fire_at_utc TIMESTAMP NOT NULL,
    status VARCHAR(32) NOT NULL,
    fired_at_utc TIMESTAMP,
    payload_json TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_delay_trigger_due ON sys_delay_trigger (status, fire_at_utc);
CREATE INDEX idx_delay_trigger_tracker ON sys_delay_trigger (tenant_id, tracker_id, timer_version);
