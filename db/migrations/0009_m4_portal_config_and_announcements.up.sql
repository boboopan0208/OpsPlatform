-- OpsPlatform M4 Portal Appearance & Scheduled Announcements Migration (0009)
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE portal_site_config (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    theme_preset VARCHAR(32) NOT NULL DEFAULT 'DEEP_NAVY',
    header_bg_color VARCHAR(32) NOT NULL DEFAULT '#0c233c',
    accent_color VARCHAR(32) NOT NULL DEFAULT '#2563eb',
    page_bg_color VARCHAR(32) NOT NULL DEFAULT '#f2f5f8',
    brand_title_json TEXT NOT NULL,
    brand_subtitle_json TEXT NOT NULL,
    logo_url TEXT NOT NULL DEFAULT '',
    search_placeholder_json TEXT NOT NULL,
    banner_slides_json TEXT NOT NULL,
    updated_by VARCHAR(128) NOT NULL DEFAULT 'system',
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE UNIQUE INDEX idx_portal_site_config_tenant ON portal_site_config (tenant_id);

CREATE TABLE portal_announcement (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    title_json TEXT NOT NULL,
    content_json TEXT NOT NULL,
    level VARCHAR(24) NOT NULL DEFAULT 'INFO',
    pinned INTEGER NOT NULL DEFAULT 0,
    start_date_utc TIMESTAMP NOT NULL,
    end_date_utc TIMESTAMP NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_by VARCHAR(128) NOT NULL DEFAULT 'admin',
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_portal_ann_tenant_window ON portal_announcement (tenant_id, enabled, start_date_utc, end_date_utc);
