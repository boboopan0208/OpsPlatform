import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Download,
  Edit3,
  PieChart,
  Plus,
  RefreshCw,
  Save,
  Search,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createReport,
  deleteReport,
  fetchReports,
  runReport,
  updateReport,
  type ReportChartType,
  type ReportDefinitionDTO,
  type ReportModuleKey,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

const MODULE_META: Record<ReportModuleKey, { zh: string; en: string; badge: string }> = {
  overview: { zh: "平台综合总览", en: "Overview", badge: "bg-indigo-100 text-indigo-800" },
  incident: { zh: "事件管理", en: "Incidents", badge: "bg-rose-100 text-rose-800" },
  change: { zh: "变更管理", en: "Changes", badge: "bg-amber-100 text-amber-800" },
  service_request: { zh: "服务请求", en: "Service Requests", badge: "bg-sky-100 text-sky-800" },
  cmdb: { zh: "CMDB 资产", en: "CMDB Assets", badge: "bg-teal-100 text-teal-800" },
};

const GROUP_OPTIONS: Record<ReportModuleKey, { value: string; label: string }[]> = {
  overview: [{ value: "module", label: "按平台业务模块 (Module)" }],
  incident: [
    { value: "priority", label: "按优先级 (P1 / P2 / P3 / P4)" },
    { value: "state", label: "按事件状态 (State)" },
    { value: "site_region", label: "按站点区域 (Site Region)" },
  ],
  change: [
    { value: "category", label: "按变更分类 (STANDARD / NORMAL / EMERGENCY)" },
    { value: "state", label: "按变更状态 (State)" },
    { value: "risk_level", label: "按风险等级 (Risk Level)" },
    { value: "priority", label: "按优先级 (Priority)" },
  ],
  service_request: [
    { value: "category", label: "按目录分类 (Category)" },
    { value: "state", label: "按履约状态 (State)" },
    { value: "priority", label: "按优先级 (Priority)" },
  ],
  cmdb: [
    { value: "env_tier", label: "按环境层级 (PROD / STAGING / DEV)" },
    { value: "site_region", label: "按站点区域 (Site Region)" },
    { value: "lifecycle_status", label: "按生命周期状态 (Lifecycle Status)" },
    { value: "class_path", label: "按 CI 类路径 (Class Path)" },
  ],
};

const CHART_COLORS = [
  "#4f46e5",
  "#0d9488",
  "#f59e0b",
  "#e11d48",
  "#0284c7",
  "#7c3aed",
  "#10b981",
  "#ea580c",
];

