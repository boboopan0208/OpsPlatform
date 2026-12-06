-- Rollback OpsPlatform M5 Migration (0010)

DROP TABLE IF EXISTS vibe_generation_session;
DROP TABLE IF EXISTS ai_mcp_approval;
DROP TABLE IF EXISTS ai_gateway_config;
DROP TABLE IF EXISTS chg_ci_attr_staging;
DROP TABLE IF EXISTS chg_request;
DROP TABLE IF EXISTS chg_category_policy;
