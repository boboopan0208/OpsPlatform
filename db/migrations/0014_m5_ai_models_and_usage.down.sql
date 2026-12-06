-- Rollback OpsPlatform Migration 0014

DROP INDEX idx_ai_usage_tenant_wf;
DROP INDEX idx_ai_usage_tenant_user;
DROP INDEX idx_ai_usage_tenant_model;
DROP INDEX idx_ai_usage_tenant_time;
DROP TABLE ai_token_usage_log;
DROP INDEX idx_ai_model_cfg_tenant;
DROP TABLE ai_model_config;
