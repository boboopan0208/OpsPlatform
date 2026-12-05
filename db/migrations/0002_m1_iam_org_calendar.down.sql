-- Rollback OpsPlatform M1 Migration

DROP TABLE IF EXISTS iam_scope_demo_record;
DROP TABLE IF EXISTS ticket_participant;
DROP TABLE IF EXISTS iam_oidc_provider;
DROP TABLE IF EXISTS iam_role_binding;
DROP TABLE IF EXISTS iam_support_group_member;
DROP TABLE IF EXISTS iam_user;
DROP TABLE IF EXISTS core_support_group;
DROP TABLE IF EXISTS core_schedule_override;
DROP TABLE IF EXISTS core_work_schedule;
DROP TABLE IF EXISTS core_org_unit;
DROP TABLE IF EXISTS core_site;
DROP TABLE IF EXISTS core_tenant;
