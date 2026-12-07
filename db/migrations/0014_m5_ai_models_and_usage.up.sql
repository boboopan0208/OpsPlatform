-- OpsPlatform M5 AI Model Configuration & Token Usage Analytics Migration (0014):
-- Supports both LOCAL (Ollama/vLLM/SGLang) & PUBLIC (DeepSeek/Qwen/OpenAI/Gemini/Claude/Zhipu) models
-- plus granular per-user, per-workflow, per-model token consumption audit logs.
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE ai_model_config (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    name VARCHAR(128) NOT NULL,
    provider VARCHAR(64) NOT NULL,
    deployment_type VARCHAR(16) NOT NULL,
    model_id VARCHAR(128) NOT NULL,
    tier VARCHAR(32) NOT NULL,
    base_url VARCHAR(512) NOT NULL,
    api_key_masked VARCHAR(128) NOT NULL,
    api_key_secret TEXT NOT NULL,
    max_tokens INTEGER NOT NULL,
    temperature DOUBLE PRECISION NOT NULL,
    timeout_ms INTEGER NOT NULL,
    input_price_per_1k DOUBLE PRECISION NOT NULL,
    output_price_per_1k DOUBLE PRECISION NOT NULL,
    currency VARCHAR(16) NOT NULL,
    is_default INTEGER NOT NULL,
    enabled INTEGER NOT NULL,
    extra_params_json TEXT NOT NULL,
    description TEXT NOT NULL,
    created_by VARCHAR(128) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_ai_model_cfg_tenant ON ai_model_config (tenant_id, deployment_type, enabled);

CREATE TABLE ai_token_usage_log (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    model_config_id BIGINT NOT NULL,
    model_name VARCHAR(128) NOT NULL,
    provider VARCHAR(64) NOT NULL,
    deployment_type VARCHAR(16) NOT NULL,
    user_id BIGINT NOT NULL,
    username VARCHAR(128) NOT NULL,
    user_display_name VARCHAR(128) NOT NULL,
    module_key VARCHAR(64) NOT NULL,
    workflow_key VARCHAR(128) NOT NULL,
    workflow_name VARCHAR(128) NOT NULL,
    record_ref VARCHAR(128) NOT NULL,
    operation VARCHAR(64) NOT NULL,
    prompt_tokens INTEGER NOT NULL,
    completion_tokens INTEGER NOT NULL,
    total_tokens INTEGER NOT NULL,
    cost_amount DOUBLE PRECISION NOT NULL,
    currency VARCHAR(16) NOT NULL,
    latency_ms INTEGER NOT NULL,
    status VARCHAR(32) NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_ai_usage_tenant_time ON ai_token_usage_log (tenant_id, created_at_utc);
CREATE INDEX idx_ai_usage_tenant_model ON ai_token_usage_log (tenant_id, model_name);
CREATE INDEX idx_ai_usage_tenant_user ON ai_token_usage_log (tenant_id, user_id);
CREATE INDEX idx_ai_usage_tenant_wf ON ai_token_usage_log (tenant_id, workflow_key);
