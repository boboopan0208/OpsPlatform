-- Rollback OpsPlatform M3 Incident & Event-Driven SLA Migration

DROP TABLE IF EXISTS sys_delay_trigger;
DROP TABLE IF EXISTS sla_runtime_tracker;
DROP TABLE IF EXISTS sla_policy;
DROP TABLE IF EXISTS itsm_incident_activity;
DROP TABLE IF EXISTS itsm_incident;
