-- Rollback OpsPlatform M5 Change Enhancement Migration (0011)

DROP TABLE IF EXISTS chg_activity;
DROP TABLE IF EXISTS chg_template;

ALTER TABLE chg_request DROP COLUMN template_id;
ALTER TABLE chg_request DROP COLUMN coordinator_group;
ALTER TABLE chg_request DROP COLUMN service_name;
ALTER TABLE chg_request DROP COLUMN customer_name;
ALTER TABLE chg_request DROP COLUMN location_site;
ALTER TABLE chg_request DROP COLUMN location_company;
ALTER TABLE chg_request DROP COLUMN change_reason;
ALTER TABLE chg_request DROP COLUMN priority;
ALTER TABLE chg_request DROP COLUMN urgency;
ALTER TABLE chg_request DROP COLUMN impact;
