import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Edit3,
  ExternalLink,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createChange,
  fetchChangeDetail,
  fetchChangePolicies,
  fetchChanges,
  fetchCmdbTopology,
  fetchWorkflowDefinitions,
  removeChangeStagedCI,
  stageChangeCIAttributes,
  submitChangeWorkflow,
  transitionChangeState,
  upsertChangePolicy,
  type ChangeCategory,
  type ChangeCategoryPolicyDTO,
  type CISnapshotDTO,
  type StagedCIChangeDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

const CATEGORY_BADGE: Record<ChangeCategory, { zh: string; en: string; cls: string }> = {
  EMERGENCY: { zh: "紧急变更", en: "EMERGENCY", cls: "bg-rose-600 text-white" },
  NORMAL: { zh: "常规变更", en: "NORMAL", cls: "bg-indigo-600 text-white" },
  STANDARD: { zh: "标准变更", en: "STANDARD", cls: "bg-emerald-600 text-white" },
};

const STATE_LABEL: Record<string, { zh: string; tone: "ok" | "warn" | "error" | "info" | "neutral" }> = {
  DRAFT: { zh: "草稿 (DRAFT)", tone: "neutral" },
  ASSESS: { zh: "评估中 (ASSESS)", tone: "info" },
  CAB_APPROVAL: { zh: "审批中 (CAB)", tone: "warn" },
  SCHEDULED: { zh: "已排期 (SCHEDULED)", tone: "info" },
  IMPLEMENTING: { zh: "实施中 (IMPLEMENTING)", tone: "warn" },
  PIR_REVIEW: { zh: "复盘验收 (PIR)", tone: "info" },
  CLOSED: { zh: "已成功关闭 (CLOSED)", tone: "ok" },
  ROLLED_BACK: { zh: "已回退 (ROLLED_BACK)", tone: "error" },
  CANCELLED: { zh: "已取消 (CANCELLED)", tone: "neutral" },
};

