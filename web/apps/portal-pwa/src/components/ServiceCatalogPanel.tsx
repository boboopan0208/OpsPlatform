import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Flame,
  GitBranch,
  Search,
  ShoppingBag,
  Sparkles,
  X,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  fetchCatalogItems,
  fetchCatalogRequests,
  fetchCmdbTopology,
  submitCatalogRequest,
  type CatalogItemDTO,
  type CatalogQuestionSpecDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { CmdbClassIcon } from "./cmdbIcons";

function isQuestionVisible(q: CatalogQuestionSpecDTO, answers: Record<string, unknown>): boolean {
  if (!q.showWhen) return true;
  const val = answers[q.showWhen.field];
  if (val === undefined || val === null) return false;
  return String(val) === String(q.showWhen.equals);
}

export function ServiceCatalogPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken, openWorkflowInstance, setActiveSection } = useShellStore();
  const isZh = locale === "zh-CN";

  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [searchText, setSearchText] = useState("");

  // Dynamic Questionnaire Modal state
  const [activeItem, setActiveItem] = useState<CatalogItemDTO | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [selectedCiId, setSelectedCiId] = useState<number>(3206);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<{
    requestNo: string;
    workflowInstanceId: string;
    incidentId: string;
  } | null>(null);

  const itemsQuery = useQuery({
    queryKey: ["catalog-items", accessToken],
    queryFn: () => fetchCatalogItems(accessToken!),
    enabled: Boolean(accessToken),
  });

  const requestsQuery = useQuery({
    queryKey: ["catalog-requests", accessToken],
    queryFn: () => fetchCatalogRequests(accessToken!),
    enabled: Boolean(accessToken),
  });

  const topoQuery = useQuery({
    queryKey: ["cmdb-topology", accessToken],
    queryFn: () => fetchCmdbTopology(accessToken!),
    enabled: Boolean(accessToken) && Boolean(activeItem),
  });

  const items = itemsQuery.data?.data.items ?? [];
  const requests = requestsQuery.data?.data.requests ?? [];

  const categories = useMemo(() => {
    const set = new Set(items.map((i) => i.category));
    return ["ALL", ...Array.from(set)];
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return items.filter((it) => {
      if (categoryFilter !== "ALL" && it.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        it.name["zh-CN"].toLowerCase().includes(q) ||
        it.name["en-US"].toLowerCase().includes(q) ||
        it.description["zh-CN"].toLowerCase().includes(q) ||
        it.code.toLowerCase().includes(q)
      );
    });
  }, [items, categoryFilter, searchText]);

  const catLabel = (cat: string) => {
    const map: Record<string, [string, string]> = {
      ALL: ["全部服务", "All Services"],
      DATABASE: ["数据库服务", "Database"],
      NETWORK: ["网络与安全", "Network & Sec"],
      INCIDENT: ["应急与故障", "Emergency"],
      ACCESS: ["权限与接入", "Access & IAM"],
    };
    const pair = map[cat];
    if (!pair) return cat;
    return isZh ? pair[0] : pair[1];
  };

  const openQuestionnaire = (item: CatalogItemDTO) => {
    const initAnswers: Record<string, unknown> = {};
    for (const q of item.questions) {
      if (q.defaultValue !== undefined) {
        initAnswers[q.key] = q.defaultValue;
      }
    }
    setAnswers(initAnswers);
    setSelectedCiId(3206);
    setSubmitError(null);
    setActiveItem(item);
  };

  const handleSubmitQuestionnaire = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !activeItem) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await submitCatalogRequest(accessToken, {
        catalogItemId: activeItem.id,
        primaryCiId: selectedCiId,
        answers,
      });
      const req = res.data.result.request;
      setLastSubmitted({
        requestNo: req.requestNo,
        workflowInstanceId: req.workflowInstanceId,
        incidentId: req.incidentId,
      });
      setActiveItem(null);
      void queryClient.invalidateQueries({ queryKey: ["catalog-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["workflow-instances"] });
      void queryClient.invalidateQueries({ queryKey: ["workflow-tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["incidents-list"] });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* BMC DWPC Hero Header & Search */}
      <div className="rounded-3xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-6 py-6 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-sky-300">
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>{isZh ? "类 BMC DWPC 企业智能运维服务商城" : "BMC DWPC-Style AIOps Service Catalog"}</span>
            </div>
            <h2 className="text-xl font-bold tracking-tight">
              {isZh ? "您需要哪项运维服务或变更支持？" : "What IT or Operations Service Do You Need?"}
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              {isZh
                ? "所有服务目录均由动态条件问卷（showWhen）驱动，提交后自动关联 CMDB 拓扑、生成事件/SLA 并拉起不可变版本 7 节点审批与自动化履约流程。"
                : "Dynamic conditional questionnaires automatically link CMDB CIs, start SLA tracking, and launch immutable 7-node fulfillment workflows."}
            </p>
          </div>

          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={isZh ? "搜索数据库扩容、防火墙、堡垒机..." : "Search DB scale, firewall, bastion..."}
              className="w-full rounded-2xl bg-white/95 pl-10 pr-4 py-2.5 text-xs text-slate-900 shadow-inner focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
          </div>
        </div>

        {/* Category Pills */}
        <div className="mt-4 flex flex-wrap gap-2">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                categoryFilter === cat
                  ? "bg-white text-slate-900 shadow-xs"
                  : "bg-white/10 text-slate-200 hover:bg-white/20"
              }`}
            >
              {catLabel(cat)}
            </button>
          ))}
        </div>
      </div>

      {/* Post-Submit Confirmation Banner */}
      {lastSubmitted && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-emerald-50 px-5 py-3.5 text-xs text-emerald-900 ring-1 ring-emerald-200">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
            <div>
              <div className="font-bold">
                {isZh
                  ? `服务请求 ${lastSubmitted.requestNo} 提交成功！已自动启动 7 节点履约流程。`
                  : `Service Request ${lastSubmitted.requestNo} submitted! 7-node workflow started.`}
              </div>
              <div className="text-[11px] text-emerald-700 mt-0.5">
                {lastSubmitted.incidentId !== "0"
                  ? isZh
                    ? "已同步生成关联运维事件单并启动免轮询 SLA 计时器。"
                    : "Linked Incident & zero-polling SLA tracker created."
                  : isZh
                    ? "极速自动审批流已进入审批人待办队列。"
                    : "Fast-track approval task dispatched to approvers."}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {lastSubmitted.workflowInstanceId !== "0" && (
              <button
                type="button"
                onClick={() => openWorkflowInstance(lastSubmitted.workflowInstanceId)}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <GitBranch className="h-3.5 w-3.5" />
                <span>{isZh ? "立即查看流程与审批" : "Open Live Workflow"}</span>
              </button>
            )}
            {lastSubmitted.incidentId !== "0" && (
              <button
                type="button"
                onClick={() => setActiveSection("incidents")}
                className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 font-semibold text-slate-700 ring-1 ring-emerald-200 hover:bg-emerald-100 cursor-pointer"
              >
                <Flame className="h-3.5 w-3.5 text-rose-500" />
                <span>{isZh ? "查看关联事件单" : "View Incident"}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* DWPC Service Cards Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {filteredItems.map((item) => (
          <FormlessCard
            key={item.id}
            interactive
            className="p-5 flex flex-col justify-between gap-4 hover:ring-indigo-300"
          >
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70">
                    <CmdbClassIcon iconKey={item.iconKey} className="h-5 w-5" />
                  </span>
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                        {catLabel(item.category)}
                      </span>
                      <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-700">
                        {item.defaultPriority}
                      </span>
                    </div>
                    <h3 className="mt-1 text-sm font-bold text-slate-900">
                      <BilingualText value={item.name} locale={locale} />
                    </h3>
                  </div>
                </div>
                <code className="text-[10px] font-mono text-slate-400">{item.code}</code>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                <BilingualText value={item.description} locale={locale} />
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-amber-500" />
                  <BilingualText value={item.slaHint} locale={locale} />
                </span>
                <span className="font-mono text-[10px] text-indigo-600">
                  · {item.questions.length} {isZh ? "项动态问卷" : "dynamic fields"}
                </span>
              </div>

              <button
                type="button"
                onClick={() => openQuestionnaire(item)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition cursor-pointer"
              >
                <span>{isZh ? "填写动态问卷申请" : "Request Service"}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </FormlessCard>
        ))}
      </div>

      {/* Submitted Service Requests Tracking Table */}
      <FormlessCard
        className="p-5"
        title={isZh ? `我的服务请求与履约追踪 (${requests.length})` : `My Service Requests (${requests.length})`}
        subtitle={
          isZh
            ? "实时同步 7 节点混合流程引擎状态，点击右侧按钮直接进入实时流程图与审批中心"
            : "Live fulfillment status synchronized with the 7-node workflow engine"
        }
      >
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500">
              <tr>
                <th className="px-3 py-2">{isZh ? "请求单号" : "Request No"}</th>
                <th className="px-3 py-2">{isZh ? "服务目录项" : "Catalog Service"}</th>
                <th className="px-3 py-2">{isZh ? "申请标题" : "Title"}</th>
                <th className="px-3 py-2">{isZh ? "优先级" : "Priority"}</th>
                <th className="px-3 py-2">{isZh ? "流程状态" : "Workflow State"}</th>
                <th className="px-3 py-2 text-right">{isZh ? "追踪与审批" : "Actions"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {requests.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="px-3 py-2.5 font-mono font-bold text-indigo-700">{r.requestNo}</td>
                  <td className="px-3 py-2.5 text-slate-700">
                    <BilingualText value={r.catalogItemName} locale={locale} />
                  </td>
                  <td className="px-3 py-2.5 font-medium text-slate-900">{r.title}</td>
                  <td className="px-3 py-2.5">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                      {r.priority}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusBadge
                      tone={
                        r.workflowState === "COMPLETED"
                          ? "ok"
                          : r.workflowState === "REJECTED"
                            ? "error"
                            : "info"
                      }
                    >
                      {r.workflowState || r.state}
                    </StatusBadge>
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    {r.workflowInstanceId !== "0" && (
                      <button
                        type="button"
                        onClick={() => openWorkflowInstance(r.workflowInstanceId)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                      >
                        <GitBranch className="h-3 w-3" />
                        <span>{isZh ? "查看流程进度" : "Track Flow"}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </FormlessCard>

      {/* Dynamic Conditional Questionnaire Modal */}
      {activeItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitQuestionnaire}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-900/10 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-indigo-600">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{isZh ? "动态条件问卷引擎 (showWhen 实时联动)" : "Dynamic Conditional Questionnaire"}</span>
                </div>
                <h3 className="mt-0.5 text-base font-bold text-slate-900">
                  <BilingualText value={activeItem.name} locale={locale} />
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveItem(null)}
                className="rounded-xl p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {submitError && (
              <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 ring-1 ring-rose-200">
                {submitError}
              </div>
            )}

            <div className="space-y-3.5 text-xs">
              {/* Linked CMDB CI Picker */}
              <label className="block">
                <span className="font-semibold text-slate-700">
                  {isZh ? "关联目标 CMDB 配置项（用于拓扑会签自动寻人）" : "Target CMDB CI (Topology Approver Traversal)"}
                </span>
                <select
                  value={selectedCiId}
                  onChange={(e) => setSelectedCiId(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <option value={0}>— {isZh ? "不关联配置项" : "None"} —</option>
                  {(topoQuery.data?.data.graph.nodes ?? []).map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.ciCode} · {n.name[locale]}
                    </option>
                  ))}
                </select>
              </label>

              {/* Dynamic Conditional Questions */}
              {activeItem.questions.map((q) => {
                if (!isQuestionVisible(q, answers)) return null;
                const val = answers[q.key] ?? "";
                return (
                  <div
                    key={q.key}
                    className={`rounded-2xl p-3.5 ring-1 transition ${
                      q.showWhen
                        ? "bg-indigo-50/50 ring-indigo-200/80"
                        : "bg-slate-50/70 ring-slate-200/70"
                    }`}
                  >
                    <label className="block">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800">
                          <BilingualText value={q.label} locale={locale} />
                          {q.required && <span className="text-rose-600 ml-1">*</span>}
                        </span>
                        {q.showWhen && (
                          <span className="rounded bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700">
                            showWhen: {q.showWhen.field}=={String(q.showWhen.equals)}
                          </span>
                        )}
                      </div>

                      {q.type === "select" ? (
                        <select
                          required={q.required}
                          value={String(val)}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                        >
                          {(q.options ?? []).map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label[locale]}
                            </option>
                          ))}
                        </select>
                      ) : q.type === "textarea" ? (
                        <textarea
                          rows={3}
                          required={q.required}
                          value={String(val)}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                          placeholder={q.placeholder?.[locale]}
                          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                        />
                      ) : q.type === "number" ? (
                        <input
                          type="number"
                          required={q.required}
                          value={String(val)}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: Number(e.target.value) }))}
                          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono"
                        />
                      ) : (
                        <input
                          type="text"
                          required={q.required}
                          value={String(val)}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                          placeholder={q.placeholder?.[locale]}
                          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                        />
                      )}
                    </label>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
              <span className="font-mono text-[11px] text-slate-400">
                Workflow: {activeItem.workflowKey}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveItem(null)}
                  className="rounded-xl bg-slate-100 px-4 py-2 font-medium text-slate-700 cursor-pointer"
                >
                  {isZh ? "取消" : "Cancel"}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? isZh ? "提交并启动流程..." : "Launching..."
                    : isZh ? "提交申请并拉起流程" : "Submit & Launch Workflow"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