export function ReportsPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken, focusedRecord, clearFocusedRecord } = useShellStore();
  const isZh = locale === "zh-CN";

  const [moduleFilter, setModuleFilter] = useState<"all" | ReportModuleKey>("all");
  const [searchText, setSearchText] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    if (focusedRecord?.moduleKey === "reports") {
      setModuleFilter("all");
      setSearchText("");
      setSelectedId(focusedRecord.recordId);
      clearFocusedRecord();
    }
  }, [focusedRecord, clearFocusedRecord]);

  // Create / Edit Report Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReport, setEditingReport] = useState<ReportDefinitionDTO | null>(null);
  const [formModule, setFormModule] = useState<ReportModuleKey>("incident");
  const [formNameZh, setFormNameZh] = useState("");
  const [formDescZh, setFormDescZh] = useState("");
  const [formChart, setFormChart] = useState<ReportChartType>("BAR");
  const [formGroupBy, setFormGroupBy] = useState("priority");
  const [formFilterKey, setFormFilterKey] = useState("");
  const [formFilterVal, setFormFilterVal] = useState("");

  const listQuery = useQuery({
    queryKey: ["reports-list", accessToken, moduleFilter],
    queryFn: () => fetchReports(accessToken!, moduleFilter),
    enabled: Boolean(accessToken),
  });

  const reports = listQuery.data?.data.reports ?? [];

  const filteredReports = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter((r) => {
      const mm = MODULE_META[r.moduleKey] ?? MODULE_META.overview;
      return `${r.name["zh-CN"]} ${r.name["en-US"]} ${r.description["zh-CN"]} ${r.description["en-US"]} ${r.moduleKey} ${mm.zh} ${mm.en} ${r.chartType} ${r.groupByField}`
        .toLowerCase()
        .includes(q);
    });
  }, [reports, searchText]);

  useEffect(() => {
    if (filteredReports.length > 0 && (!selectedId || !filteredReports.some((r) => r.id === selectedId))) {
      setSelectedId(filteredReports[0].id);
    }
  }, [filteredReports, selectedId]);

  const runQuery = useQuery({
    queryKey: ["report-run", accessToken, selectedId],
    queryFn: () => runReport(accessToken!, selectedId),
    enabled: Boolean(accessToken) && Boolean(selectedId),
  });

  const execution = runQuery.data?.data.execution;
  const activeReport = reports.find((r) => r.id === selectedId) ?? execution?.report;

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["reports-list"] });
    void queryClient.invalidateQueries({ queryKey: ["report-run"] });
  };

  const openCreateModal = () => {
    const defMod: ReportModuleKey = moduleFilter === "all" ? "incident" : moduleFilter;
    setEditingReport(null);
    setFormModule(defMod);
    setFormNameZh("");
    setFormDescZh("");
    setFormChart("BAR");
    setFormGroupBy(GROUP_OPTIONS[defMod][0].value);
    setFormFilterKey("");
    setFormFilterVal("");
    setModalOpen(true);
  };

  const openEditModal = (rep: ReportDefinitionDTO) => {
    setEditingReport(rep);
    setFormModule(rep.moduleKey);
    setFormNameZh(rep.name["zh-CN"] || rep.name["en-US"]);
    setFormDescZh(rep.description["zh-CN"] || rep.description["en-US"] || "");
    setFormChart(rep.chartType);
    setFormGroupBy(rep.groupByField);
    const firstEntry = Object.entries(rep.filters ?? {})[0];
    setFormFilterKey(firstEntry?.[0] ?? "");
    setFormFilterVal(firstEntry?.[1] ?? "");
    setModalOpen(true);
  };

  const handleSaveReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !formNameZh.trim()) return;
    const filters: Record<string, string> = {};
    if (formFilterKey.trim() && formFilterVal.trim()) {
      filters[formFilterKey.trim()] = formFilterVal.trim();
    }
    const payload = {
      moduleKey: formModule,
      name: { "zh-CN": formNameZh.trim(), "en-US": formNameZh.trim() },
      description: { "zh-CN": formDescZh.trim(), "en-US": formDescZh.trim() },
      chartType: formChart,
      groupByField: formGroupBy,
      filters,
    };
    if (editingReport) {
      await updateReport(accessToken, editingReport.id, payload);
      setBanner({ ok: true, msg: isZh ? `✅ 报表「${formNameZh.trim()}」已更新并重新计算！` : "Report updated." });
    } else {
      const res = await createReport(accessToken, payload);
      setSelectedId(res.data.report.id);
      setBanner({ ok: true, msg: isZh ? `✅ 已新增自定义报表「${formNameZh.trim()}」！` : "Custom report created." });
    }
    setModalOpen(false);
    refreshAll();
  };

  const handleDelete = async (rep: ReportDefinitionDTO) => {
    if (!accessToken) return;
    await deleteReport(accessToken, rep.id);
    setSelectedId("");
    setBanner({ ok: true, msg: isZh ? `🗑️ 已删除报表「${rep.name[locale]}」` : "Report deleted." });
    refreshAll();
  };

  const exportExecutionCSV = () => {
    if (!execution) return;
    const headers = ["Dimension", "Count", "Percent (%)"];
    const rows = (execution.buckets ?? []).map((b) => [`"${b.label.replace(/"/g, '""')}"`, String(b.count), `${b.percent}%`]);
    const blob = new Blob(["\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${execution.report.code.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const maxBucketCount = Math.max(1, ...(execution?.buckets ?? []).map((b) => b.count));

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3.5 shadow-xs ring-1 ring-slate-900/[0.06]">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-indigo-600" />
            <span>{isZh ? "智能运维统计报表中心 (Analytics & Reports)" : "Enterprise Analytics & Reports"}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isZh
              ? "内置事件、变更、服务请求、CMDB 资产及平台总览 8 套常用预置报表（均可直接编辑），支持自由新增自定义报表与导出 CSV"
              : "Live SQL-aggregated preset & custom reports across all modules — fully editable and exportable."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isZh ? "新增报表" : "New Report"}</span>
          </button>
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${runQuery.isFetching ? "animate-spin" : ""}`} />
            <span>{isZh ? "刷新数据" : "Refresh"}</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between rounded-2xl px-4 py-2.5 text-xs font-semibold ring-1 ${
            banner.ok ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200"
          }`}
        >
          <span>{banner.msg}</span>
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Module Filter Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-2.5 shadow-xs ring-1 ring-slate-900/[0.06] text-xs font-semibold">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: isZh ? "全部模块报表" : "All Modules" },
              { key: "overview", label: isZh ? "平台综合总览" : "Overview" },
              { key: "incident", label: isZh ? "事件管理" : "Incidents" },
              { key: "change", label: isZh ? "变更管理" : "Changes" },
              { key: "service_request", label: isZh ? "服务请求" : "Requests" },
              { key: "cmdb", label: isZh ? "CMDB 资产" : "CMDB" },
            ] as const
          ).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setModuleFilter(m.key)}
              className={`rounded-xl px-3.5 py-1.5 transition cursor-pointer ${
                moduleFilter === m.key ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="relative min-w-[220px] flex-1 sm:flex-none sm:w-64 font-normal">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={isZh ? "按报表名称、模块或关键字搜索..." : "Search report title, module, keyword..."}
            className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* Main 12-Col Reports Studio: Left 4-col Report Directory | Right 8-col Live Chart & Table */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        <div className="lg:col-span-4 space-y-2.5">
          {filteredReports.map((rep) => {
            const active = rep.id === selectedId;
            const mm = MODULE_META[rep.moduleKey] ?? MODULE_META.overview;
            return (
              <div
                key={rep.id}
                onClick={() => setSelectedId(rep.id)}
                className={`rounded-2xl p-4 text-xs transition cursor-pointer ring-1 ${
                  active
                    ? "bg-indigo-50/70 ring-2 ring-indigo-500 shadow-xs"
                    : "bg-white ring-slate-200/80 hover:ring-indigo-300"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${mm.badge}`}>
                    {isZh ? mm.zh : mm.en}
                  </span>
                  <div className="flex items-center gap-1">
                    {rep.isPreset && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                        {isZh ? "预置·可编辑" : "Preset"}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(rep);
                      }}
                      className="rounded p-1 text-indigo-600 hover:bg-indigo-100 cursor-pointer"
                      title={isZh ? "编辑报表" : "Edit Report"}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDelete(rep);
                      }}
                      className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                      title={isZh ? "删除报表" : "Delete Report"}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="mt-2 font-bold text-slate-900 text-sm">
                  <BilingualText value={rep.name} locale={locale} />
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">
                  <BilingualText value={rep.description} locale={locale} />
                </p>
                <div className="mt-2 flex items-center gap-2 font-mono text-[10px] text-slate-400">
                  <span>{rep.chartType}</span>
                  <span>·</span>
                  <span>GROUP BY {rep.groupByField}</span>
                </div>
              </div>
            );
          })}
          {reports.length === 0 && (
            <FormlessCard className="p-8 text-center text-xs text-slate-400">暂无此模块报表，请点击右上角「新增报表」。</FormlessCard>
          )}
        </div>

        {/* Right Live Report Execution Canvas */}
        <div className="lg:col-span-8">
          {execution && activeReport ? (
            <FormlessCard className="p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone="info">{MODULE_META[activeReport.moduleKey]?.zh ?? activeReport.moduleKey}</StatusBadge>
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">{activeReport.code}</code>
                    <StatusBadge tone="neutral">{activeReport.chartType}</StatusBadge>
                  </div>
                  <h3 className="mt-2 text-lg font-bold text-slate-900">
                    <BilingualText value={activeReport.name} locale={locale} />
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    <BilingualText value={activeReport.description} locale={locale} />
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => openEditModal(activeReport)}
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{isZh ? "编辑此报表" : "Edit Report"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={exportExecutionCSV}
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{isZh ? "导出 CSV" : "Export CSV"}</span>
                  </button>
                </div>
              </div>

              {/* KPI Summary Strip */}
              {(execution.summaryKpis ?? []).length > 0 && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(execution.summaryKpis ?? []).map((kpi, idx) => (
                    <div key={idx} className="rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70">
                      <div className="text-[11px] text-slate-500">{kpi.label}</div>
                      <div className="mt-1 font-mono text-xl font-bold text-slate-900">{kpi.value}</div>
                    </div>
                  ))}
                </div>
              )}

              {/* Visualization Engine: BAR / HORIZONTAL_BAR / PIE / TABLE */}
              {(execution.buckets ?? []).length === 0 ? (
                <div className="rounded-2xl bg-slate-50 p-10 text-center text-xs text-slate-400">
                  当前筛选条件下暂无统计数据。
                </div>
              ) : (
                <div className="space-y-5">
                  {activeReport.chartType === "BAR" && (
                    <div className="rounded-2xl bg-slate-50/70 p-5 ring-1 ring-slate-200/70">
                      <div className="flex items-end gap-4 h-56 pt-6">
                        {execution.buckets.map((b, i) => {
                          const hPct = Math.max(8, Math.round((b.count / maxBucketCount) * 100));
                          return (
                            <div key={b.key} className="flex-1 flex flex-col items-center gap-2 min-w-[48px]">
                              <div className="font-mono text-xs font-bold text-slate-800">
                                {b.count} <span className="text-[10px] font-normal text-slate-400">({b.percent}%)</span>
                              </div>
                              <div className="w-full max-w-[68px] flex-1 flex items-end">
                                <div
                                  className="w-full rounded-t-xl transition-all duration-500 shadow-xs"
                                  style={{ height: `${hPct}%`, backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                                />
                              </div>
                              <div className="text-[11px] font-medium text-slate-600 text-center truncate w-full" title={b.label}>
                                {b.label}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {activeReport.chartType === "HORIZONTAL_BAR" && (
                    <div className="rounded-2xl bg-slate-50/70 p-5 ring-1 ring-slate-200/70 space-y-3 text-xs">
                      {execution.buckets.map((b, i) => (
                        <div key={b.key} className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-slate-800">{b.label}</span>
                            <span className="font-mono font-bold text-slate-700">
                              {b.count} ({b.percent}%)
                            </span>
                          </div>
                          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{
                                width: `${Math.max(4, Math.round((b.count / maxBucketCount) * 100))}%`,
                                backgroundColor: CHART_COLORS[i % CHART_COLORS.length],
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeReport.chartType === "PIE" && (() => {
                    let cumulative = 0;
                    const slices = execution.buckets.map((b, i) => {
                      const start = cumulative;
                      const pct = execution.total > 0 ? (b.count / execution.total) * 100 : 0;
                      cumulative += pct;
                      return { ...b, start, end: cumulative, color: CHART_COLORS[i % CHART_COLORS.length] };
                    });
                    const gradient = slices.map((s) => `${s.color} ${s.start}% ${s.end}%`).join(", ");
                    return (
                      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 items-center rounded-2xl bg-slate-50/70 p-6 ring-1 ring-slate-200/70">
                        <div className="flex justify-center">
                          <div
                            className="relative h-48 w-48 rounded-full shadow-inner"
                            style={{ background: gradient ? `conic-gradient(${gradient})` : "#e2e8f0" }}
                          >
                            <div className="absolute inset-8 flex flex-col items-center justify-center rounded-full bg-white shadow-xs">
                              <span className="text-[11px] text-slate-400">总计</span>
                              <span className="font-mono text-2xl font-bold text-slate-900">{execution.total}</span>
                            </div>
                          </div>
                        </div>
                        <div className="space-y-2 text-xs">
                          {slices.map((s) => (
                            <div key={s.key} className="flex items-center justify-between rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200/70">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="h-3 w-3 rounded-sm shrink-0" style={{ backgroundColor: s.color }} />
                                <span className="truncate font-semibold text-slate-800">{s.label}</span>
                              </div>
                              <span className="font-mono font-bold text-slate-700 shrink-0 ml-2">
                                {s.count} ({s.percent}%)
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Breakdown Table (Always shown for TABLE or beneath chart for auditability) */}
                  <div className="overflow-hidden rounded-2xl ring-1 ring-slate-200/80 text-xs">
                    <table className="w-full table-fixed divide-y divide-slate-200 text-left">
                      <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-2.5">统计维度 ({activeReport.groupByField})</th>
                          <th className="px-4 py-2.5 text-right">记录数量</th>
                          <th className="px-4 py-2.5 text-right">占比 (%)</th>
                          <th className="px-4 py-2.5 w-40">可视化分布</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {execution.buckets.map((b, i) => (
                          <tr key={b.key}>
                            <td className="px-4 py-2.5 font-semibold text-slate-800">{b.label}</td>
                            <td className="px-4 py-2.5 text-right font-mono font-bold text-slate-900">{b.count}</td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-600">{b.percent}%</td>
                            <td className="px-4 py-2.5">
                              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className="h-full rounded-full"
                                  style={{ width: `${b.percent}%`, backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }}
                                />
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="text-[11px] text-slate-400 font-mono text-right">
                实时计算时间 (UTC): {execution.executedAtUtc} · 数据总量: {execution.total}
              </div>
            </FormlessCard>
          ) : (
            <FormlessCard className="p-12 text-center text-xs text-slate-400">正在加载实时报表数据...</FormlessCard>
          )}
        </div>
      </div>

      {/* CREATE / EDIT REPORT MODAL */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleSaveReport} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">
                {editingReport ? (isZh ? "编辑报表配置" : "Edit Report") : isZh ? "新增自定义报表" : "Create New Report"}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="cursor-pointer">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            <label className="block">
              <span className="font-semibold text-slate-700">报表名称 *</span>
              <input
                required
                value={formNameZh}
                onChange={(e) => setFormNameZh(e.target.value)}
                placeholder="例如：华东生产环境高优事件周报"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </label>

            <label className="block">
              <span className="font-semibold text-slate-700">报表说明</span>
              <input
                value={formDescZh}
                onChange={(e) => setFormDescZh(e.target.value)}
                placeholder="简述该报表的业务分析用途..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-700">数据源模块 *</span>
                <select
                  value={formModule}
                  onChange={(e) => {
                    const nextMod = e.target.value as ReportModuleKey;
                    setFormModule(nextMod);
                    setFormGroupBy(GROUP_OPTIONS[nextMod][0].value);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2"
                >
                  {(Object.keys(MODULE_META) as ReportModuleKey[]).map((k) => (
                    <option key={k} value={k}>{MODULE_META[k].zh}</option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="font-semibold text-slate-700">统计分组维度 *</span>
                <select
                  value={formGroupBy}
                  onChange={(e) => setFormGroupBy(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2"
                >
                  {GROUP_OPTIONS[formModule].map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="font-semibold text-slate-700">图表展示类型</span>
              <div className="grid grid-cols-4 gap-2">
                {(
                  [
                    ["BAR", "柱状图", <BarChart3 key="b" className="h-3.5 w-3.5" />],
                    ["HORIZONTAL_BAR", "条形图", <BarChart3 key="h" className="h-3.5 w-3.5 rotate-90" />],
                    ["PIE", "环形图", <PieChart key="p" className="h-3.5 w-3.5" />],
                    ["TABLE", "明细表", <Table2 key="t" className="h-3.5 w-3.5" />],
                  ] as const
                ).map(([ct, lbl, ic]) => (
                  <button
                    key={ct}
                    type="button"
                    onClick={() => setFormChart(ct)}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl py-2 font-semibold cursor-pointer ring-1 ${
                      formChart === ct ? "bg-indigo-600 text-white ring-indigo-600" : "bg-slate-50 text-slate-700 ring-slate-200"
                    }`}
                  >
                    {ic}
                    <span>{lbl}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <label className="block">
                <span className="font-semibold text-slate-600">可选过滤字段 (如 state / category / env_tier)</span>
                <input
                  value={formFilterKey}
                  onChange={(e) => setFormFilterKey(e.target.value)}
                  placeholder="留空统计全部"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-600">过滤值 (如 EMERGENCY / PROD)</span>
                <input
                  value={formFilterVal}
                  onChange={(e) => setFormFilterVal(e.target.value)}
                  placeholder="留空统计全部"
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-700 cursor-pointer">
                取消
              </button>
              <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                <Save className="h-3.5 w-3.5" />
                <span>{editingReport ? "保存报表修改" : "创建并运行报表"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
