import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Cpu,
  Download,
  Gauge,
  GitBranch,
  RefreshCw,
  Search,
  Server,
  Users,
} from "lucide-react";
import { FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import { fetchAIUsageAnalytics } from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

function formatDateYMD(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatNum(n: number): string {
  return n.toLocaleString("en-US");
}

const MODULE_LABELS: Record<string, string> = {
  incidents: "事件管理",
  changes: "变更管理",
  workflow: "流程引擎",
  ai_rca: "AI 拓扑根因分析",
  vibecoding: "Vibecoding 工厂",
};

const PAGE_SIZE = 8;

export function AiUsageAnalyticsPanel() {
  const { locale, accessToken } = useShellStore();
  const isZh = locale === "zh-CN";

  const [showStats, setShowStats] = useState(true);
  const [rangePreset, setRangePreset] = useState<"7d" | "14d" | "30d" | "all">("14d");
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 13);
    return formatDateYMD(d);
  });
  const [endDate, setEndDate] = useState(() => formatDateYMD(new Date()));
  const [granularity, setGranularity] = useState<"day" | "week" | "month">("day");
  const [modelFilter, setModelFilter] = useState("");
  const [userFilter, setUserFilter] = useState<number>(0);
  const [moduleFilter, setModuleFilter] = useState("");
  const [searchText, setSearchText] = useState("");
  const [dimTab, setDimTab] = useState<"model" | "user" | "workflow">("model");
  const [page, setPage] = useState(1);

  const applyRangePreset = (preset: "7d" | "14d" | "30d" | "all") => {
    setRangePreset(preset);
    setPage(1);
    if (preset === "all") {
      setStartDate("");
      setEndDate("");
      return;
    }
    const end = new Date();
    const start = new Date();
    const days = preset === "7d" ? 6 : preset === "14d" ? 13 : 29;
    start.setDate(end.getDate() - days);
    setStartDate(formatDateYMD(start));
    setEndDate(formatDateYMD(end));
  };

  const usageQuery = useQuery({
    queryKey: ["admin-ai-usage", accessToken, startDate, endDate, granularity, modelFilter, userFilter, moduleFilter, searchText],
    queryFn: () =>
      fetchAIUsageAnalytics(accessToken!, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        granularity,
        modelName: modelFilter || undefined,
        userId: userFilter || undefined,
        moduleKey: moduleFilter || undefined,
        q: searchText.trim() || undefined,
      }),
    enabled: Boolean(accessToken),
  });

  // Unfiltered base query for dropdown options
  const optionsQuery = useQuery({
    queryKey: ["admin-ai-usage-options", accessToken],
    queryFn: () => fetchAIUsageAnalytics(accessToken!, { granularity: "day" }),
    enabled: Boolean(accessToken),
  });

  const summary = usageQuery.data?.data.summary;
  const allOptions = optionsQuery.data?.data.summary;

  const maxBucketTokens = useMemo(() => {
    const arr = summary?.byTime ?? [];
    return Math.max(1, ...arr.map((b) => b.totalTokens));
  }, [summary?.byTime]);

  const logs = summary?.logs ?? [];
  const totalPages = Math.max(1, Math.ceil(logs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedLogs = logs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const exportCSV = () => {
    const headers = [
      "Time(UTC)",
      "User",
      "Module",
      "Workflow",
      "RecordRef",
      "Operation",
      "Model",
      "Deployment",
      "PromptTokens",
      "CompletionTokens",
      "TotalTokens",
      "Cost(CNY)",
      "Latency(ms)",
      "Status",
    ];
    const rows = logs.map((l) => [
      l.createdAtUtc,
      `"${l.userDisplayName} (${l.username})"`,
      l.moduleKey,
      `"${l.workflowName} (${l.workflowKey})"`,
      l.recordRef,
      l.operation,
      `"${l.modelName}"`,
      l.deploymentType,
      String(l.promptTokens),
      String(l.completionTokens),
      String(l.totalTokens),
      String(l.costAmount),
      String(l.latencyMs),
      l.status,
    ]);
    const blob = new Blob(["\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n")], {
      type: "text/csv;charset=utf-8",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `opsplatform-ai-token-usage-${formatDateYMD(new Date())}.csv`;
    a.click();
  };

  return (
    <div className="space-y-4">
      <FormlessCard
        title={
          <div className="flex flex-wrap items-center gap-2">
            <Gauge className="h-4 w-4 text-indigo-600" />
            <span>{isZh ? "AI 模型用量统计与 Token 消费审计" : "AI Token Usage & Cost Analytics"}</span>
            <button
              type="button"
              onClick={() => setShowStats((v) => !v)}
              className="ml-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 transition cursor-pointer"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>{showStats ? (isZh ? "隐藏统计信息" : "Hide Stats") : isZh ? "显示统计信息" : "Show Stats"}</span>
            </button>
          </div>
        }
        subtitle={
          isZh
            ? "按日/周/月时间窗口聚合模型 Token 消费趋势，精准追踪每一笔 Token 归属的用户、业务模块、工作流与关联工单，支持多维下钻与 CSV 审计导出。"
            : "Aggregate token consumption over time and trace exact usage down to every user, model, workflow, and record."
        }
        headerRight={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportCSV}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isZh ? "导出明细 CSV" : "Export CSV"}</span>
            </button>
            <button
              type="button"
              onClick={() => void usageQuery.refetch()}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${usageQuery.isFetching ? "animate-spin" : ""}`} />
              <span>{isZh ? "刷新统计" : "Refresh"}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {/* Time Window & Granularity + Multi-Dimension Filter Bar */}
          <div className="space-y-2.5 rounded-2xl bg-slate-50/90 p-3 ring-1 ring-slate-200/70">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                <Calendar className="h-3.5 w-3.5 text-indigo-600" />
                {isZh ? "时间范围:" : "Range:"}
              </span>
              <div className="inline-flex rounded-xl bg-white p-0.5 ring-1 ring-slate-200">
                {(
                  [
                    { key: "7d", label: isZh ? "近 7 天" : "7D" },
                    { key: "14d", label: isZh ? "近 14 天" : "14D" },
                    { key: "30d", label: isZh ? "近 30 天" : "30D" },
                    { key: "all", label: isZh ? "全部" : "All" },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => applyRangePreset(p.key)}
                    className={`rounded-lg px-2.5 py-1 font-medium cursor-pointer ${
                      rangePreset === p.key ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setRangePreset("all");
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px]"
              />
              <span className="text-slate-400">~</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setRangePreset("all");
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px]"
              />

              <div className="ml-auto inline-flex items-center gap-1.5">
                <span className="font-semibold text-slate-600">{isZh ? "汇聚粒度:" : "Group:"}</span>
                <div className="inline-flex rounded-xl bg-white p-0.5 ring-1 ring-slate-200">
                  {(
                    [
                      { key: "day", label: isZh ? "按日" : "Day" },
                      { key: "week", label: isZh ? "按周" : "Week" },
                      { key: "month", label: isZh ? "按月" : "Month" },
                    ] as const
                  ).map((g) => (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() => setGranularity(g.key)}
                      className={`rounded-lg px-2.5 py-1 font-medium cursor-pointer ${
                        granularity === g.key ? "bg-slate-900 text-white" : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={modelFilter}
                onChange={(e) => {
                  setModelFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value="">{isZh ? "全部模型" : "All Models"}</option>
                {(allOptions?.byModel ?? []).map((m) => (
                  <option key={m.modelName} value={m.modelName}>
                    {m.modelName}
                  </option>
                ))}
              </select>

              <select
                value={userFilter}
                onChange={(e) => {
                  setUserFilter(Number(e.target.value));
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value={0}>{isZh ? "全部用户" : "All Users"}</option>
                {(allOptions?.byUser ?? []).map((u) => (
                  <option key={u.userId} value={u.userId}>
                    {u.userDisplayName} ({u.username})
                  </option>
                ))}
              </select>

              <select
                value={moduleFilter}
                onChange={(e) => {
                  setModuleFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value="">{isZh ? "全部业务模块" : "All Modules"}</option>
                {Object.entries(MODULE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl} ({k})
                  </option>
                ))}
              </select>

              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={searchText}
                  onChange={(e) => {
                    setSearchText(e.target.value);
                    setPage(1);
                  }}
                  placeholder={isZh ? "按用户、流程名、单号或模型搜索..." : "Search user, workflow, record ref, model..."}
                  className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              {(modelFilter || userFilter > 0 || moduleFilter || searchText) && (
                <button
                  type="button"
                  onClick={() => {
                    setModelFilter("");
                    setUserFilter(0);
                    setModuleFilter("");
                    setSearchText("");
                    setPage(1);
                  }}
                  className="rounded-lg bg-white px-2.5 py-1.5 font-medium text-rose-600 ring-1 ring-slate-200 hover:bg-rose-50 cursor-pointer"
                >
                  {isZh ? "重置筛选" : "Reset"}
                </button>
              )}
            </div>
          </div>

          {/* Collapsible KPI Stat Cards */}
          {showStats && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">{isZh ? "累计 Token 消耗总量" : "Total Tokens"}</div>
                <div className="mt-1 font-mono text-xl font-bold text-indigo-700">
                  {formatNum(summary?.totalTokens ?? 0)}
                </div>
                <div className="mt-1 text-[10px] text-slate-500 font-mono">
                  In {formatNum(summary?.promptTokens ?? 0)} · Out {formatNum(summary?.completionTokens ?? 0)}
                </div>
              </div>
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">{isZh ? "模型调用总次数" : "Total Calls"}</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900">
                  {formatNum(summary?.totalCalls ?? 0)}
                </div>
                <div className="mt-1 text-[10px] text-slate-500">
                  {isZh ? `平均响应耗时 ${summary?.avgLatencyMs ?? 0} ms` : `Avg latency ${summary?.avgLatencyMs ?? 0} ms`}
                </div>
              </div>
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">{isZh ? "估算消费总金额" : "Estimated Cost"}</div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-700">
                  ¥{(summary?.totalCostCny ?? 0).toFixed(4)}
                </div>
                <div className="mt-1 text-[10px] text-slate-500">
                  {isZh ? "本地私有化模型计费 ¥0" : "Local models billed ¥0"}
                </div>
              </div>
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">{isZh ? "覆盖维度 (模型/用户/流程)" : "Active Dimensions"}</div>
                <div className="mt-1 font-mono text-xl font-bold text-teal-700">
                  {summary?.activeModels ?? 0} / {summary?.activeUsers ?? 0} / {summary?.activeWorkflows ?? 0}
                </div>
                <div className="mt-1 text-[10px] text-slate-500">
                  {isZh ? "支持点击下方条目下钻追踪" : "Click breakdown rows to drill down"}
                </div>
              </div>
            </div>
          )}

          {/* Time-Series Aggregation Trend + 3-Dimension Breakdown */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
            {/* Left 6 cols: Time-Series Stacked Token Bar Chart */}
            <div className="lg:col-span-6 rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-slate-900">
                    {isZh ? "时间维度 Token 消耗汇聚趋势" : "Token Consumption Over Time"}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {isZh ? "靛蓝 = Prompt 输入 Token · 青绿 = Completion 输出 Token" : "Indigo = Prompt · Teal = Completion"}
                  </p>
                </div>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                  {granularity === "day" ? (isZh ? "按日汇聚" : "Daily") : granularity === "week" ? (isZh ? "按周汇聚" : "Weekly") : isZh ? "按月汇聚" : "Monthly"}
                </span>
              </div>

              {(summary?.byTime ?? []).length === 0 ? (
                <div className="rounded-xl bg-slate-50 p-10 text-center text-slate-400">
                  {isZh ? "所选时间窗口内暂无 Token 消费记录。" : "No usage records in selected range."}
                </div>
              ) : (
                <div className="space-y-2.5 pt-1">
                  {(summary?.byTime ?? []).map((b) => {
                    const pPct = Math.round((b.promptTokens / maxBucketTokens) * 100);
                    const cPct = Math.round((b.completionTokens / maxBucketTokens) * 100);
                    return (
                      <div key={b.bucket} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-mono font-semibold text-slate-700">{b.bucket}</span>
                          <span className="font-mono text-slate-600">
                            <strong className="text-slate-900">{formatNum(b.totalTokens)}</strong> tok · {b.calls} 次 · ¥
                            {b.costAmount.toFixed(4)}
                          </span>
                        </div>
                        <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            style={{ width: `${Math.max(pPct, b.promptTokens > 0 ? 2 : 0)}%` }}
                            className="bg-indigo-500 transition-all"
                            title={`Prompt: ${formatNum(b.promptTokens)}`}
                          />
                          <div
                            style={{ width: `${Math.max(cPct, b.completionTokens > 0 ? 2 : 0)}%` }}
                            className="bg-teal-500 transition-all"
                            title={`Completion: ${formatNum(b.completionTokens)}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right 6 cols: Model / User / Workflow Breakdown */}
            <div className="lg:col-span-6 rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1">
                  {(
                    [
                      { key: "model", label: isZh ? "按模型统计" : "By Model", icon: <Cpu className="h-3 w-3" /> },
                      { key: "user", label: isZh ? "按用户追踪" : "By User", icon: <Users className="h-3 w-3" /> },
                      { key: "workflow", label: isZh ? "按流程汇聚" : "By Workflow", icon: <GitBranch className="h-3 w-3" /> },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setDimTab(t.key)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold transition cursor-pointer ${
                        dimTab === t.key ? "bg-white text-indigo-700 shadow-2xs" : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {t.icon}
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
                <span className="text-[10px] text-slate-400">
                  {isZh ? "点击任意条目可联动筛选下方明细" : "Click row to filter trace table"}
                </span>
              </div>

              {dimTab === "model" && (
                <div className="space-y-2">
                  {(summary?.byModel ?? []).map((m) => (
                    <button
                      key={m.modelName}
                      type="button"
                      onClick={() => {
                        setModelFilter((cur) => (cur === m.modelName ? "" : m.modelName));
                        setPage(1);
                      }}
                      className={`w-full rounded-xl p-2.5 text-left transition cursor-pointer ring-1 ${
                        modelFilter === m.modelName
                          ? "bg-indigo-50 ring-indigo-500"
                          : "bg-slate-50/70 ring-slate-200/70 hover:bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {m.deploymentType === "LOCAL" ? (
                            <Server className="h-3.5 w-3.5 shrink-0 text-teal-600" />
                          ) : (
                            <Cloud className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                          )}
                          <span className="truncate font-bold text-slate-900">{m.modelName}</span>
                        </div>
                        <span className="shrink-0 font-mono font-bold text-indigo-700">
                          {formatNum(m.totalTokens)} tok ({m.sharePct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                        <div style={{ width: `${m.sharePct}%` }} className="h-full bg-indigo-600 rounded-full" />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                        <span>
                          {m.calls} 次调用 · In {formatNum(m.promptTokens)} / Out {formatNum(m.completionTokens)}
                        </span>
                        <span className="text-emerald-700 font-semibold">¥{m.costAmount.toFixed(4)}</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {dimTab === "user" && (
                <div className="space-y-2">
                  {(summary?.byUser ?? []).map((u) => (
                    <button
                      key={u.userId}
                      type="button"
                      onClick={() => {
                        setUserFilter((cur) => (cur === u.userId ? 0 : u.userId));
                        setPage(1);
                      }}
                      className={`w-full rounded-xl p-2.5 text-left transition cursor-pointer ring-1 ${
                        userFilter === u.userId
                          ? "bg-indigo-50 ring-indigo-500"
                          : "bg-slate-50/70 ring-slate-200/70 hover:bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-bold text-slate-900">
                          {u.userDisplayName}{" "}
                          <span className="font-mono font-normal text-slate-500">({u.username})</span>
                        </span>
                        <span className="shrink-0 font-mono font-bold text-indigo-700">
                          {formatNum(u.totalTokens)} tok ({u.sharePct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                        <div style={{ width: `${u.sharePct}%` }} className="h-full bg-teal-600 rounded-full" />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                        <span className="truncate">
                          {isZh ? "高频流程：" : "Top Flow: "}
                          <strong className="text-slate-700">{u.topWorkflow}</strong>
                        </span>
                        <span className="font-mono text-emerald-700 font-semibold shrink-0">
                          {u.calls} 次 · ¥{u.costAmount.toFixed(4)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {dimTab === "workflow" && (
                <div className="space-y-2">
                  {(summary?.byWorkflow ?? []).map((w) => (
                    <button
                      key={`${w.moduleKey}::${w.workflowKey}`}
                      type="button"
                      onClick={() => {
                        setModuleFilter((cur) => (cur === w.moduleKey ? "" : w.moduleKey));
                        setPage(1);
                      }}
                      className={`w-full rounded-xl p-2.5 text-left transition cursor-pointer ring-1 ${
                        moduleFilter === w.moduleKey
                          ? "bg-indigo-50 ring-indigo-500"
                          : "bg-slate-50/70 ring-slate-200/70 hover:bg-white"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="truncate font-bold text-slate-900">{w.workflowName}</span>
                          <span className="ml-1.5 rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] text-slate-600">
                            {MODULE_LABELS[w.moduleKey] ?? w.moduleKey}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono font-bold text-indigo-700">
                          {formatNum(w.totalTokens)} tok ({w.sharePct}%)
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                        <div style={{ width: `${w.sharePct}%` }} className="h-full bg-amber-500 rounded-full" />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500 font-mono">
                        <span>{w.workflowKey}</span>
                        <span className="text-emerald-700 font-semibold">
                          {w.calls} 次 · ¥{w.costAmount.toFixed(4)}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Detailed Token Consumption Audit Table (table-fixed, Zero Horizontal Scrollbar!) */}
          <div className="rounded-2xl bg-white ring-1 ring-slate-200/80 overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <span className="font-bold text-slate-900">
                {isZh ? `Token 消费追踪明细 (${logs.length} 条记录)` : `Token Audit Trace (${logs.length})`}
              </span>
              <span className="text-[11px] text-slate-500">
                {isZh ? `第 ${safePage} / ${totalPages} 页` : `Page ${safePage} / ${totalPages}`}
              </span>
            </div>
            <table className="w-full table-fixed divide-y divide-slate-200 text-left">
              <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                <tr>
                  <th className="w-[14%] px-3 py-2.5">{isZh ? "时间" : "Time"}</th>
                  <th className="w-[14%] px-3 py-2.5">{isZh ? "使用用户" : "User"}</th>
                  <th className="w-[24%] px-3 py-2.5">{isZh ? "流程 / 关联单号" : "Workflow / Ref"}</th>
                  <th className="w-[19%] px-3 py-2.5">{isZh ? "调用模型" : "Model"}</th>
                  <th className="w-[14%] px-3 py-2.5 text-right">{isZh ? "Token (入/出/总)" : "Tokens"}</th>
                  <th className="w-[8%] px-3 py-2.5 text-right">{isZh ? "费用" : "Cost"}</th>
                  <th className="w-[7%] px-3 py-2.5 text-right">{isZh ? "状态" : "State"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[11px]">
                {pagedLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-indigo-50/30">
                    <td className="px-3 py-2.5 font-mono text-[10px] text-slate-500 truncate">
                      {l.createdAtUtc.slice(0, 16).replace("T", " ")}
                    </td>
                    <td className="px-3 py-2.5 truncate">
                      <div className="font-semibold text-slate-900 truncate">{l.userDisplayName}</div>
                      <div className="font-mono text-[10px] text-slate-400 truncate">{l.username}</div>
                    </td>
                    <td className="px-3 py-2.5 truncate">
                      <div className="font-semibold text-slate-800 truncate" title={l.workflowName}>
                        {l.workflowName}
                      </div>
                      <div className="flex items-center gap-1 text-[10px] text-slate-500 truncate">
                        <span className="rounded bg-slate-100 px-1 text-slate-600">
                          {MODULE_LABELS[l.moduleKey] ?? l.moduleKey}
                        </span>
                        <code className="font-mono text-indigo-700 truncate">{l.recordRef}</code>
                      </div>
                    </td>
                    <td className="px-3 py-2.5 truncate">
                      <div className="font-medium text-slate-800 truncate" title={l.modelName}>
                        {l.modelName}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {l.deploymentType === "LOCAL" ? "本地" : "公网"} · {l.latencyMs}ms
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      <div className="font-bold text-indigo-700">{formatNum(l.totalTokens)}</div>
                      <div className="text-[10px] text-slate-400">
                        {formatNum(l.promptTokens)} / {formatNum(l.completionTokens)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">
                      ¥{l.costAmount.toFixed(4)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <StatusBadge tone={l.status === "SUCCESS" ? "ok" : "error"}>
                        {l.status === "SUCCESS" ? "OK" : "ERR"}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
                {pagedLogs.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                      {isZh ? "暂无匹配的 Token 消费明细。" : "No token usage logs found."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            {totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 text-xs">
                <span className="text-slate-500">
                  {isZh
                    ? `显示第 ${(safePage - 1) * PAGE_SIZE + 1} - ${Math.min(safePage * PAGE_SIZE, logs.length)} 条，共 ${logs.length} 条`
                    : `Showing ${(safePage - 1) * PAGE_SIZE + 1}-${Math.min(safePage * PAGE_SIZE, logs.length)} of ${logs.length}`}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 ring-1 ring-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    <span>{isZh ? "上一页" : "Prev"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 ring-1 ring-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    <span>{isZh ? "下一页" : "Next"}</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </FormlessCard>
    </div>
  );
}
