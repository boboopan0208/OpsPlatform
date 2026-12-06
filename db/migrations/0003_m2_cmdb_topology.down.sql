-- Rollback OpsPlatform M2 CMDB & Topology Migration

DROP TABLE IF EXISTS cmdb_topology_closure;
DROP TABLE IF EXISTS cmdb_rel_instance;
DROP TABLE IF EXISTS cmdb_ci_instance;
DROP TABLE IF EXISTS cmdb_rel_class_meta;
DROP TABLE IF EXISTS cmdb_class_meta;
