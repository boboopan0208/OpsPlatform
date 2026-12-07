import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Edit3,
  ExternalLink,
  GitBranch,
  Mail,
  MessageSquare,
  PauseCircle,
  Phone,
  PlayCircle,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Timer,
  UserCheck,
  UserCircle2,
  X,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  addCatalogRequestActivity,
  fetchCatalogRequestDetail,
  fetchCatalogRequests,
  fetchIncidentAssignees,
  updateCatalogRequestIT,
  type ServiceRequestDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { RichTextViewer } from "./RichTextEditor";
import { AttachmentSection } from "./AttachmentSection";
import { TaskManagerSection } from "./TaskManagerSection";
import { AuditTrailTimeline } from "./AuditTrailTimeline";
import { SearchableUserSelect } from "./SearchableUserSelect";

type ReqSortField =
  | "priority"
  | "requestNo"
  | "state"
  | "category"
  | "requesterName"
  | "assigneeName"
  | "title"
  | "createdAtUtc";

const REQ_STATES = ["IN_PROGRESS", "PENDING", "FULFILLED", "CLOSED"] as const;

export function ServiceRequestWorkbenchPanel() {
  const queryClient = useQueryClient();
  const {
    locale,
    accessToken,
    profile,
    openWorkflowInstance,
    focusedRecord,
    clearFocusedRecord,
    sectionResetNonce,
  } = useShellStore();
  const isZh = locale === "zh-CN";

  const [openedId, setOpenedId] = useState<string | null>(null);
  const [showStats, setShowStats] = useState(true);

  useEffect(() => {
    if (focusedRecord?.moduleKey === "requests") {
      setOpenedId(focusedRecord.recordId);
      clearFocusedRecord();
    }
  }, [focusedRecord, clearFocusedRecord]);

  useEffect(() => {
    if (sectionResetNonce > 0) {
      setOpenedId(null);
    }
  }, [sectionResetNonce]);
  const [statFilter, setStatFilter] = useState<"NONE" | "OPEN" | "IN_PROGRESS" | "PENDING" | "DONE">("NONE");
  const [searchText, setSearchText] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [sortField, setSortField] = useState<ReqSortField>("createdAtUtc");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  // Detail state
  const [rightTab, setRightTab] = useState<"activity" | "audit" | "sla">("activity");
  const [commentVis, setCommentVis] = useState<"PUBLIC" | "INTERNAL">("PUBLIC");
  const [commentText, setCommentText] = useState("");
  const [editingRes, setEditingRes] = useState(false);
  const [draftRes, setDraftRes] = useState("");
  const [editingAssignee, setEditingAssignee] = useState(false);

  const listQuery = useQuery({
    queryKey: ["it-service-requests", accessToken],
    queryFn: () => fetchCatalogRequests(accessToken!),
    enabled: Boolean(accessToken),
  });

  const assigneesQuery = useQuery({
    queryKey: ["incident-assignees", accessToken],
    queryFn: () => fetchIncidentAssignees(accessToken!),
    enabled: Boolean(accessToken),
  });

  const detailQuery = useQuery({
    queryKey: ["it-service-request-detail", accessToken, openedId],
    queryFn: () => fetchCatalogRequestDetail(accessToken!, openedId!),
    enabled: Boolean(accessToken) && Boolean(openedId),
  });

  const rawItems = listQuery.data?.data.requests ?? [];
  const detail = detailQuery.data?.data.detail;
  const req = detail?.request;
  const effectiveTZ = profile?.timezoneResolved.effectiveTimezone ?? "Asia/Shanghai";

  const formatLocal = (utcStr?: string) => {
    if (!utcStr) return "—";
    try {
      return new Intl.DateTimeFormat(locale, {
        timeZone: effectiveTZ,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(utcStr));
    } catch {
      return utcStr;
    }
  };

  const priorityWeight = (p: string) => ({ P1: 1, P2: 2, P3: 3, P4: 4 }[p] ?? 9);
  const priorityBadge = (p: string) =>
    ({
      P1: "bg-rose-700 text-white",
      P2: "bg-orange-500 text-white",
      P3: "bg-amber-300 text-slate-900",
      P4: "bg-lime-500 text-white",
    }[p] ?? "bg-slate-200 text-slate-800");
  const priorityText = (p: string) =>
    isZh
      ? { P1: "紧急", P2: "高", P3: "中", P4: "低" }[p] ?? p
      : { P1: "Critical", P2: "High", P3: "Medium", P4: "Low" }[p] ?? p;

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const filtered = rawItems.filter((it) => {
      if (statFilter === "OPEN" && (it.state === "FULFILLED" || it.state === "CLOSED")) return false;
      if (statFilter === "IN_PROGRESS" && it.state !== "IN_PROGRESS") return false;
      if (statFilter === "PENDING" && it.state !== "PENDING") return false;
      if (statFilter === "DONE" && it.state !== "FULFILLED" && it.state !== "CLOSED") return false;
      if (stateFilter && it.state !== stateFilter) return false;
      if (catFilter && it.category !== catFilter) return false;
      if (!q) return true;
      const reqStateAlias: Record<string, string> = {
        IN_PROGRESS: "处理中 审批中 in_progress",
        PENDING: "挂起 等待 pending",
        FULFILLED: "已履约 已完成 fulfilled",
        CLOSED: "已关闭 closed",
      };
      return [
        it.requestNo,
        it.title,
        it.state,
        reqStateAlias[it.state] ?? "",
        it.priority,
        priorityText(it.priority),
        it.requesterName,
        it.requesterEmail,
        it.category,
        it.catalogItemName?.["zh-CN"] ?? "",
        it.catalogItemName?.["en-US"] ?? "",
        it.assigneeName?.["zh-CN"] ?? "",
        it.assigneeName?.["en-US"] ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    return [...filtered].sort((a, b) => {
      let c = 0;
      switch (sortField) {
        case "priority":
          c = priorityWeight(a.priority) - priorityWeight(b.priority);
          break;
        case "requestNo":
          c = a.requestNo.localeCompare(b.requestNo);
          break;
        case "state":
          c = a.state.localeCompare(b.state);
          break;
        case "category":
          c = (a.category || "").localeCompare(b.category || "");
          break;
        case "requesterName":
          c = (a.requesterName || "").localeCompare(b.requesterName || "", "zh-CN");
          break;
        case "assigneeName":
          c = (a.assigneeName?.[locale] ?? "").localeCompare(b.assigneeName?.[locale] ?? "", "zh-CN");
          break;
        case "title":
          c = a.title.localeCompare(b.title, "zh-CN");
          break;
        case "createdAtUtc":
          c = new Date(a.createdAtUtc).getTime() - new Date(b.createdAtUtc).getTime();
          break;
      }
      return sortDir === "asc" ? c : -c;
    });
  }, [rawItems, statFilter, searchText, stateFilter, catFilter, sortField, sortDir, locale]);

  const toggleSort = (f: ReqSortField) => {
    if (sortField === f) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortField(f);
      setSortDir("asc");
    }
  };
  const renderSortIcon = (f: ReqSortField) => {
    if (sortField !== f) return <ArrowUpDown className="h-3 w-3 text-slate-300" />;
    return sortDir === "asc" ? <ArrowUp className="h-3 w-3 text-indigo-600" /> : <ArrowDown className="h-3 w-3 text-indigo-600" />;
  };

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["it-service-requests"] });
    void queryClient.invalidateQueries({ queryKey: ["it-service-request-detail"] });
  };

  const handleUpdateIT = async (patch: Parameters<typeof updateCatalogRequestIT>[2]) => {
    if (!accessToken || !req) return;
    await updateCatalogRequestIT(accessToken, req.id, patch);
    setEditingRes(false);
    setEditingAssignee(false);
    refreshAll();
  };

  const handlePostActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !req || !commentText.trim()) return;
    await addCatalogRequestActivity(accessToken, req.id, commentVis, commentText.trim());
    setCommentText("");
    refreshAll();
  };

  const slaLabel = (r: ServiceRequestDTO) => {
    if (!r.sla) return isZh ? "标准 SLA" : "Standard SLA";
    if (r.sla.status === "BREACHED") return isZh ? "已违反服务目标" : "Breached";
    if (r.sla.status === "PAUSED") return isZh ? "已暂停" : "Paused";
    if (r.sla.status === "MET") return isZh ? "已达标" : "Met";
    const h = Math.floor(r.sla.remainingSeconds / 3600);
    const m = Math.floor((r.sla.remainingSeconds % 3600) / 60);
    return isZh ? `正常履行中 (剩 ${h}h ${m}m)` : `Within Target (${h}h ${m}m)`;
  };

  // =========================================================================
  // VIEW A: IT ENGINEER SERVICE REQUEST CONSOLE LIST (BMC HELIX STYLE)
  // =========================================================================
  if (!openedId) {
    return (
      <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/[0.06] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-bold text-slate-900">
                {isZh ? "IT 工程师服务请求工作台（自动丰富履约单）" : "IT Service Request Fulfillment Console"}
              </h2>
              <button
                type="button"
                onClick={() => setShowStats((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 transition cursor-pointer"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>{showStats ? (isZh ? "隐藏统计信息" : "Hide Stats") : isZh ? "显示统计信息" : "Show Stats"}</span>
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {isZh
                ? "汇聚最终用户从自助服务门户提交的请求，已由系统按用户信息、请求分类、支持组路由与 SLA 规则自动丰富"
                : "End-user catalog submissions automatically enriched with requester profile, category routing, and live SLA"}
            </p>
          </div>
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${listQuery.isFetching ? "animate-spin" : ""}`} />
            <span>{isZh ? "刷新列表" : "Refresh"}</span>
          </button>
        </div>

        {/* Interactive Clickable KPI Stats Strip (Toggleable via Hide Stats!) */}
        {showStats && (
          <div className="grid grid-cols-2 gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3 sm:grid-cols-4 text-xs">
            {(
              [
                {
                  key: "OPEN",
                  label: isZh ? "未完成服务请求" : "Open Requests",
                  count: rawItems.filter((i) => i.state !== "FULFILLED" && i.state !== "CLOSED").length,
                  color: "text-slate-900",
                  ring: "ring-indigo-500 bg-indigo-50/40",
                },
                {
                  key: "IN_PROGRESS",
                  label: isZh ? "处理中 (IN_PROGRESS)" : "In Progress",
                  count: rawItems.filter((i) => i.state === "IN_PROGRESS").length,
                  color: "text-indigo-700",
                  ring: "ring-indigo-500 bg-indigo-50/40",
                },
                {
                  key: "PENDING",
                  label: isZh ? "等待审批 / 挂起 (PENDING)" : "Pending",
                  count: rawItems.filter((i) => i.state === "PENDING").length,
                  color: "text-amber-700",
                  ring: "ring-amber-500 bg-amber-50/40",
                },
                {
                  key: "DONE",
                  label: isZh ? "已履约 / 已关闭" : "Fulfilled / Closed",
                  count: rawItems.filter((i) => i.state === "FULFILLED" || i.state === "CLOSED").length,
                  color: "text-emerald-700",
                  ring: "ring-emerald-500 bg-emerald-50/40",
                },
              ] as const
            ).map((c) => {
              const active = statFilter === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => {
                    setStateFilter("");
                    setCatFilter("");
                    setSearchText("");
                    setStatFilter((prev) => (prev === c.key ? "NONE" : c.key));
                  }}
                  className={`text-left rounded-xl px-3.5 py-2.5 transition cursor-pointer ring-1 ${
                    active ? `ring-2 ${c.ring} shadow-xs` : "bg-white ring-slate-200/70 hover:ring-indigo-300"
                  }`}
                >
                  <div className="text-[11px] text-slate-500">{c.label}</div>
                  <div className={`mt-0.5 text-lg font-bold font-mono ${c.color}`}>{c.count}</div>
                </button>
              );
            })}
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={stateFilter}
              onChange={(e) => setStateFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs cursor-pointer"
            >
              <option value="">{isZh ? "状态：全部" : "Status: All"}</option>
              {REQ_STATES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <select
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs cursor-pointer"
            >
              <option value="">{isZh ? "分类：全部" : "Category: All"}</option>
              {["IT_SUPPORT", "ACCESS", "SOFTWARE", "ASSET", "DATABASE", "NETWORK"].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <span className="text-slate-400">
              {isZh ? `共 ${filteredItems.length} 条服务请求单` : `${filteredItems.length} requests`}
            </span>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={isZh ? "搜索单号、标题、最终用户、受理人..." : "Search ID, title, requester..."}
              className="w-64 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-7 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {searchText && (
              <button
                type="button"
                onClick={() => setSearchText("")}
                className="absolute right-2 top-2 text-slate-400 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Zero-Horizontal-Scroll Sortable Table */}
        <div className="overflow-hidden">
          <table className="w-full table-fixed divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 select-none">
              <tr>
                <th className="w-[64px] px-2 py-2.5 cursor-pointer" onClick={() => toggleSort("priority")}>
                  <span className="inline-flex items-center gap-0.5">{isZh ? "优先级" : "Prio"} {renderSortIcon("priority")}</span>
                </th>
                <th className="w-[126px] px-2 py-2.5 cursor-pointer" onClick={() => toggleSort("requestNo")}>
                  <span className="inline-flex items-center gap-0.5">{isZh ? "请求单号" : "ID"} {renderSortIcon("requestNo")}</span>
                </th>
                <th className="w-[96px] px-2 py-2.5 cursor-pointer" onClick={() => toggleSort("state")}>
                  <span className="inline-flex items-center gap-0.5">{isZh ? "状态" : "Status"} {renderSortIcon("state")}</span>
                </th>
                <th className="w-[146px] px-2 py-2.5">{isZh ? "自动匹配 SLA" : "Auto SLA"}</th>
                <th className="w-[92px] px-2 py-2.5 cursor-pointer" onClick={() => toggleSort("category")}>
                  <span className="inline-flex items-center gap-0.5">{isZh ? "分类" : "Cat"} {renderSortIcon("category")}</span>
                </th>
                <th className="w-[100px] px-2 py-2.5 cursor-pointer" onClick={() => toggleSort("requesterName")}>
                  <span className="inline-flex items-center gap-0.5">{isZh ? "最终用户" : "User"} {renderSortIcon("requesterName")}</span>
                </th>
                <th className="w-[96px] px-2 py-2.5 cursor-pointer" onClick={() => toggleSort("assigneeName")}>
                  <span className="inline-flex items-center gap-0.5">{isZh ? "受理人" : "Assignee"} {renderSortIcon("assigneeName")}</span>
                </th>
                <th className="px-2 py-2.5 cursor-pointer" onClick={() => toggleSort("title")}>
                  <span className="inline-flex items-center gap-0.5">{isZh ? "请求摘要" : "Summary"} {renderSortIcon("title")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredItems.map((it) => (
                <tr key={it.id} className="hover:bg-indigo-50/40 transition">
                  <td className="px-2 py-2.5">
                    <span className={`inline-block min-w-[40px] rounded-full px-2 py-0.5 text-center text-[11px] font-bold ${priorityBadge(it.priority)}`}>
                      {priorityText(it.priority)}
                    </span>
                  </td>
                  <td className="px-2 py-2.5 truncate">
                    <button
                      type="button"
                      onClick={() => setOpenedId(it.id)}
                      className="block max-w-full truncate font-mono text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
                      title={it.requestNo}
                    >
                      {it.requestNo}
                    </button>
                  </td>
                  <td className="px-2 py-2.5 truncate">
                    <StatusBadge
                      tone={
                        it.state === "FULFILLED" || it.state === "CLOSED"
                          ? "ok"
                          : it.state === "PENDING"
                            ? "warn"
                            : "info"
                      }
                    >
                      {it.state}
                    </StatusBadge>
                  </td>
                  <td className="px-2 py-2.5 truncate text-[11px] text-slate-600" title={slaLabel(it)}>
                    {slaLabel(it)}
                  </td>
                  <td className="px-2 py-2.5 truncate">
                    <code className="block truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                      {it.category || "GENERAL"}
                    </code>
                  </td>
                  <td className="px-2 py-2.5 truncate text-slate-800" title={it.requesterName}>
                    {it.requesterName}
                  </td>
                  <td className="px-2 py-2.5 truncate text-slate-700">
                    <BilingualText value={it.assigneeName} locale={locale} />
                  </td>
                  <td className="px-2 py-2.5">
                    <button
                      type="button"
                      onClick={() => setOpenedId(it.id)}
                      className="block truncate text-left font-medium text-slate-900 hover:text-indigo-700 cursor-pointer max-w-full"
                      title={it.title}
                    >
                      {it.title}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW B: BMC-STYLE IT ENGINEER REQUEST DETAIL WORKBENCH (65/35)
  // =========================================================================
  if (detailQuery.isLoading || !detail || !req) {
    return (
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setOpenedId(null)}
          className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{isZh ? "返回服务请求列表" : "Back to Requests"}</span>
        </button>
        <div className="h-80 animate-pulse rounded-2xl bg-white/80 ring-1 ring-slate-200" />
      </div>
    );
  }

  const slaPct = (() => {
    if (!req.sla || req.sla.targetSeconds <= 0) return 0;
    if (req.sla.status === "BREACHED") return 100;
    return Math.max(5, Math.min(100, Math.round((req.sla.elapsedWorkSeconds * 100) / req.sla.targetSeconds)));
  })();
  const slaColor =
    req.sla?.status === "BREACHED"
      ? "bg-rose-700"
      : req.sla?.status === "PAUSED"
        ? "bg-amber-400"
        : req.sla?.status === "MET"
          ? "bg-emerald-600"
          : "bg-indigo-600";

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
      {/* LEFT 65%: BMC-Style Enriched Request Fulfillment Sheet */}
      <div className="lg:col-span-8 rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/[0.06] overflow-hidden divide-y divide-slate-200/80">
        {/* Header + SLA Progress Bar */}
        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setOpenedId(null)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{isZh ? "返回列表" : "Console"}</span>
              </button>
              <code className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">
                {req.requestNo}
              </code>
              <select
                value={req.priority}
                onChange={(e) => void handleUpdateIT({ priority: e.target.value })}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold cursor-pointer ${priorityBadge(req.priority)}`}
              >
                {(["P1", "P2", "P3", "P4"] as const).map((p) => (
                  <option key={p} value={p} className="bg-white text-slate-900">
                    {priorityText(p)} ({p})
                  </option>
                ))}
              </select>
              <StatusBadge tone={req.state === "FULFILLED" || req.state === "CLOSED" ? "ok" : "info"}>
                {req.state}
              </StatusBadge>
            </div>

            {req.workflowInstanceId !== "0" && (
              <button
                type="button"
                onClick={() => openWorkflowInstance(req.workflowInstanceId)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
              >
                <GitBranch className="h-3.5 w-3.5" />
                <span>{isZh ? "查看关联审批流程" : "Open Linked Workflow"}</span>
                <ExternalLink className="h-3 w-3" />
              </button>
            )}
          </div>

          <h1 className="text-xl font-bold text-slate-900">{req.title}</h1>

          {/* Quick State Transitions */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500">{isZh ? "流转状态：" : "Transition:"}</span>
            {REQ_STATES.filter((st) => st !== req.state).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => void handleUpdateIT({ state: st })}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  st === "PENDING"
                    ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                    : st === "FULFILLED"
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-900 text-white"
                }`}
              >
                {st === "PENDING" ? <PauseCircle className="h-3 w-3" /> : <PlayCircle className="h-3 w-3" />}
                <span>→ {st}</span>
              </button>
            ))}
          </div>

          {/* Visual SLA Progress Bar */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <div className="relative flex-1 flex items-center">
              <span className={`z-10 inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white ${slaColor}`}>
                {req.sla?.timerVersion ?? 1}
              </span>
              <div className="relative -ml-1.5 h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                <div className={`h-full rounded-full ${slaColor}`} style={{ width: `${slaPct}%` }} />
                <div className="absolute top-0 bottom-0 w-0.5 bg-white/90" style={{ left: "75%" }} />
              </div>
            </div>
            <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
              {slaLabel(req)}
              {req.sla?.breachAtUtc ? ` · 截止 ${formatLocal(req.sla.breachAtUtc)}` : ""}
            </span>
          </div>
        </div>

        {/* Auto-Enrichment Highlight Strip (System Automatically Enriched from User + Category + SLA!) */}
        <div className="bg-gradient-to-r from-indigo-50/70 via-white to-sky-50/60 px-5 py-3 text-xs space-y-1.5">
          <div className="flex items-center gap-1.5 font-bold text-indigo-900">
            <Sparkles className="h-4 w-4 text-indigo-600" />
            <span>{isZh ? "系统自动丰富上下文（基于最终用户信息、请求类别与 SLA 规则）" : "System Auto-Enriched Fulfillment Context"}</span>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            <code className="rounded bg-white px-2 py-0.5 ring-1 ring-indigo-200 text-indigo-800">
              {isZh ? "自动路由：" : "Routing: "}
              {String(req.enrichedMeta?.autoRoutingRule ?? req.supportGroupName[locale])}
            </code>
            <code className="rounded bg-white px-2 py-0.5 ring-1 ring-emerald-200 text-emerald-800">
              {isZh ? "匹配 SLA：" : "SLA: "}
              {String(req.enrichedMeta?.matchedSlaPolicy ?? req.sla?.policyCode ?? "SLA_STANDARD")}
            </code>
            <code className="rounded bg-white px-2 py-0.5 ring-1 ring-slate-200 text-slate-700">
              {isZh ? "来源目录：" : "Catalog: "}
              {req.catalogItemName[locale]} ({req.category})
            </code>
          </div>
        </div>

        {/* Enriched End-User Requester Strip */}
        <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600">
              <UserCircle2 className="h-5 w-5" />
            </span>
            <div>
              <div className="text-[11px] text-slate-400">{isZh ? "申请人（最终用户）" : "End-User Requester"}</div>
              <div className="font-semibold text-blue-700">{req.requesterName}</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-slate-600">
            <Mail className="h-3.5 w-3.5 text-slate-400" />
            {req.requesterEmail || "—"}
          </span>
          <span className="inline-flex items-center gap-1 text-slate-600">
            <Phone className="h-3.5 w-3.5 text-slate-400" />
            {req.requesterPhone || "—"}
          </span>
          <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600">
            {req.requesterOrgPath} · {req.requesterSiteRegion}
          </code>
        </div>

        {/* End-User Submitted Questionnaire Answers (including Rich Text HTML!) */}
        <div className="p-5 space-y-3 text-xs">
          <div className="font-bold text-slate-900">
            {isZh ? "最终用户提交的原始服务请求内容（含富文本渲染）" : "Submitted Service Request Content"}
          </div>
          <div className="grid grid-cols-1 gap-3">
            {Object.entries(req.answers ?? {}).map(([k, v]) => {
              const qMeta = detail.catalogItem?.questions.find((q) => q.key === k);
              const str = String(v ?? "");
              const isRich = qMeta?.type === "richtext" || (str.includes("<") && str.includes(">"));
              return (
                <div key={k} className="rounded-xl bg-slate-50/90 p-3.5 ring-1 ring-slate-200/70">
                  <div className="text-[11px] font-semibold text-slate-500">
                    {qMeta ? <BilingualText value={qMeta.label} locale={locale} /> : k}
                  </div>
                  {isRich ? (
                    <RichTextViewer html={str} className="mt-1.5 rounded-lg bg-white p-3 ring-1 ring-slate-200/60" />
                  ) : (
                    <div className="mt-1 text-slate-900 font-medium">{str || "—"}</div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Resolution Note */}
          <div className="rounded-xl bg-emerald-50/50 p-3.5 ring-1 ring-emerald-200/70">
            <div className="mb-1 flex items-center justify-between">
              <span className="font-semibold text-emerald-900">{isZh ? "IT 履约交付说明 (同步展示给最终用户)" : "Resolution Note"}</span>
              {!editingRes && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftRes(req.resolutionNote);
                    setEditingRes(true);
                  }}
                  className="inline-flex items-center gap-1 text-emerald-700 hover:underline cursor-pointer"
                >
                  <Edit3 className="h-3 w-3" />
                  <span>{isZh ? "编辑" : "Edit"}</span>
                </button>
              )}
            </div>
            {editingRes ? (
              <div className="space-y-2">
                <textarea
                  rows={3}
                  value={draftRes}
                  onChange={(e) => setDraftRes(e.target.value)}
                  className="w-full rounded-lg border border-emerald-300 bg-white p-2 text-xs"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleUpdateIT({ resolutionNote: draftRes })}
                    className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white cursor-pointer"
                  >
                    {isZh ? "保存" : "Save"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingRes(false)}
                    className="rounded-lg bg-white px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200 cursor-pointer"
                  >
                    {isZh ? "取消" : "Cancel"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-slate-700">{req.resolutionNote || (isZh ? "点击右上角填写交付结果说明..." : "No resolution note yet.")}</div>
            )}
          </div>

          {/* Universal Associated Tasks (Reusable Task Module) */}
          {accessToken && (
            <div className="rounded-xl bg-slate-50/80 p-3.5 ring-1 ring-slate-200/70">
              <TaskManagerSection
                token={accessToken}
                moduleKey="service_request"
                recordId={req.id}
                recordNo={req.requestNo}
                locale={locale}
                currentUserId={profile?.userId}
                readOnly={req.state === "CLOSED"}
              />
            </div>
          )}

          {/* Universal Attachments (<=5 files, <20MB) */}
          <div className="rounded-xl bg-slate-50/80 p-3.5 ring-1 ring-slate-200/70">
            <AttachmentSection
              token={accessToken}
              entityType="service_request"
              recordId={req.id}
              locale={locale}
              readOnly={req.state === "CLOSED"}
              compact
            />
          </div>
        </div>

        {/* Assignee & Support Group Strip */}
        <div className="px-5 py-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 text-indigo-700">
                <UserCheck className="h-5 w-5" />
              </span>
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "受理工程师 & 支持组" : "Assigned Engineer & Group"}</div>
                <div className="font-semibold text-blue-700">
                  <BilingualText value={req.assigneeName} locale={locale} /> ·{" "}
                  <BilingualText value={req.supportGroupName} locale={locale} />
                </div>
              </div>
            </div>
            <div className="flex gap-2">
              {profile && req.assigneeUserId !== profile.userId && (
                <button
                  type="button"
                  onClick={() => void handleUpdateIT({ assigneeUserId: profile.userId })}
                  className="rounded-lg bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 cursor-pointer"
                >
                  {isZh ? "指派给我" : "Assign to me"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditingAssignee((v) => !v)}
                className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                {isZh ? "改派" : "Reassign"}
              </button>
            </div>
          </div>
          {editingAssignee && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
              <SearchableUserSelect
                users={(assigneesQuery.data?.data.users ?? []).map((u) => ({
                  id: u.userId,
                  name: u.displayName[locale] || u.username,
                  username: u.username,
                }))}
                selectedId={req.assigneeUserId}
                emptyOptionLabel={isZh ? "搜索选择受理工程师..." : "Search engineer..."}
                onSelectUser={(u) => {
                  if (u) void handleUpdateIT({ assigneeUserId: u.id });
                }}
              />
              <select
                value={req.supportGroupId}
                onChange={(e) => void handleUpdateIT({ supportGroupId: Number(e.target.value) })}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                {(assigneesQuery.data?.data.supportGroups ?? []).map((g) => (
                  <option key={g.id} value={g.id}>{g.name[locale]}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* RIGHT 35%: Collaboration Stream (Public -> End User vs Internal -> IT Only) & SLA Triggers */}
      <aside className="lg:col-span-4 space-y-4">
        <FormlessCard className="p-4">
          <div className="mb-3 grid grid-cols-3 rounded-xl bg-slate-100 p-1 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setRightTab("activity")}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 cursor-pointer ${
                rightTab === "activity" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>{isZh ? "协同日志" : "Activity"}</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("audit")}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 cursor-pointer ${
                rightTab === "audit" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600"
              }`}
            >
              <span>{isZh ? "审计日志" : "Audit"}</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("sla")}
              className={`inline-flex items-center justify-center gap-1 rounded-lg py-1.5 cursor-pointer ${
                rightTab === "sla" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              <span>{isZh ? "SLA 触发器" : "SLA"}</span>
            </button>
          </div>

          {rightTab === "audit" ? (
            <div className="max-h-[540px] overflow-y-auto pr-1">
              {accessToken && (
                <AuditTrailTimeline
                  token={accessToken}
                  moduleKey="service_request"
                  recordId={req.id}
                  locale={locale}
                  timezone={profile?.timezoneResolved.effectiveTimezone}
                />
              )}
            </div>
          ) : rightTab === "activity" ? (
            <div className="space-y-3 text-xs">
              <form onSubmit={handlePostActivity} className="space-y-2">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCommentVis("PUBLIC")}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                      commentVis === "PUBLIC" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {isZh ? "公开回复（最终用户可见）" : "Public Reply"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCommentVis("INTERNAL")}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                      commentVis === "INTERNAL" ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {isZh ? "内部笔记（仅 IT 可见）" : "Internal Note"}
                  </button>
                </div>
                <textarea
                  rows={2}
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={isZh ? "输入回复或内部处理记录..." : "Add reply or internal note..."}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!commentText.trim()}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="h-3 w-3" />
                    <span>{isZh ? "发送" : "Post"}</span>
                  </button>
                </div>
              </form>

              <ol className="space-y-2 max-h-[460px] overflow-y-auto pt-2 border-t border-slate-100">
                {detail.activities.map((a) => (
                  <li
                    key={a.id}
                    className={`rounded-xl p-3 ring-1 ${
                      a.visibility === "INTERNAL"
                        ? "bg-amber-50/70 ring-amber-200"
                        : "bg-slate-50 ring-slate-200/70"
                    }`}
                  >
                    <div className="flex justify-between text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-800">{a.actorName}</span>
                      <span className="font-mono text-[10px]">{formatLocal(a.createdAtUtc)}</span>
                    </div>
                    <p className="mt-1 text-slate-700 leading-relaxed">{a.content}</p>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <div className="space-y-2 text-xs">
              {detail.triggers.map((tr) => (
                <div key={tr.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70">
                  <div>
                    <div className="font-mono font-bold text-slate-800">
                      {tr.triggerType} (v{tr.timerVersion})
                    </div>
                    <div className="font-mono text-[10px] text-slate-400">{tr.fireAtUtc}</div>
                  </div>
                  <StatusBadge tone={tr.status === "FIRED" ? "error" : tr.status === "OBSOLETE" ? "neutral" : "info"}>
                    {tr.status}
                  </StatusBadge>
                </div>
              ))}
            </div>
          )}
        </FormlessCard>
      </aside>
    </div>
  );
}
