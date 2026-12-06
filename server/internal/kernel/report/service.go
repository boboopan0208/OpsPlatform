package report

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

var (
	ErrNotFound      = errors.New("report definition not found")
	ErrInvalidModule = errors.New("moduleKey must be one of overview, incident, change, service_request, cmdb")
)

// ReportDefinitionDTO represents a saved preset or custom report definition.
type ReportDefinitionDTO struct {
	ID           string            `json:"id"`
	TenantID     int64             `json:"tenantId"`
	Code         string            `json:"code"`
	ModuleKey    string            `json:"moduleKey"` // overview | incident | change | service_request | cmdb
	Name         metadata.I18nText `json:"name"`
	Description  metadata.I18nText `json:"description"`
	ChartType    string            `json:"chartType"`    // BAR | PIE | HORIZONTAL_BAR | TABLE
	GroupByField string            `json:"groupByField"` // priority | state | category | risk_level | layer | class_path | env_tier | site_region | module
	MetricType   string            `json:"metricType"`   // COUNT
	Filters      map[string]string `json:"filters"`
	IsPreset     bool              `json:"isPreset"`
	CreatedBy    string            `json:"createdBy"`
	CreatedAtUTC string            `json:"createdAtUtc"`
	UpdatedAtUTC string            `json:"updatedAtUtc"`
}

// ReportBucketDTO represents one aggregated group in a report result.
type ReportBucketDTO struct {
	Key     string  `json:"key"`
	Label   string  `json:"label"`
	Count   int     `json:"count"`
	Percent float64 `json:"percent"`
}

// ReportKPIDTO is a high-level metric tile returned alongside chart buckets.
type ReportKPIDTO struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

// ReportExecutionDTO holds the live aggregated result of running a report definition.
type ReportExecutionDTO struct {
	Report        ReportDefinitionDTO `json:"report"`
	Total         int                 `json:"total"`
	Buckets       []ReportBucketDTO   `json:"buckets"`
	SummaryKPIs   []ReportKPIDTO      `json:"summaryKpis"`
	ExecutedAtUTC string              `json:"executedAtUtc"`
}

// UpsertReportInput defines fields for creating or updating a report.
type UpsertReportInput struct {
	Code         string            `json:"code,omitempty"`
	ModuleKey    string            `json:"moduleKey" required:"true"`
	Name         metadata.I18nText `json:"name" required:"true"`
	Description  metadata.I18nText `json:"description,omitempty"`
	ChartType    string            `json:"chartType,omitempty"`
	GroupByField string            `json:"groupByField,omitempty"`
	MetricType   string            `json:"metricType,omitempty"`
	Filters      map[string]string `json:"filters,omitempty"`
}

type dbReportRow struct {
	ID              int64     `db:"id"`
	TenantID        int64     `db:"tenant_id"`
	Code            string    `db:"code"`
	ModuleKey       string    `db:"module_key"`
	NameJSON        string    `db:"name_json"`
	DescriptionJSON string    `db:"description_json"`
	ChartType       string    `db:"chart_type"`
	GroupByField    string    `db:"group_by_field"`
	MetricType      string    `db:"metric_type"`
	FiltersJSON     string    `db:"filters_json"`
	IsPreset        int       `db:"is_preset"`
	CreatedBy       string    `db:"created_by"`
	CreatedAtUTC    time.Time `db:"created_at_utc"`
	UpdatedAtUTC    time.Time `db:"updated_at_utc"`
}

// Service manages preset & custom report definitions and live SQL analytics execution.
type Service struct {
	db *dialect.ScopedDB
}

func NewService(db *dialect.ScopedDB) *Service {
	return &Service{db: db}
}

func normalizeModule(raw string) (string, error) {
	v := strings.ToLower(strings.TrimSpace(raw))
	switch v {
	case "overview", "incident", "change", "service_request", "cmdb":
		return v, nil
	default:
		return "", ErrInvalidModule
	}
}

func normalizeChartType(raw string) string {
	v := strings.ToUpper(strings.TrimSpace(raw))
	switch v {
	case "BAR", "PIE", "HORIZONTAL_BAR", "TABLE":
		return v
	default:
		return "BAR"
	}
}

