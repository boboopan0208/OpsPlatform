-- Rollback OpsPlatform Migration 0015

DROP INDEX idx_sys_notify_log_tenant;
DROP TABLE sys_notify_log;
DROP INDEX idx_sys_notify_tpl_tenant;
DROP TABLE sys_notify_template;
DROP INDEX idx_sys_notify_ch_tenant;
DROP TABLE sys_notify_channel;
DROP INDEX idx_sys_dir_log_tenant;
DROP TABLE sys_directory_sync_log;
DROP INDEX idx_sys_dir_cfg_tenant;
DROP TABLE sys_directory_config;
DROP TABLE sys_platform_flag;
