-- OpsPlatform M2 Enhancement: Configurable CI Class Icon Key
-- Compatible with PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, and SQLite 3.35+

ALTER TABLE cmdb_class_meta ADD COLUMN icon_key VARCHAR(64) NOT NULL DEFAULT 'server';