func defaultGroupBy(mod string) string {
	switch mod {
	case "incident":
		return "priority"
	case "change":
		return "category"
	case "service_request":
		return "category"
	case "cmdb":
		return "env_tier"
	default:
		return "module"
	}
}

// EnsurePresetReports idempotently seeds 8 useful cross-module preset reports for the tenant.
func (s *Service) EnsurePresetReports(ctx context.Context) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	var cnt int
	qCnt, aCnt, _ := s.db.Builder().Select("COUNT(1)").From("core_report_definition").Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
	if err := s.db.GetTenant(ctx, &cnt, qCnt, aCnt...); err != nil || cnt > 0 {
		return err
	}
	now := time.Now().UTC().Truncate(time.Second)
	presets := []struct {
		code, mod, chart, group string
		name, desc              metadata.I18nText
	}{
		{
			"RPT_OVERVIEW_MODULES", "overview", "BAR", "module",
			metadata.I18nText{ZhCN: "平台跨模块运行总览报表", EnUS: "Platform Cross-Module Overview"},
			metadata.I18nText{ZhCN: "汇总事件、变更、服务请求、CMDB 资产与流程实例的实时总量分布", EnUS: "Live totals across Incidents, Changes, Requests, CMDB and Workflows"},
		},
		{
			"RPT_INC_PRIORITY", "incident", "BAR", "priority",
			metadata.I18nText{ZhCN: "事件优先级分布统计", EnUS: "Incidents by Priority"},
			metadata.I18nText{ZhCN: "按 P1/P2/P3/P4 优先级统计当前事件单数量与占比", EnUS: "Incident count and share grouped by priority"},
		},
		{
			"RPT_INC_STATE", "incident", "PIE", "state",
			metadata.I18nText{ZhCN: "事件处理状态与闭环率报表", EnUS: "Incidents by Lifecycle State"},
			metadata.I18nText{ZhCN: "实时追踪新建、处理中、挂起与已解决/已关闭事件比例", EnUS: "Distribution of incidents across lifecycle states"},
		},
		{
			"RPT_CHG_CATEGORY", "change", "PIE", "category",
			metadata.I18nText{ZhCN: "变更分类治理分布（紧急/常规/标准）", EnUS: "Changes by Category"},
			metadata.I18nText{ZhCN: "统计标准、常规、紧急三类变更申请单的分布与占比", EnUS: "Breakdown of Standard, Normal and Emergency changes"},
		},
		{
			"RPT_CHG_RISK", "change", "HORIZONTAL_BAR", "risk_level",
			metadata.I18nText{ZhCN: "变更风险等级与 CMDB 同步统计", EnUS: "Changes by Risk Level"},
			metadata.I18nText{ZhCN: "按 LOW/MEDIUM/HIGH/CRITICAL 评估变更风险敞口与闭环同步率", EnUS: "Change risk exposure and CMDB commit rate"},
		},
		{
			"RPT_REQ_CATEGORY", "service_request", "HORIZONTAL_BAR", "category",
			metadata.I18nText{ZhCN: "服务请求目录分类统计", EnUS: "Service Requests by Category"},
			metadata.I18nText{ZhCN: "分析最终用户自助门户各服务目录分类的请求热度", EnUS: "Top end-user self-service request categories"},
		},
		{
			"RPT_CMDB_ENV", "cmdb", "PIE", "env_tier",
			metadata.I18nText{ZhCN: "CMDB 资产环境分布统计", EnUS: "CMDB CIs by Environment"},
			metadata.I18nText{ZhCN: "统计生产、准生产及研发测试环境的配置项资产占比", EnUS: "Distribution of configuration items across environments"},
		},
		{
			"RPT_CMDB_REGION", "cmdb", "TABLE", "site_region",
			metadata.I18nText{ZhCN: "CMDB 配置项站点区域明细表", EnUS: "CMDB CIs by Site Region"},
			metadata.I18nText{ZhCN: "按多数据中心站点区域统计配置项分布明细，支持导出 CSV", EnUS: "Tabular breakdown of CIs by site region"},
		},
	}
	for _, p := range presets {
		nb, _ := json.Marshal(p.name)
		dbB, _ := json.Marshal(p.desc)
		q, args, _ := s.db.Builder().
			Insert("core_report_definition").
			Columns("id", "tenant_id", "code", "module_key", "name_json", "description_json", "chart_type", "group_by_field", "metric_type", "filters_json", "is_preset", "created_by", "created_at_utc", "updated_at_utc").
			Values(s.db.NextID(), tc.TenantID, p.code, p.mod, string(nb), string(dbB), p.chart, p.group, "COUNT", `{}`, 1, "system", now, now).
			ToSql()
		if err := s.db.ExecTenant(ctx, q, args...); err != nil {
			return err
		}
	}
	return nil
}

