-- Rollback OpsPlatform Migration 0012

ALTER TABLE itsm_incident DROP COLUMN workflow_instance_id;

DROP INDEX idx_core_mod_wf_binding;
DROP TABLE core_module_workflow_binding;

DROP INDEX idx_cmdb_ci_person_link_ci;
DROP TABLE cmdb_ci_person_link;

DROP INDEX idx_cmdb_ci_record_link_ci;
DROP TABLE cmdb_ci_record_link;

DROP INDEX idx_cmdb_ci_activity_ci;
DROP TABLE cmdb_ci_activity;

ALTER TABLE cmdb_ci_instance DROP COLUMN manufacturer;
ALTER TABLE cmdb_ci_instance DROP COLUMN serial_number;
ALTER TABLE cmdb_ci_instance DROP COLUMN tag_number;
ALTER TABLE cmdb_ci_instance DROP COLUMN product_category;
ALTER TABLE cmdb_ci_instance DROP COLUMN urgency;
ALTER TABLE cmdb_ci_instance DROP COLUMN impact;
ALTER TABLE cmdb_ci_instance DROP COLUMN description;
ALTER TABLE cmdb_ci_instance DROP COLUMN site_name;
ALTER TABLE cmdb_ci_instance DROP COLUMN company_name;

DROP INDEX idx_core_attachment_record;
DROP TABLE core_attachment;

ALTER TABLE iam_user DROP COLUMN phone;
ALTER TABLE iam_user DROP COLUMN job_title;
ALTER TABLE iam_user DROP COLUMN company_id;
ALTER TABLE core_org_unit DROP COLUMN company_id;
ALTER TABLE core_site DROP COLUMN site_group;
ALTER TABLE core_site DROP COLUMN company_id;

DROP INDEX idx_iam_role_tenant_code;
DROP TABLE iam_role;

DROP INDEX idx_core_company_tenant_code;
DROP TABLE core_company;
