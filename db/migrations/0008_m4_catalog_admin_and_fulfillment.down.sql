-- Rollback OpsPlatform M4 Enhancement Migration (0008)

DROP TABLE IF EXISTS srv_request_activity;

ALTER TABLE srv_request DROP COLUMN enriched_meta_json;
ALTER TABLE srv_request DROP COLUMN resolution_note;
ALTER TABLE srv_request DROP COLUMN support_group_id;
ALTER TABLE srv_request DROP COLUMN assignee_user_id;
ALTER TABLE srv_request DROP COLUMN category;
ALTER TABLE srv_request DROP COLUMN requester_site_region;
ALTER TABLE srv_request DROP COLUMN requester_org_path;
ALTER TABLE srv_request DROP COLUMN requester_phone;
ALTER TABLE srv_request DROP COLUMN requester_email;

ALTER TABLE srv_catalog_item DROP COLUMN sort_order;
ALTER TABLE srv_catalog_item DROP COLUMN trigger_target_type;
ALTER TABLE srv_catalog_item DROP COLUMN sla_policy_code;
ALTER TABLE srv_catalog_item DROP COLUMN visible_roles_json;
ALTER TABLE srv_catalog_item DROP COLUMN visibility_scope;
ALTER TABLE srv_catalog_item DROP COLUMN section_group;