// ListReports returns all preset and custom reports for the tenant (optionally filtered by moduleKey).
func (s *Service) ListReports(ctx context.Context, moduleKey string) ([]ReportDefinitionDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	_ = s.EnsurePresetReports(ctx)

	b := s.db.Builder().
		Select("id", "tenant_id", "code", "module_key", "name_json", "description_json", "chart_type", "group_by_field", "metric_type", "filters_json", "is_preset", "created_by", "created_at_utc", "updated_at_utc").
		From("core_report_definition").
		Where(sq.Eq{"tenant_id": tc.TenantID})
	if mk := strings.ToLower(strings.TrimSpace(moduleKey)); mk != "" && mk != "all" {
		b = b.Where(sq.Eq{"module_key": mk})
	}
	q, args, _ := b.OrderBy("is_preset DESC, created_at_utc ASC").ToSql()
	var rows []dbReportRow
	if err := s.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]ReportDefinitionDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, rowToReportDTO(r))
	}
	return out, nil
}

// CreateReport persists a new custom report definition.
func (s *Service) CreateReport(ctx context.Context, in UpsertReportInput, actor string) (*ReportDefinitionDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	mod, err := normalizeModule(in.ModuleKey)
	if err != nil {
		return nil, err
	}
	name := in.Name
	if strings.TrimSpace(name.ZhCN) == "" {
		return nil, errors.New("report name is required")
	}
	if strings.TrimSpace(name.EnUS) == "" {
		name.EnUS = name.ZhCN
	}
	desc := in.Description
	if strings.TrimSpace(desc.EnUS) == "" {
		desc.EnUS = desc.ZhCN
	}
	chart := normalizeChartType(in.ChartType)
	groupBy := strings.TrimSpace(in.GroupByField)
	if groupBy == "" {
		groupBy = defaultGroupBy(mod)
	}
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	id := s.db.NextID()
	if code == "" {
		code = fmt.Sprintf("RPT_CUSTOM_%d", id%100000)
	}
	filters := in.Filters
	if filters == nil {
		filters = map[string]string{}
	}
	if strings.TrimSpace(actor) == "" {
		actor = "admin"
	}
	nb, _ := json.Marshal(name)
	dbB, _ := json.Marshal(desc)
	fb, _ := json.Marshal(filters)
	now := time.Now().UTC().Truncate(time.Second)

	q, args, _ := s.db.Builder().
		Insert("core_report_definition").
		Columns("id", "tenant_id", "code", "module_key", "name_json", "description_json", "chart_type", "group_by_field", "metric_type", "filters_json", "is_preset", "created_by", "created_at_utc", "updated_at_utc").
		Values(id, tc.TenantID, code, mod, string(nb), string(dbB), chart, groupBy, "COUNT", string(fb), 0, actor, now, now).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	return s.getReportByID(ctx, id)
}

