-- OpsPlatform M2 Migration: Object-Oriented CMDB & Dynamic Service Topology
-- 4 Core Tables (cmdb_class_meta, cmdb_rel_class_meta, cmdb_ci_instance, cmdb_rel_instance)
-- + 5-Hop Bounded Precomputed Closure Table (cmdb_topology_closure)
-- Pure ANSI SQL Subset (PostgreSQL 16+, MySQL 8.0+, KingbaseES, openGauss, DM8, SQLite)

CREATE TABLE cmdb_class_meta (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    class_key VARCHAR(128) NOT NULL,
    parent_path VARCHAR(512) NOT NULL,
    class_path VARCHAR(512) NOT NULL,
    display_name_json TEXT NOT NULL,
    description_json TEXT NOT NULL,
    is_abstract INTEGER NOT NULL,
    layer VARCHAR(64) NOT NULL,
    traits_json TEXT NOT NULL,
    attributes_json TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_cmdb_class_tenant_path ON cmdb_class_meta (tenant_id, class_path);
CREATE INDEX idx_cmdb_class_tenant_key ON cmdb_class_meta (tenant_id, class_key);

CREATE TABLE cmdb_rel_class_meta (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    rel_key VARCHAR(128) NOT NULL,
    display_name_json TEXT NOT NULL,
    forward_label_json TEXT NOT NULL,
    reverse_label_json TEXT NOT NULL,
    source_class_path VARCHAR(512) NOT NULL,
    target_class_path VARCHAR(512) NOT NULL,
    cardinality VARCHAR(16) NOT NULL,
    fault_propagation VARCHAR(32) NOT NULL,
    impact_weight DOUBLE PRECISION NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_cmdb_rel_class_tenant_key ON cmdb_rel_class_meta (tenant_id, rel_key);

CREATE TABLE cmdb_ci_instance (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    ci_code VARCHAR(128) NOT NULL,
    class_id BIGINT NOT NULL,
    class_path VARCHAR(512) NOT NULL,
    name_json TEXT NOT NULL,
    lifecycle_status VARCHAR(32) NOT NULL,
    env_tier VARCHAR(32) NOT NULL,
    owner_user_id BIGINT NOT NULL,
    org_path VARCHAR(512) NOT NULL,
    support_group_id BIGINT NOT NULL,
    site_region VARCHAR(64) NOT NULL,
    custom_fields_json TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_cmdb_ci_tenant_code ON cmdb_ci_instance (tenant_id, ci_code);
CREATE INDEX idx_cmdb_ci_tenant_class_path ON cmdb_ci_instance (tenant_id, class_path);
CREATE INDEX idx_cmdb_ci_tenant_org ON cmdb_ci_instance (tenant_id, org_path);

CREATE TABLE cmdb_rel_instance (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    rel_class_id BIGINT NOT NULL,
    rel_key VARCHAR(128) NOT NULL,
    source_ci_id BIGINT NOT NULL,
    target_ci_id BIGINT NOT NULL,
    attributes_json TEXT NOT NULL,
    created_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_cmdb_rel_src_dst ON cmdb_rel_instance (tenant_id, source_ci_id, target_ci_id);
CREATE INDEX idx_cmdb_rel_dst_src ON cmdb_rel_instance (tenant_id, target_ci_id, source_ci_id);

CREATE TABLE cmdb_topology_closure (
    id BIGINT PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    ancestor_ci_id BIGINT NOT NULL,
    descendant_ci_id BIGINT NOT NULL,
    depth INTEGER NOT NULL,
    path_str VARCHAR(512) NOT NULL,
    impact_score DOUBLE PRECISION NOT NULL,
    updated_at_utc TIMESTAMP NOT NULL
);

CREATE INDEX idx_cmdb_closure_ancestor ON cmdb_topology_closure (tenant_id, ancestor_ci_id, depth);
CREATE INDEX idx_cmdb_closure_descendant ON cmdb_topology_closure (tenant_id, descendant_ci_id, depth);
