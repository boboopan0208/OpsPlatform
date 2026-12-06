-- Rollback OpsPlatform M4 Migration (0007)

DROP TABLE IF EXISTS wf_step_log;
DROP TABLE IF EXISTS wf_user_task;
DROP TABLE IF EXISTS wf_token;
DROP TABLE IF EXISTS wf_instance;
DROP TABLE IF EXISTS wf_definition;
DROP TABLE IF EXISTS srv_request;
DROP TABLE IF EXISTS srv_catalog_item;