// UpdateReport updates ANY existing report definition (both preset and custom reports are editable!).
func (s *Service) UpdateReport(ctx context.Context, id int64, in UpsertReportInput) (*ReportDefinitionDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	cur, err := s.getReportByID(ctx, id)
	if err != nil {
		return nil, err
	}
	mod := cur.ModuleKey
	if strings.TrimSpace(in.ModuleKey) != "" {
		m, err := normalizeModule(in.ModuleKey)
		if err != nil {
			return nil, err
		}
		mod = m
	}
	name := in.Name
	if strings.TrimSpace(name.ZhCN) == "" {
		name = cur.Name
	}
	if strings.TrimSpace(name.EnUS) == "" {
		name.EnUS = name.ZhCN
	}
	desc := in.Description
	if strings.TrimSpace(desc.ZhCN) == "" && strings.TrimSpace(desc.EnUS) == "" {
		desc = cur.Description
	}
	if strings.TrimSpace(desc.EnUS) == "" {
		desc.EnUS = desc.ZhCN
	}
	chart := cur.ChartType
	if strings.TrimSpace(in.ChartType) != "" {
		chart = normalizeChartType(in.ChartType)
	}
	groupBy := cur.GroupByField
	if strings.TrimSpace(in.GroupByField) != "" {
		groupBy = strings.TrimSpace(in.GroupByField)
	}
	filters := cur.Filters
	if in.Filters != nil {
		filters = in.Filters
	}
	nb, _ := json.Marshal(name)
	dbB, _ := json.Marshal(desc)
	fb, _ := json.Marshal(filters)
	now := time.Now().UTC().Truncate(time.Second)

	q, args, _ := s.db.Builder().
		Update("core_report_definition").
		Set("module_key", mod).
		Set("name_json", string(nb)).
		Set("description_json", string(dbB)).
		Set("chart_type", chart).
		Set("group_by_field", groupBy).
		Set("filters_json", string(fb)).
		Set("updated_at_utc", now).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, args...); err != nil {
		return nil, err
	}
	return s.getReportByID(ctx, id)
}

// DeleteReport deletes a report definition by ID.
func (s *Service) DeleteReport(ctx context.Context, id int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	if _, err := s.getReportByID(ctx, id); err != nil {
		return err
	}
	q, args, _ := s.db.Builder().
		Delete("core_report_definition").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		ToSql()
	return s.db.ExecTenant(ctx, q, args...)
}