export function ChangeManagementPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, openWorkflowInstance, setActiveSection } = useShellStore();
  const isZh = locale === "zh-CN";

  const isAdmin = Boolean(
    profile?.bindings?.some((b) => b.roleCode === "TENANT_ADMIN" || b.roleCode === "SUPER_ADMIN"),
  );

  const [subTab, setSubTab] = useState<"changes" | "policies">("changes");
  const [catFilter, setCatFilter] = useState<string>("");
  const [selectedChangeId, setSelectedChangeId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Create Change Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newCat, setNewCat] = useState<ChangeCategory>("NORMAL");
  const [newImplPlan, setNewImplPlan] = useState("");
  const [newRollback, setNewRollback] = useState("");
  const [newInitialCI, setNewInitialCI] = useState<number>(0);

  // Stage CI Attributes Modal (writes strictly to chg_ci_attr_staging, NOT cmdb_ci_instance!)
  const [stageModalOpen, setStageModalOpen] = useState(false);
  const [stageCIId, setStageCIId] = useState<number>(0);
  const [stageNameZh, setStageNameZh] = useState("");
  const [stageNameEn, setStageNameEn] = useState("");
  const [stageLifecycle, setStageLifecycle] = useState("ACTIVE");
  const [stageEnvTier, setStageEnvTier] = useState("PROD");
  const [stageSiteRegion, setStageSiteRegion] = useState("CN-EAST");
  const [stageCustomPairs, setStageCustomPairs] = useState<{ key: string; value: string }[]>([]);
  const [newCustomKey, setNewCustomKey] = useState("");
  const [newCustomVal, setNewCustomVal] = useState("");

  // Policy Config Editor state
  const [policyDrafts, setPolicyDrafts] = useState<Record<string, ChangeCategoryPolicyDTO>>({});

  const policiesQuery = useQuery({
    queryKey: ["change-policies", accessToken],
    queryFn: () => fetchChangePolicies(accessToken!),
    enabled: Boolean(accessToken),
  });
  const changesQuery = useQuery({
    queryKey: ["changes-list", accessToken, catFilter],
    queryFn: () => fetchChanges(accessToken!, catFilter || undefined),
    enabled: Boolean(accessToken),
  });
  const topoQuery = useQuery({
    queryKey: ["cmdb-topology", accessToken],
    queryFn: () => fetchCmdbTopology(accessToken!),
    enabled: Boolean(accessToken),
  });
  const wfDefsQuery = useQuery({
    queryKey: ["workflow-definitions", accessToken],
    queryFn: () => fetchWorkflowDefinitions(accessToken!),
    enabled: Boolean(accessToken),
  });

  const policies = policiesQuery.data?.data.policies ?? [];
  const changes = changesQuery.data?.data.changes ?? [];
  const cmdbNodes = topoQuery.data?.data.graph.nodes ?? [];
  const wfKeys = Array.from(new Set((wfDefsQuery.data?.data.definitions ?? []).map((d) => d.defKey)));

  useEffect(() => {
    if (policies.length > 0 && Object.keys(policyDrafts).length === 0) {
      const m: Record<string, ChangeCategoryPolicyDTO> = {};
      for (const p of policies) m[p.category] = p;
      setPolicyDrafts(m);
    }
  }, [policies, policyDrafts]);

  useEffect(() => {
    if (!selectedChangeId && changes.length > 0) {
      setSelectedChangeId(changes[0].id);
    }
  }, [changes, selectedChangeId]);

  const detailQuery = useQuery({
    queryKey: ["change-detail", accessToken, selectedChangeId],
    queryFn: () => fetchChangeDetail(accessToken!, selectedChangeId!),
    enabled: Boolean(accessToken) && Boolean(selectedChangeId),
  });

  const detail = detailQuery.data?.data.detail;
  const stagedCis = detail?.stagedCis ?? [];
  const impactedServices = detail?.impactedServices ?? [];
  const conflicts = detail?.conflicts ?? [];
  const allowedNextStates = detail?.change.allowedNextStates ?? [];

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["changes-list"] });
    void queryClient.invalidateQueries({ queryKey: ["change-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["change-policies"] });
    void queryClient.invalidateQueries({ queryKey: ["cmdb-topology"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-instances"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-tasks"] });
  };

  const handleCreateChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newTitle.trim()) return;
    setBanner(null);
    try {
      const res = await createChange(accessToken, {
        title: newTitle.trim(),
        description: newDesc.trim(),
        category: newCat,
        implementationPlan: newImplPlan.trim() || "按标准操作手册分步实施",
        rollbackPlan: newRollback.trim() || "触发回退并作废 CMDB 变更暂存属性",
        initialCiIds: newInitialCI > 0 ? [newInitialCI] : [],
      });
      setCreateOpen(false);
      setNewTitle("");
      setNewDesc("");
      setNewImplPlan("");
      setNewRollback("");
      setNewInitialCI(0);
      setSelectedChangeId(res.data.detail.change.id);
      setBanner({
        tone: "ok",
        text: isZh
          ? `已创建 ${CATEGORY_BADGE[newCat].zh} ${res.data.detail.change.changeNo}，自动绑定流程：${res.data.detail.change.workflowKey}`
          : `Created ${res.data.detail.change.changeNo} bound to ${res.data.detail.change.workflowKey}`,
      });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Create change failed" });
    }
  };

  const openStageModalForCI = (ciId: number, existing?: StagedCIChangeDTO) => {
    const node = cmdbNodes.find((n) => n.id === ciId);
    setStageCIId(ciId);
    if (existing) {
      setStageNameZh(existing.stagedPatch.name?.["zh-CN"] || existing.beforeSnapshot.name?.["zh-CN"] || "");
      setStageNameEn(existing.stagedPatch.name?.["en-US"] || existing.beforeSnapshot.name?.["en-US"] || "");
      setStageLifecycle(existing.stagedPatch.lifecycleStatus || existing.beforeSnapshot.lifecycleStatus || "ACTIVE");
      setStageEnvTier(existing.stagedPatch.envTier || existing.beforeSnapshot.envTier || "PROD");
      setStageSiteRegion(existing.stagedPatch.siteRegion || existing.beforeSnapshot.siteRegion || "CN-EAST");
      const merged = { ...(existing.beforeSnapshot.customFields ?? {}), ...(existing.stagedPatch.customFields ?? {}) };
      setStageCustomPairs(Object.entries(merged).map(([key, val]) => ({ key, value: String(val ?? "") })));
    } else if (node) {
      setStageNameZh(node.name["zh-CN"]);
      setStageNameEn(node.name["en-US"]);
      setStageLifecycle(node.lifecycleStatus || "ACTIVE");
      setStageEnvTier(node.envTier || "PROD");
      setStageSiteRegion(node.siteRegion || "CN-EAST");
      setStageCustomPairs(
        Object.entries(node.customFields ?? {}).map(([key, val]) => ({ key, value: String(val ?? "") })),
      );
    } else {
      setStageNameZh("");
      setStageNameEn("");
      setStageLifecycle("ACTIVE");
      setStageEnvTier("PROD");
      setStageSiteRegion("CN-EAST");
      setStageCustomPairs([]);
    }
    setStageModalOpen(true);
  };

  const handleSaveStagedCI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !selectedChangeId || stageCIId <= 0) return;
    const cf: Record<string, unknown> = {};
    for (const p of stageCustomPairs) {
      if (!p.key.trim()) continue;
      const num = Number(p.value);
      cf[p.key.trim()] = p.value.trim() !== "" && !Number.isNaN(num) && /^\d+(\.\d+)?$/.test(p.value.trim()) ? num : p.value;
    }
    const patch: CISnapshotDTO = {
      name: { "zh-CN": stageNameZh.trim(), "en-US": stageNameEn.trim() || stageNameZh.trim() },
      lifecycleStatus: stageLifecycle,
      envTier: stageEnvTier,
      siteRegion: stageSiteRegion,
      customFields: cf,
    };
    try {
      await stageChangeCIAttributes(accessToken, selectedChangeId, { ciId: stageCIId, patch });
      setStageModalOpen(false);
      setBanner({
        tone: "ok",
        text: isZh
          ? "已将修改后的 CI 属性写入「变更临时暂存表 (STAGED)」！CMDB 生产库尚未修改，待变更流程成功关闭后再原子提交。"
          : "Staged CI attribute modifications in temporary table. Production CMDB remains untouched until Change completes.",
      });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Stage CI failed" });
    }
  };

  const handleSubmitWorkflow = async () => {
    if (!accessToken || !selectedChangeId) return;
    try {
      const res = await submitChangeWorkflow(accessToken, selectedChangeId);
      setBanner({
        tone: "ok",
        text: isZh
          ? `已按类别策略启动审批流 ${res.data.detail.change.workflowKey}，当前状态：${res.data.detail.change.state}`
          : `Launched category workflow ${res.data.detail.change.workflowKey}`,
      });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Submit workflow failed" });
    }
  };

  const handleTransition = async (targetState: string) => {
    if (!accessToken || !selectedChangeId) return;
    try {
      const res = await transitionChangeState(accessToken, selectedChangeId, targetState);
      if (targetState === "CLOSED") {
        setBanner({
          tone: "ok",
          text: isZh
            ? `✅ 变更单 ${res.data.detail.change.changeNo} 已成功关闭！临时暂存表中的 ${(res.data.detail.stagedCis ?? []).length} 项 CI 属性修改已原子写回 CMDB 生产库！`
            : `Change ${res.data.detail.change.changeNo} CLOSED and staged CI attributes atomically committed to production CMDB!`,
        });
      } else if (targetState === "ROLLED_BACK" || targetState === "CANCELLED") {
        setBanner({
          tone: "ok",
          text: isZh
            ? `🛡️ 变更单已转为 ${targetState}，临时暂存表属性已作废，CMDB 生产库零污染！`
            : `Change marked ${targetState}; staged CI edits discarded without touching CMDB.`,
        });
      } else {
        setBanner({
          tone: "ok",
          text: isZh ? `变更状态已推进至 ${targetState}（CI 变更仍保留在暂存表，尚未写回 CMDB）。` : `Change moved to ${targetState}.`,
        });
      }
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Transition failed" });
    }
  };

  const handleSavePolicy = async (cat: ChangeCategory) => {
    const p = policyDrafts[cat];
    if (!accessToken || !p) return;
    try {
      await upsertChangePolicy(accessToken, {
        category: cat,
        workflowKey: p.workflowKey,
        autoApprove: p.autoApprove,
        requireCab: p.requireCab,
        defaultRiskLevel: p.defaultRiskLevel,
        leadTimeHours: p.leadTimeHours,
      });
      setBanner({
        tone: "ok",
        text: isZh
          ? `已保存「${CATEGORY_BADGE[cat].zh}」类别流程配置 -> 绑定工作流 ${p.workflowKey}`
          : `Saved ${cat} policy -> ${p.workflowKey}`,
      });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Save policy failed" });
    }
  };

  const selectedPolicyForCreate = policies.find((p) => p.category === newCat);

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3 shadow-xs ring-1 ring-slate-900/[0.06]">
        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold gap-1">
          <button
            type="button"
            onClick={() => setSubTab("changes")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              subTab === "changes" ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>{isZh ? `变更管控与 CMDB 暂存工作台 (${changes.length})` : `Change & CMDB Staging (${changes.length})`}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("policies")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              subTab === "policies" ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>{isZh ? "变更分类与流程绑定配置 (紧急/常规/标准)" : "Category Workflow Policies"}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isZh ? "新建变更单" : "New Change"}</span>
          </button>
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{isZh ? "刷新" : "Refresh"}</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold ring-1 ${
            banner.tone === "ok"
              ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
              : "bg-rose-50 text-rose-800 ring-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: CHANGE WORKBENCH + TRANSACTIONAL CMDB CI ATTRIBUTE STAGING     */}
      {/* ===================================================================== */}
      {subTab === "changes" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {/* Left 4 cols: Filter + Change List */}
          <div className="lg:col-span-4 space-y-3">
            <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white p-2.5 ring-1 ring-slate-200/80 text-xs">
              {[
                ["", isZh ? "全部类别" : "All"],
                ["EMERGENCY", isZh ? "紧急" : "Emergency"],
                ["NORMAL", isZh ? "常规" : "Normal"],
                ["STANDARD", isZh ? "标准" : "Standard"],
              ].map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setCatFilter(val)}
                  className={`rounded-lg px-2.5 py-1 font-semibold transition cursor-pointer ${
                    catFilter === val ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
              {changes.map((c) => {
                const cb = CATEGORY_BADGE[c.category] ?? CATEGORY_BADGE.NORMAL;
                const sl = STATE_LABEL[c.state] ?? { zh: c.state, tone: "neutral" as const };
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedChangeId(c.id)}
                    className={`w-full rounded-2xl bg-white p-4 text-left transition ring-1 cursor-pointer space-y-2 ${
                      selectedChangeId === c.id
                        ? "ring-2 ring-indigo-600 shadow-sm"
                        : "ring-slate-200 hover:ring-indigo-300"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${cb.cls}`}>
                          {isZh ? cb.zh : cb.en}
                        </span>
                        <code className="font-mono text-xs font-bold text-indigo-700">{c.changeNo}</code>
                      </div>
                      <StatusBadge tone={sl.tone}>{isZh ? sl.zh : c.state}</StatusBadge>
                    </div>
                    <div className="text-xs font-bold text-slate-900 line-clamp-2">{c.title}</div>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Database className="h-3 w-3 text-indigo-500" />
                        {c.stagedCiCount} CI{" "}
                        {c.cmdbCommitted ? (
                          <strong className="text-emerald-700">· 已写入 CMDB</strong>
                        ) : (
                          <strong className="text-amber-700">· 暂存表</strong>
                        )}
                      </span>
                      <span className="font-mono text-[10px]">
                        风险:{c.riskLevel} · 爆炸半径:{c.blastRadiusCount}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right 8 cols: Change Detail + CMDB Staging Commit Center */}
          <div className="lg:col-span-8 space-y-4">
            {detail ? (
              <>
                <FormlessCard className="p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${(CATEGORY_BADGE[detail.change.category] ?? CATEGORY_BADGE.NORMAL).cls}`}>
                          {isZh ? (CATEGORY_BADGE[detail.change.category] ?? CATEGORY_BADGE.NORMAL).zh : detail.change.category}
                        </span>
                        <code className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">
                          {detail.change.changeNo}
                        </code>
                        <StatusBadge tone={(STATE_LABEL[detail.change.state] ?? { tone: "neutral" }).tone}>
                          {isZh ? (STATE_LABEL[detail.change.state]?.zh ?? detail.change.state) : detail.change.state}
                        </StatusBadge>
                        <StatusBadge
                          tone={
                            detail.change.riskLevel === "CRITICAL"
                              ? "error"
                              : detail.change.riskLevel === "HIGH"
                                ? "warn"
                                : "ok"
                          }
                        >
                          {isZh ? `风险 ${detail.change.riskLevel}` : `Risk ${detail.change.riskLevel}`}
                        </StatusBadge>
                      </div>
                      <h2 className="text-base font-bold text-slate-900">{detail.change.title}</h2>
                      <p className="text-xs text-slate-600 leading-relaxed">{detail.change.description}</p>
                    </div>
                  </div>

                  {/* Lifecycle Action & Workflow Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <GitBranch className="h-3.5 w-3.5 text-indigo-600" />
                        <span>{isZh ? "绑定类别流程：" : "Workflow:"}</span>
                        <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold text-indigo-700 ring-1 ring-slate-200">
                          {detail.change.workflowKey}
                        </code>
                      </span>
                      {detail.change.workflowInstanceId && detail.change.workflowInstanceId !== "0" ? (
                        <button
                          type="button"
                          onClick={() => openWorkflowInstance(detail.change.workflowInstanceId)}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>{isZh ? "查看审批流实例" : "Inspect Workflow"}</span>
                        </button>
                      ) : (
                        detail.change.state === "DRAFT" && (
                          <button
                            type="button"
                            onClick={() => void handleSubmitWorkflow()}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                          >
                            <Play className="h-3 w-3" />
                            <span>{isZh ? "发起类别审批流" : "Launch Workflow"}</span>
                          </button>
                        )
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {allowedNextStates.map((ns) => {
                        const isClose = ns === "CLOSED";
                        const isDanger = ns === "ROLLED_BACK" || ns === "CANCELLED";
                        return (
                          <button
                            key={ns}
                            type="button"
                            onClick={() => void handleTransition(ns)}
                            className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold transition cursor-pointer ${
                              isClose
                                ? "bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs"
                                : isDanger
                                  ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                                  : "bg-slate-900 text-white hover:bg-slate-800"
                            }`}
                          >
                            {isClose && <CheckCircle2 className="h-3.5 w-3.5" />}
                            {isDanger && <RotateCcw className="h-3.5 w-3.5" />}
                            <span>
                              {isClose
                                ? isZh
                                  ? "验收完成并提交至 CMDB"
                                  : "Close & Commit to CMDB"
                                : isZh
                                  ? `推进至 ${STATE_LABEL[ns]?.zh ?? ns}`
                                  : ns}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Transactional CMDB Staging Guarantee Banner */}
                  <div
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 ring-1 text-xs ${
                      detail.change.cmdbCommitted
                        ? "bg-emerald-50 text-emerald-900 ring-emerald-200"
                        : detail.change.state === "ROLLED_BACK" || detail.change.state === "CANCELLED"
                          ? "bg-slate-100 text-slate-700 ring-slate-200"
                          : "bg-amber-50/90 text-amber-950 ring-amber-200"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {detail.change.cmdbCommitted ? (
                        <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <ShieldAlert className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="font-bold">
                          {detail.change.cmdbCommitted
                            ? isZh
                              ? "✅ 变更已成功闭环：暂存 CI 属性已原子同步写入 CMDB 生产库！"
                              : "Change Committed: Staged CI attributes atomically updated in Production CMDB!"
                            : detail.change.state === "ROLLED_BACK" || detail.change.state === "CANCELLED"
                              ? isZh
                                ? "🛡️ 变更已取消/回退：所有暂存修改已作废，CMDB 生产库保持原样零污染"
                                : "Change Cancelled/Rolled Back: Production CMDB untouched"
                              : isZh
                                ? "🔒 CMDB 生产库事务隔离保护中：以下被修改的 CI 属性仅写入临时暂存表 (chg_ci_attr_staging)"
                                : "Production CMDB Protected: CI attribute modifications are isolated in chg_ci_attr_staging"}
                        </div>
                        <div className="mt-0.5 text-[11px] opacity-85">
                          {detail.change.cmdbCommitted
                            ? isZh
                              ? `提交时间：${detail.change.cmdbCommittedAtUtc}。可前往 CMDB 拓扑视图核验最新生产属性值。`
                              : `Committed at ${detail.change.cmdbCommittedAtUtc}`
                            : isZh
                              ? "只有当变更流程成功完成并进入「CLOSED」终态时，系统才会把暂存属性原子写回 CMDB 生产表。"
                              : "Production cmdb_ci_instance is updated ONLY when this change completes successfully (CLOSED)."}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection("cmdb")}
                      className="rounded-lg bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer shrink-0"
                    >
                      {isZh ? "前往 CMDB 核验生产库 →" : "Verify in CMDB →"}
                    </button>
                  </div>

                  {/* Staged CI List & Field-Level Before -> After Diff */}
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-bold text-slate-800">
                        {isZh
                          ? `关联配置项与属性修改暂存表 (${stagedCis.length} 项)`
                          : `Associated CIs & Attribute Staging Table (${stagedCis.length})`}
                      </h3>
                      {!detail.change.cmdbCommitted &&
                        detail.change.state !== "ROLLED_BACK" &&
                        detail.change.state !== "CANCELLED" && (
                          <button
                            type="button"
                            onClick={() => openStageModalForCI(cmdbNodes[0]?.id ?? 3210)}
                            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>{isZh ? "关联 CI 并暂存属性修改" : "Link CI & Stage Edits"}</span>
                          </button>
                        )}
                    </div>

                    {stagedCis.length === 0 ? (
                      <div className="rounded-xl bg-slate-50 p-6 text-center text-xs text-slate-400 ring-1 ring-slate-200/70">
                        {isZh ? "尚未关联配置项，点击右上角「关联 CI 并暂存属性修改」添加目标 CI。" : "No CIs staged yet."}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {stagedCis.map((st) => (
                          <div
                            key={st.id}
                            className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200 space-y-2.5 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <code className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                                  {st.ciCode}
                                </code>
                                <span className="font-bold text-slate-900">
                                  <BilingualText value={st.ciName} locale={locale} />
                                </span>
                                <StatusBadge
                                  tone={
                                    st.status === "COMMITTED"
                                      ? "ok"
                                      : st.status === "STAGED"
                                        ? "warn"
                                        : "error"
                                  }
                                >
                                  {st.status === "STAGED"
                                    ? isZh
                                      ? "暂存表待提交 (STAGED)"
                                      : "STAGED"
                                    : st.status === "COMMITTED"
                                      ? isZh
                                        ? "已同步至 CMDB (COMMITTED)"
                                        : "COMMITTED"
                                      : st.status}
                                </StatusBadge>
                              </div>
                              {st.status === "STAGED" && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openStageModalForCI(st.ciId, st)}
                                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 cursor-pointer"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                    <span>{isZh ? "修改暂存属性" : "Edit Staged"}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void removeChangeStagedCI(accessToken!, detail.change.id, st.ciId).then(refreshAll)
                                    }
                                    className="rounded-lg bg-white p-1 text-rose-500 ring-1 ring-rose-200 hover:bg-rose-50 cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Field-by-Field Before -> After Diff */}
                            {st.diffs && st.diffs.length > 0 ? (
                              <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200/80 space-y-1.5">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                  {isZh ? "拟变更属性对比 (生产基线 → 暂存目标值)" : "Attribute Diff (Prod Baseline → Staged Target)"}
                                </div>
                                {st.diffs.map((d, i) => (
                                  <div
                                    key={i}
                                    className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 font-mono text-[11px]"
                                  >
                                    <span className="font-bold text-slate-700 min-w-[140px]">{d.field}</span>
                                    <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through">
                                      {d.before === undefined || d.before === null || d.before === "" ? "(空)" : String(d.before)}
                                    </span>
                                    <ArrowRight className="h-3 w-3 text-slate-400 shrink-0" />
                                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-800">
                                      {String(d.after)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-500">
                                {isZh ? "仅关联该 CI，暂无属性变更；点击「修改暂存属性」可编辑其生产属性。" : "CI linked with no attribute diff yet."}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Topology Blast Radius & Collision Conflicts */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 pt-2 border-t border-slate-100 text-xs">
                    <div className="rounded-xl bg-indigo-50/50 p-3.5 ring-1 ring-indigo-200/70 space-y-1.5">
                      <div className="font-bold text-indigo-900">
                        {isZh
                          ? `CMDB 拓扑爆炸半径 (${impactedServices.length} 个上游受影响节点)`
                          : `CMDB Blast Radius (${impactedServices.length})`}
                      </div>
                      {impactedServices.length === 0 ? (
                        <div className="text-[11px] text-indigo-700/70">{isZh ? "未波及上游核心业务服务。" : "No upstream services impacted."}</div>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {impactedServices.map((sv) => (
                            <span key={sv} className="rounded-md bg-white px-2 py-0.5 text-[10px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
                              {sv}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl bg-rose-50/50 p-3.5 ring-1 ring-rose-200/70 space-y-1.5">
                      <div className="flex items-center gap-1.5 font-bold text-rose-900">
                        <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                        <span>
                          {isZh
                            ? `变更时间窗碰撞冲突 (${conflicts.length})`
                            : `Schedule Collisions (${conflicts.length})`}
                        </span>
                      </div>
                      {conflicts.length === 0 ? (
                        <div className="text-[11px] text-emerald-700 font-medium">
                          {isZh ? "✓ 当前变更窗口内无同 CI 碰撞冲突" : "✓ Zero window collisions detected"}
                        </div>
                      ) : (
                        conflicts.map((cf, i) => (
                          <div key={i} className="rounded-lg bg-white p-2 text-[11px] text-rose-800 ring-1 ring-rose-200">
                            <strong>{cf.conflictingChangeNo}</strong> · {cf.overlapReason} ({cf.plannedWindow})
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Implementation & Rollback Plans */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                      <div className="font-bold text-slate-700 mb-1">{isZh ? "实施计划" : "Implementation Plan"}</div>
                      <p className="whitespace-pre-wrap text-[11px] text-slate-600 leading-relaxed">
                        {detail.change.implementationPlan || "—"}
                      </p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70">
                      <div className="font-bold text-slate-700 mb-1">{isZh ? "回退预案" : "Rollback Plan"}</div>
                      <p className="whitespace-pre-wrap text-[11px] text-slate-600 leading-relaxed">
                        {detail.change.rollbackPlan || "—"}
                      </p>
                    </div>
                  </div>
                </FormlessCard>
              </>
            ) : detailQuery.isError ? (
              <FormlessCard className="p-8 text-center text-xs text-rose-700 bg-rose-50">
                {isZh ? "加载变更详情失败，请确认服务端已重启至最新版并刷新页面。" : "Failed to load change detail."}
              </FormlessCard>
            ) : (
              <FormlessCard className="p-10 text-center text-xs text-slate-400">
                {isZh ? "请在左侧选择一笔变更单，或点击「新建变更单」。" : "Select a change request on the left."}
              </FormlessCard>
            )}
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: CONFIGURABLE CHANGE CATEGORY WORKFLOW POLICIES                 */}
      {/* ===================================================================== */}
      {subTab === "policies" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {(["STANDARD", "NORMAL", "EMERGENCY"] as ChangeCategory[]).map((cat) => {
            const p = policyDrafts[cat];
            if (!p) return null;
            const cb = CATEGORY_BADGE[cat];
            return (
              <FormlessCard key={cat} className="p-5 space-y-3.5 text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div>
                    <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${cb.cls}`}>
                      {isZh ? cb.zh : cb.en}
                    </span>
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      <BilingualText value={p.description} locale={locale} />
                    </p>
                  </div>
                </div>

                <label className="block">
                  <span className="font-semibold text-slate-700">
                    {isZh ? "绑定审批与执行工作流 (workflowKey)" : "Bound Workflow Definition"}
                  </span>
                  <select
                    disabled={!isAdmin}
                    value={p.workflowKey}
                    onChange={(e) =>
                      setPolicyDrafts((prev) => ({ ...prev, [cat]: { ...prev[cat], workflowKey: e.target.value } }))
                    }
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs"
                  >
                    {wfKeys.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="font-semibold text-slate-700">{isZh ? "默认风险等级" : "Default Risk"}</span>
                    <select
                      disabled={!isAdmin}
                      value={p.defaultRiskLevel}
                      onChange={(e) =>
                        setPolicyDrafts((prev) => ({
                          ...prev,
                          [cat]: {
                            ...prev[cat],
                            defaultRiskLevel: e.target.value as ChangeCategoryPolicyDTO["defaultRiskLevel"],
                          },
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                    >
                      <option value="LOW">LOW</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HIGH">HIGH</option>
                      <option value="CRITICAL">CRITICAL</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">{isZh ? "提前申报 (小时)" : "Lead Time (h)"}</span>
                    <input
                      type="number"
                      min={0}
                      disabled={!isAdmin}
                      value={p.leadTimeHours}
                      onChange={(e) =>
                        setPolicyDrafts((prev) => ({
                          ...prev,
                          [cat]: { ...prev[cat], leadTimeHours: Number(e.target.value) },
                        }))
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono"
                    />
                  </label>
                </div>

                <div className="space-y-1.5 pt-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isAdmin}
                      checked={p.autoApprove}
                      onChange={(e) =>
                        setPolicyDrafts((prev) => ({ ...prev, [cat]: { ...prev[cat], autoApprove: e.target.checked } }))
                      }
                    />
                    <span>{isZh ? "允许自动免审直通排期 (Auto-Approve)" : "Auto-Approve to Scheduled"}</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isAdmin}
                      checked={p.requireCab}
                      onChange={(e) =>
                        setPolicyDrafts((prev) => ({ ...prev, [cat]: { ...prev[cat], requireCab: e.target.checked } }))
                      }
                    />
                    <span>{isZh ? "强制经 CAB/ECAB 变更委员会会签" : "Require CAB Approval"}</span>
                  </label>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setActiveSection("workflow")}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                  >
                    {isZh ? "去流程设计器编排 →" : "Open Flow Designer →"}
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleSavePolicy(cat)}
                      className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-600 cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>{isZh ? "保存类别配置" : "Save"}</span>
                    </button>
                  )}
                </div>
              </FormlessCard>
            );
          })}
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 1: CREATE CHANGE REQUEST                                        */}
      {/* ===================================================================== */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleCreateChange}
            className="w-full max-w-xl rounded-3xl bg-white p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-bold text-slate-900">{isZh ? "新建变更请求单" : "New Change Request"}</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(["STANDARD", "NORMAL", "EMERGENCY"] as ChangeCategory[]).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setNewCat(cat)}
                  className={`rounded-xl py-2.5 font-bold transition cursor-pointer ring-1 ${
                    newCat === cat ? `${CATEGORY_BADGE[cat].cls} ring-transparent shadow-sm` : "bg-slate-50 text-slate-700 ring-slate-200"
                  }`}
                >
                  {isZh ? CATEGORY_BADGE[cat].zh : cat}
                </button>
              ))}
            </div>

            {selectedPolicyForCreate && (
              <div className="rounded-xl bg-indigo-50 px-3 py-2 text-[11px] text-indigo-900 ring-1 ring-indigo-200">
                {isZh ? "该分类已配置工作流：" : "Bound workflow:"}{" "}
                <code className="font-mono font-bold">{selectedPolicyForCreate.workflowKey}</code>
                {" · "}
                {selectedPolicyForCreate.autoApprove ? (isZh ? "支持自动免审" : "Auto-Approve") : (isZh ? "需 CAB 审批" : "CAB Required")}
              </div>
            )}

            <label className="block">
              <span className="font-semibold text-slate-700">{isZh ? "变更标题 *" : "Title *"}</span>
              <input
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={isZh ? "例如：扩容核心交易数据库内存至 128G" : "Change summary"}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              />
            </label>

            <label className="block">
              <span className="font-semibold text-slate-700">{isZh ? "变更背景与说明" : "Description"}</span>
              <textarea
                rows={2}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
              />
            </label>

            <label className="block">
              <span className="font-semibold text-slate-700">{isZh ? "初始关联 CMDB 配置项 (可选，创建后可继续多选并暂存属性)" : "Initial CI (Optional)"}</span>
              <select
                value={newInitialCI}
                onChange={(e) => setNewInitialCI(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <option value={0}>— {isZh ? "稍后在详情页关联" : "Link later"} —</option>
                {cmdbNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.ciCode} · {n.name[locale]}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-700">{isZh ? "实施计划" : "Implementation Plan"}</span>
                <textarea
                  rows={2}
                  value={newImplPlan}
                  onChange={(e) => setNewImplPlan(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">{isZh ? "回退预案" : "Rollback Plan"}</span>
                <textarea
                  rows={2}
                  value={newRollback}
                  onChange={(e) => setNewRollback(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-xl bg-slate-100 px-4 py-2 font-medium text-slate-700 cursor-pointer"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                {isZh ? "创建变更单" : "Create Change"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* MODAL 2: STAGE CI ATTRIBUTES EDITOR (WRITES TO TEMPORARY TABLE ONLY!) */}
      {/* ===================================================================== */}
      {stageModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveStagedCI}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {isZh ? "关联 CMDB 配置项 & 暂存属性修改" : "Associate CI & Stage Attribute Changes"}
                </h3>
                <p className="mt-0.5 text-[11px] text-amber-700 font-medium">
                  {isZh
                    ? "🔒 安全机制：此处修改的属性只写入临时暂存表 (chg_ci_attr_staging)，不会直接修改 CMDB 生产库；待变更流程成功关闭后再原子同步。"
                    : "Modifications are stored ONLY in chg_ci_attr_staging until this change closes successfully."}
                </p>
              </div>
              <button type="button" onClick={() => setStageModalOpen(false)} className="text-slate-400 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <label className="block">
              <span className="font-semibold text-slate-700">{isZh ? "选择目标配置项 (CI)" : "Target CI"}</span>
              <select
                value={stageCIId}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  openStageModalForCI(id);
                }}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold"
              >
                {cmdbNodes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.ciCode} · {n.name[locale]} ({n.lifecycleStatus} / {n.envTier})
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-700">{isZh ? "CI 中文名称 (目标值)" : "CI Name (ZH)"}</span>
                <input
                  value={stageNameZh}
                  onChange={(e) => setStageNameZh(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">{isZh ? "CI 英文名称 (目标值)" : "CI Name (EN)"}</span>
                <input
                  value={stageNameEn}
                  onChange={(e) => setStageNameEn(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-700">{isZh ? "生命周期状态" : "Lifecycle Status"}</span>
                <select
                  value={stageLifecycle}
                  onChange={(e) => setStageLifecycle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2"
                >
                  <option value="ACTIVE">ACTIVE (运行中)</option>
                  <option value="MAINTENANCE">MAINTENANCE (维护中)</option>
                  <option value="MAINTENANCE_VERIFIED">MAINTENANCE_VERIFIED (已验证)</option>
                  <option value="DECOMMISSIONING">DECOMMISSIONING (待下线)</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">{isZh ? "环境层级" : "Env Tier"}</span>
                <select
                  value={stageEnvTier}
                  onChange={(e) => setStageEnvTier(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2"
                >
                  <option value="PROD">PROD</option>
                  <option value="UAT">UAT</option>
                  <option value="DR">DR (灾备)</option>
                  <option value="DEV">DEV</option>
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">{isZh ? "部署区域" : "Site Region"}</span>
                <input
                  value={stageSiteRegion}
                  onChange={(e) => setStageSiteRegion(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono"
                />
              </label>
            </div>

            {/* Custom CI Attributes Key-Value Editor */}
            <div className="space-y-2 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200">
              <div className="font-bold text-slate-800">
                {isZh ? "自定义扩展属性 (customFields — 如 CPU、内存、版本、副本数)" : "Custom CI Attributes"}
              </div>
              <div className="space-y-1.5">
                {stageCustomPairs.map((pair, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      value={pair.key}
                      onChange={(e) =>
                        setStageCustomPairs((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)),
                        )
                      }
                      className="w-40 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                    />
                    <input
                      value={pair.value}
                      onChange={(e) =>
                        setStageCustomPairs((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)),
                        )
                      }
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => setStageCustomPairs((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <input
                  value={newCustomKey}
                  onChange={(e) => setNewCustomKey(e.target.value)}
                  placeholder={isZh ? "新增属性键 如 cpu_cores" : "New key"}
                  className="w-40 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
                <input
                  value={newCustomVal}
                  onChange={(e) => setNewCustomVal(e.target.value)}
                  placeholder={isZh ? "新属性值 如 128" : "New value"}
                  className="flex-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newCustomKey.trim()) return;
                    setStageCustomPairs((prev) => [...prev, { key: newCustomKey.trim(), value: newCustomVal }]);
                    setNewCustomKey("");
                    setNewCustomVal("");
                  }}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white cursor-pointer"
                >
                  + {isZh ? "新增属性" : "Add"}
                </button>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setStageModalOpen(false)}
                className="rounded-xl bg-slate-100 px-4 py-2 font-medium text-slate-700 cursor-pointer"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-5 py-2 font-semibold text-white hover:bg-amber-700 cursor-pointer"
              >
                <Save className="h-4 w-4" />
                <span>{isZh ? "写入变更暂存表（暂不写 CMDB 生产库）" : "Stage in Temp Table"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
