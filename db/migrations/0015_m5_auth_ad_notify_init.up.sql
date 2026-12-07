-- OpsPlatform M5 Auth Password Init Flag, Active Directory (AD/AAD) & Notification Engine Migration (0015)
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE sys_platform_flag (
    flag_key VARCHAR(128) PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    flag_value VARCHAR(256) NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE TABLE sys_directory_config (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    name VARCHAR(128) NOT NULL,
    directory_type VARCHAR(32) NOT NULL,
    enabled INTEGER NOT NULL,
    server_url VARCHAR(512) NOT NULL,
    tenant_domain VARCHAR(256) NOT NULL,
    bind_identity VARCHAR(256) NOT NULL,
    secret_masked VARCHAR(128) NOT NULL,
    secret_value TEXT NOT NULL,
    base_dn VARCHAR(512) NOT NULL,
    use_tls INTEGER NOT NULL,
    sync_scope_json TEXT NOT NULL,
    attribute_mapping_json TEXT NOT NULL,
    sync_frequency VARCHAR(32) NOT NULL,
    cron_expr VARCHAR(64) NOT NULL,
    default_role_code VARCHAR(64) NOT NULL,
    last_sync_at_utc VARCHAR(64) NOT NULL,
    last_sync_status VARCHAR(32) NOT NULL,
    last_sync_summary TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sys_dir_cfg_tenant ON sys_directory_config (tenant_id, directory_type);

CREATE TABLE sys_directory_sync_log (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    config_id BIGINT NOT NULL,
    directory_name VARCHAR(128) NOT NULL,
    directory_type VARCHAR(32) NOT NULL,
    trigger_mode VARCHAR(32) NOT NULL,
    status VARCHAR(32) NOT NULL,
    scanned_count INTEGER NOT NULL,
    created_count INTEGER NOT NULL,
    updated_count INTEGER NOT NULL,
    disabled_count INTEGER NOT NULL,
    duration_ms INTEGER NOT NULL,
    detail_msg TEXT NOT NULL,
    executed_by VARCHAR(128) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sys_dir_log_tenant ON sys_directory_sync_log (tenant_id, created_at_utc);

CREATE TABLE sys_notify_channel (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    name VARCHAR(128) NOT NULL,
    channel_type VARCHAR(32) NOT NULL,
    provider_preset VARCHAR(64) NOT NULL,
    enabled INTEGER NOT NULL,
    is_default INTEGER NOT NULL,
    config_json TEXT NOT NULL,
    secret_masked VARCHAR(128) NOT NULL,
    secret_value TEXT NOT NULL,
    rate_limit_per_min INTEGER NOT NULL,
    retry_count INTEGER NOT NULL,
    description TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sys_notify_ch_tenant ON sys_notify_channel (tenant_id, channel_type);

CREATE TABLE sys_notify_template (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    name VARCHAR(128) NOT NULL,
    event_key VARCHAR(64) NOT NULL,
    channel_type VARCHAR(32) NOT NULL,
    subject_tpl VARCHAR(512) NOT NULL,
    body_tpl TEXT NOT NULL,
    msg_format VARCHAR(32) NOT NULL,
    enabled INTEGER NOT NULL,
    is_preset INTEGER NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sys_notify_tpl_tenant ON sys_notify_template (tenant_id, event_key);

CREATE TABLE sys_notify_log (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    channel_id BIGINT NOT NULL,
    channel_name VARCHAR(128) NOT NULL,
    channel_type VARCHAR(32) NOT NULL,
    template_code VARCHAR(64) NOT NULL,
    recipient VARCHAR(256) NOT NULL,
    subject VARCHAR(512) NOT NULL,
    status VARCHAR(32) NOT NULL,
    error_msg TEXT NOT NULL,
    latency_ms INTEGER NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_sys_notify_log_tenant ON sys_notify_log (tenant_id, created_at_utc);