// ExecuteReport runs live tenant-scoped SQL aggregation for the specified report definition.
func (s *Service) ExecuteReport(ctx context.Context, id int64) (*ReportExecutionDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	rep, err := s.getReportByID(ctx, id)
	if err != nil {
		return nil, err
	}

	type kvRow struct {
		Key string `db:"k"`
		Cnt int    `db:"c"`
	}
	counts := make(map[string]int)
	kpis := make([]ReportKPIDTO, 0)

	switch rep.ModuleKey {
	case "overview":
		tables := []struct {
			tbl, key string
		}{
			{"itsm_incident", "事件管理 (Incidents)"},
			{"chg_request", "变更管理 (Changes)"},
			{"cat_service_request", "服务请求 (Requests)"},
			{"cmdb_ci_instance", "CMDB 配置项 (CIs)"},
			{"wf_instance", "流程实例 (Workflows)"},
		}
		for _, item := range tables {
			var c int
			q, args, _ := s.db.Builder().Select("COUNT(1)").From(item.tbl).Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
			_ = s.db.GetTenant(ctx, &c, q, args...)
			counts[item.key] = c
		}
		kpis = append(kpis,
			ReportKPIDTO{Label: "事件总量", Value: fmt.Sprintf("%d", counts["事件管理 (Incidents)"])},
			ReportKPIDTO{Label: "变更总量", Value: fmt.Sprintf("%d", counts["变更管理 (Changes)"])},
			ReportKPIDTO{Label: "服务请求", Value: fmt.Sprintf("%d", counts["服务请求 (Requests)"])},
			ReportKPIDTO{Label: "CMDB 资产", Value: fmt.Sprintf("%d", counts["CMDB 配置项 (CIs)"])},
		)

	case "incident":
		col := safeColumn(rep.GroupByField, map[string]string{
			"priority": "priority", "state": "state", "site_region": "site_region",
		}, "priority")
		b := s.db.Builder().Select(col+" AS k", "COUNT(1) AS c").From("itsm_incident").Where(sq.Eq{"tenant_id": tc.TenantID})
		if v := strings.TrimSpace(rep.Filters["state"]); v != "" {
			b = b.Where(sq.Eq{"state": v})
		}
		if v := strings.TrimSpace(rep.Filters["priority"]); v != "" {
			b = b.Where(sq.Eq{"priority": v})
		}
		q, args, _ := b.GroupBy(col).ToSql()
		var rows []kvRow
		_ = s.db.SelectTenant(ctx, &rows, q, args...)
		for _, r := range rows {
			counts[nonEmpty(r.Key, "UNKNOWN")] = r.Cnt
		}
		var resolvedCnt, totalInc int
		qT, aT, _ := s.db.Builder().Select("COUNT(1)").From("itsm_incident").Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
		_ = s.db.GetTenant(ctx, &totalInc, qT, aT...)
		qR, aR, _ := s.db.Builder().Select("COUNT(1)").From("itsm_incident").Where(sq.Eq{"tenant_id": tc.TenantID, "state": []string{"RESOLVED", "CLOSED"}}).ToSql()
		_ = s.db.GetTenant(ctx, &resolvedCnt, qR, aR...)
		rate := 0.0
		if totalInc > 0 {
			rate = math.Round(float64(resolvedCnt)*1000/float64(totalInc)) / 10
		}
		kpis = append(kpis,
			ReportKPIDTO{Label: "事件总计", Value: fmt.Sprintf("%d", totalInc)},
			ReportKPIDTO{Label: "已解决/关闭", Value: fmt.Sprintf("%d", resolvedCnt)},
			ReportKPIDTO{Label: "事件闭环率", Value: fmt.Sprintf("%.1f%%", rate)},
		)

	case "change":
		col := safeColumn(rep.GroupByField, map[string]string{
			"category": "category", "state": "state", "risk_level": "risk_level", "priority": "priority",
		}, "category")
		b := s.db.Builder().Select(col+" AS k", "COUNT(1) AS c").From("chg_request").Where(sq.Eq{"tenant_id": tc.TenantID})
		if v := strings.TrimSpace(rep.Filters["category"]); v != "" {
			b = b.Where(sq.Eq{"category": v})
		}
		if v := strings.TrimSpace(rep.Filters["state"]); v != "" {
			b = b.Where(sq.Eq{"state": v})
		}
		q, args, _ := b.GroupBy(col).ToSql()
		var rows []kvRow
		_ = s.db.SelectTenant(ctx, &rows, q, args...)
		for _, r := range rows {
			counts[nonEmpty(r.Key, "UNKNOWN")] = r.Cnt
		}
		var totalChg, committedChg int
		qT, aT, _ := s.db.Builder().Select("COUNT(1)").From("chg_request").Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
		_ = s.db.GetTenant(ctx, &totalChg, qT, aT...)
		qC, aC, _ := s.db.Builder().Select("COUNT(1)").From("chg_request").Where(sq.Eq{"tenant_id": tc.TenantID, "cmdb_committed": 1}).ToSql()
		_ = s.db.GetTenant(ctx, &committedChg, qC, aC...)
		kpis = append(kpis,
			ReportKPIDTO{Label: "变更总计", Value: fmt.Sprintf("%d", totalChg)},
			ReportKPIDTO{Label: "已同步 CMDB", Value: fmt.Sprintf("%d", committedChg)},
		)

	case "service_request":
		col := safeColumn(rep.GroupByField, map[string]string{
			"category": "category", "state": "state", "priority": "priority",
		}, "category")
		b := s.db.Builder().Select(col+" AS k", "COUNT(1) AS c").From("cat_service_request").Where(sq.Eq{"tenant_id": tc.TenantID})
		if v := strings.TrimSpace(rep.Filters["state"]); v != "" {
			b = b.Where(sq.Eq{"state": v})
		}
		q, args, _ := b.GroupBy(col).ToSql()
		var rows []kvRow
		_ = s.db.SelectTenant(ctx, &rows, q, args...)
		for _, r := range rows {
			counts[nonEmpty(r.Key, "GENERAL")] = r.Cnt
		}
		var totalReq, doneReq int
		qT, aT, _ := s.db.Builder().Select("COUNT(1)").From("cat_service_request").Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
		_ = s.db.GetTenant(ctx, &totalReq, qT, aT...)
		qD, aD, _ := s.db.Builder().Select("COUNT(1)").From("cat_service_request").Where(sq.Eq{"tenant_id": tc.TenantID, "state": []string{"FULFILLED", "CLOSED"}}).ToSql()
		_ = s.db.GetTenant(ctx, &doneReq, qD, aD...)
		kpis = append(kpis,
			ReportKPIDTO{Label: "服务请求总数", Value: fmt.Sprintf("%d", totalReq)},
			ReportKPIDTO{Label: "已履约闭环", Value: fmt.Sprintf("%d", doneReq)},
		)

	case "cmdb":
		col := safeColumn(rep.GroupByField, map[string]string{
			"env_tier": "env_tier", "lifecycle_status": "lifecycle_status", "site_region": "site_region", "class_path": "class_path",
		}, "env_tier")
		b := s.db.Builder().Select(col+" AS k", "COUNT(1) AS c").From("cmdb_ci_instance").Where(sq.Eq{"tenant_id": tc.TenantID})
		if v := strings.TrimSpace(rep.Filters["env_tier"]); v != "" {
			b = b.Where(sq.Eq{"env_tier": v})
		}
		q, args, _ := b.GroupBy(col).ToSql()
		var rows []kvRow
		_ = s.db.SelectTenant(ctx, &rows, q, args...)
		for _, r := range rows {
			counts[nonEmpty(r.Key, "UNSET")] = r.Cnt
		}
		var totalCI, totalRel int
		qT, aT, _ := s.db.Builder().Select("COUNT(1)").From("cmdb_ci_instance").Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
		_ = s.db.GetTenant(ctx, &totalCI, qT, aT...)
		qR, aR, _ := s.db.Builder().Select("COUNT(1)").From("cmdb_rel_instance").Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
		_ = s.db.GetTenant(ctx, &totalRel, qR, aR...)
		kpis = append(kpis,
			ReportKPIDTO{Label: "CI 配置项总量", Value: fmt.Sprintf("%d", totalCI)},
			ReportKPIDTO{Label: "拓扑关系边数", Value: fmt.Sprintf("%d", totalRel)},
		)
	}

	total := 0
	for _, c := range counts {
		total += c
	}
	buckets := make([]ReportBucketDTO, 0, len(counts))
	for k, c := range counts {
		pct := 0.0
		if total > 0 {
			pct = math.Round(float64(c)*1000/float64(total)) / 10
		}
		buckets = append(buckets, ReportBucketDTO{Key: k, Label: k, Count: c, Percent: pct})
	}
	sort.Slice(buckets, func(i, j int) bool {
		if buckets[i].Count != buckets[j].Count {
			return buckets[i].Count > buckets[j].Count
		}
		return buckets[i].Key < buckets[j].Key
	})

	return &ReportExecutionDTO{
		Report:        *rep,
		Total:         total,
		Buckets:       buckets,
		SummaryKPIs:   kpis,
		ExecutedAtUTC: time.Now().UTC().Format(time.RFC3339),
	}, nil
}

