-- Rollback OpsPlatform M3 Enhancement Migration (0006)

DROP TABLE IF EXISTS sys_license;

ALTER TABLE itsm_incident DROP COLUMN major_incident;
ALTER TABLE itsm_incident DROP COLUMN resolution_note;
ALTER TABLE itsm_incident DROP COLUMN sentiment;
ALTER TABLE itsm_incident DROP COLUMN reported_source;
ALTER TABLE itsm_incident DROP COLUMN incident_type;
ALTER TABLE itsm_incident DROP COLUMN customer_phone;
ALTER TABLE itsm_incident DROP COLUMN customer_email;
ALTER TABLE itsm_incident DROP COLUMN customer_name;