func (s *Service) getReportByID(ctx context.Context, id int64) (*ReportDefinitionDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, _ := s.db.Builder().
		Select("id", "tenant_id", "code", "module_key", "name_json", "description_json", "chart_type", "group_by_field", "metric_type", "filters_json", "is_preset", "created_by", "created_at_utc", "updated_at_utc").
		From("core_report_definition").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		Limit(1).
		ToSql()
	var row dbReportRow
	if err := s.db.GetTenant(ctx, &row, q, args...); err != nil {
		return nil, ErrNotFound
	}
	dto := rowToReportDTO(row)
	return &dto, nil
}

func rowToReportDTO(r dbReportRow) ReportDefinitionDTO {
	var name, desc metadata.I18nText
	_ = json.Unmarshal([]byte(r.NameJSON), &name)
	_ = json.Unmarshal([]byte(r.DescriptionJSON), &desc)
	filters := map[string]string{}
	_ = json.Unmarshal([]byte(r.FiltersJSON), &filters)
	return ReportDefinitionDTO{
		ID:           fmt.Sprintf("%d", r.ID),
		TenantID:     r.TenantID,
		Code:         r.Code,
		ModuleKey:    r.ModuleKey,
		Name:         name,
		Description:  desc,
		ChartType:    r.ChartType,
		GroupByField: r.GroupByField,
		MetricType:   r.MetricType,
		Filters:      filters,
		IsPreset:     r.IsPreset == 1,
		CreatedBy:    r.CreatedBy,
		CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
		UpdatedAtUTC: r.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}
}

func safeColumn(raw string, allowed map[string]string, fallback string) string {
	if col, ok := allowed[strings.ToLower(strings.TrimSpace(raw))]; ok {
		return col
	}
	return fallback
}

func nonEmpty(v, fb string) string {
	if strings.TrimSpace(v) == "" {
		return fb
	}
	return v
}
