import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Bookmark,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Database,
  Download,
  Edit3,
  ExternalLink,
  Filter,
  GitBranch,
  Layers,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  addChangeActivity,
  batchStageChangeCIs,
  createChange,
  deleteChangeTemplate,
  fetchChangeDetail,
  fetchChangePolicies,
  fetchChanges,
  fetchChangeTemplates,
  fetchCmdbTopology,
  fetchOrgHierarchy,
  fetchWorkflowDefinitions,
  removeChangeStagedCI,
  saveChangeAsTemplate,
  stageChangeCIAttributes,
  submitChangeWorkflow,
  transitionChangeState,
  updateChangeInline,
  uploadAttachment,
  upsertChangePolicy,
  type ChangeCategory,
  type ChangeCategoryPolicyDTO,
  type ChangeTemplateDTO,
  type CISnapshotDTO,
  type StagedCIChangeDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { ChangeCreateWizardModal } from "./ChangeCreateWizardModal";
import { AttachmentSection } from "./AttachmentSection";
import { TaskManagerSection } from "./TaskManagerSection";
import { AuditTrailTimeline } from "./AuditTrailTimeline";

type SortField =
  | "category"
  | "changeNo"
  | "state"
  | "riskLevel"
  | "priority"
  | "title"
  | "stagedCiCount"
  | "requesterName"
  | "plannedStartUtc"
  | "blastRadiusCount";

type PresetView = "ALL_OPEN" | "ALL" | "EMERGENCY" | "NORMAL" | "STANDARD" | "CLOSED";

const CATEGORY_BADGE: Record<ChangeCategory, { zh: string; en: string; cls: string }> = {
  EMERGENCY: { zh: "紧急", en: "EMERGENCY", cls: "bg-rose-600 text-white" },
  NORMAL: { zh: "常规", en: "NORMAL", cls: "bg-indigo-600 text-white" },
  STANDARD: { zh: "标准", en: "STANDARD", cls: "bg-emerald-600 text-white" },
};

const STATE_LABEL: Record<string, { zh: string; tone: "ok" | "warn" | "error" | "info" | "neutral" }> = {
  DRAFT: { zh: "草稿", tone: "neutral" },
  ASSESS: { zh: "评估中", tone: "info" },
  CAB_APPROVAL: { zh: "CAB 审批中", tone: "warn" },
  SCHEDULED: { zh: "已排期", tone: "info" },
  IMPLEMENTING: { zh: "实施中", tone: "warn" },
  PIR_REVIEW: { zh: "复盘验收", tone: "info" },
  CLOSED: { zh: "已关闭", tone: "ok" },
  ROLLED_BACK: { zh: "已回退", tone: "error" },
  CANCELLED: { zh: "已取消", tone: "neutral" },
};

const RISK_ORDER: Record<string, number> = { CRITICAL: 1, HIGH: 2, MEDIUM: 3, LOW: 4 };
const CAT_ORDER: Record<string, number> = { EMERGENCY: 1, NORMAL: 2, STANDARD: 3 };

export function ChangeManagementPanel() {
  const queryClient = useQueryClient();
  const {
    locale,
    accessToken,
    profile,
    openWorkflowInstance,
    setActiveSection,
    focusedRecord,
    clearFocusedRecord,
    sectionResetNonce,
  } = useShellStore();
  const isZh = locale === "zh-CN";
  const isAdmin = Boolean(
    profile?.bindings?.some((b) => b.roleCode === "TENANT_ADMIN" || b.roleCode === "SUPER_ADMIN"),
  );

  // Top-level view mode: console list | opened detail | templates | category policies
  const [subTab, setSubTab] = useState<"console" | "templates" | "policies">("console");
  const [openedId, setOpenedId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (focusedRecord?.moduleKey === "changes") {
      setSubTab("console");
      setOpenedId(focusedRecord.recordId);
      clearFocusedRecord();
    }
  }, [focusedRecord, clearFocusedRecord]);

  useEffect(() => {
    if (sectionResetNonce > 0) {
      setOpenedId(null);
      setSubTab("console");
    }
  }, [sectionResetNonce]);

  // Unified Console List View state (aligned 1:1 with IncidentWorkbenchPanel)
  const [presetView, setPresetView] = useState<PresetView>("ALL_OPEN");
  const [statFilter, setStatFilter] = useState<"NONE" | "OPEN" | "EMERGENCY" | "STAGED" | "COMMITTED">("NONE");
  const [showStats, setShowStats] = useState(true);
  const [searchText, setSearchText] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [riskFilter, setRiskFilter] = useState("");
  const [sortField, setSortField] = useState<SortField>("plannedStartUtc");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  // BMC 65/35 Detail View state
  const [activitySide, setActivitySide] = useState<"left" | "right">("right");
  const [railTab, setRailTab] = useState<"notes" | "audit">("notes");
  const [detailTab, setDetailTab] = useState<"cis" | "tasks" | "plans" | "workflow" | "attachments">("cis");
  const [noteVis, setNoteVis] = useState<"PUBLIC" | "INTERNAL">("PUBLIC");
  const [noteText, setNoteText] = useState("");
  const [editingMeta, setEditingMeta] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editImpl, setEditImpl] = useState("");
  const [editRollback, setEditRollback] = useState("");
  const [editReason, setEditReason] = useState("");
  const [editImpact, setEditImpact] = useState("");
  const [editUrgency, setEditUrgency] = useState("");
  const [editPriority, setEditPriority] = useState("");

  // Create Change Wizard Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [wizardTemplate, setWizardTemplate] = useState<ChangeTemplateDTO | null>(null);

  // Save-as-Template Modal (Personal / Public)
  const [saveTplOpen, setSaveTplOpen] = useState(false);
  const [tplName, setTplName] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [tplScope, setTplScope] = useState<"PERSONAL" | "PUBLIC">("PERSONAL");
  const [tplFilterScope, setTplFilterScope] = useState<"ALL" | "PERSONAL" | "PUBLIC">("ALL");

  // Multi-CI Batch Selector Modal (select multiple CIs at once!)
  const [multiCIOpen, setMultiCIOpen] = useState(false);
  const [multiCISearch, setMultiCISearch] = useState("");
  const [multiSelectedIds, setMultiSelectedIds] = useState<number[]>([]);

  // Single-CI Staged Attribute Editor Modal (strictly writes to chg_ci_attr_staging!)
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
    queryKey: ["changes-list", accessToken],
    queryFn: () => fetchChanges(accessToken!),
    enabled: Boolean(accessToken),
  });
  const templatesQuery = useQuery({
    queryKey: ["change-templates", accessToken],
    queryFn: () => fetchChangeTemplates(accessToken!),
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
    refetchOnMount: "always",
  });
  const orgQuery = useQuery({
    queryKey: ["org-hierarchy", accessToken],
    queryFn: () => fetchOrgHierarchy(accessToken!),
    enabled: Boolean(accessToken),
  });
  const detailQuery = useQuery({
    queryKey: ["change-detail", accessToken, openedId],
    queryFn: () => fetchChangeDetail(accessToken!, openedId!),
    enabled: Boolean(accessToken) && Boolean(openedId),
  });

  const policies = policiesQuery.data?.data.policies ?? [];
  const allChanges = changesQuery.data?.data.changes ?? [];
  const templates = templatesQuery.data?.data.templates ?? [];
  const cmdbNodes = topoQuery.data?.data.graph.nodes ?? [];
  const orgCompanies = orgQuery.data?.data.companies ?? [];
  const orgSites = orgQuery.data?.data.sites ?? [];
  const orgSupportGroups = orgQuery.data?.data.supportGroups ?? [];
  const wfDefOptions = useMemo(() => {
    const byKey = new Map<string, { defKey: string; label: string; version: number }>();
    for (const d of wfDefsQuery.data?.data.definitions ?? []) {
      const prev = byKey.get(d.defKey);
      if (!prev || d.version > prev.version) {
        byKey.set(d.defKey, {
          defKey: d.defKey,
          label: `${d.name[locale] || d.defKey} (${d.defKey} · v${d.version})`,
          version: d.version,
        });
      }
    }
    return Array.from(byKey.values());
  }, [wfDefsQuery.data, locale]);
  const detail = detailQuery.data?.data.detail;

  const stagedCis = detail?.stagedCis ?? [];
  const impactedServices = detail?.impactedServices ?? [];
  const conflicts = detail?.conflicts ?? [];
  const activities = detail?.activities ?? [];
  const allowedNextStates = detail?.change.allowedNextStates ?? [];

  useEffect(() => {
    if (policies.length > 0 && Object.keys(policyDrafts).length === 0) {
      const m: Record<string, ChangeCategoryPolicyDTO> = {};
      for (const p of policies) m[p.category] = p;
      setPolicyDrafts(m);
    }
  }, [policies, policyDrafts]);

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["changes-list"] });
    void queryClient.invalidateQueries({ queryKey: ["change-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["change-policies"] });
    void queryClient.invalidateQueries({ queryKey: ["change-templates"] });
    void queryClient.invalidateQueries({ queryKey: ["cmdb-topology"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-instances"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-tasks"] });
  };

  // Filtered + Sorted Change List (mirrors Incident Console!)
  const visibleChanges = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = allChanges.filter((c) => {
      if (statFilter === "OPEN" && (c.state === "CLOSED" || c.state === "CANCELLED" || c.state === "ROLLED_BACK")) {
        return false;
      }
      if (statFilter === "EMERGENCY" && c.category !== "EMERGENCY") return false;
      if (statFilter === "STAGED" && (c.cmdbCommitted || c.stagedCiCount <= 0)) return false;
      if (statFilter === "COMMITTED" && !c.cmdbCommitted) return false;
      if (statFilter === "NONE") {
        if (presetView === "ALL_OPEN" && (c.state === "CLOSED" || c.state === "CANCELLED" || c.state === "ROLLED_BACK")) {
          return false;
        }
        if (presetView === "CLOSED" && c.state !== "CLOSED") return false;
        if ((presetView === "EMERGENCY" || presetView === "NORMAL" || presetView === "STANDARD") && c.category !== presetView) {
          return false;
        }
      }
      if (catFilter && c.category !== catFilter) return false;
      if (stateFilter && c.state !== stateFilter) return false;
      if (riskFilter && c.riskLevel !== riskFilter) return false;
      if (q) {
        const stZh = STATE_LABEL[c.state]?.zh ?? "";
        const catZh = CATEGORY_BADGE[c.category]?.zh ?? "";
        const hay = `${c.changeNo} ${c.title} ${c.description} ${c.state} ${stZh} ${c.category} ${catZh} ${c.riskLevel} ${c.priority} ${c.locationSite} ${c.requesterName} ${c.coordinatorGroup} ${c.serviceName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "category":
          cmp = (CAT_ORDER[a.category] ?? 9) - (CAT_ORDER[b.category] ?? 9);
          break;
        case "riskLevel":
          cmp = (RISK_ORDER[a.riskLevel] ?? 9) - (RISK_ORDER[b.riskLevel] ?? 9);
          break;
        case "stagedCiCount":
          cmp = a.stagedCiCount - b.stagedCiCount;
          break;
        case "blastRadiusCount":
          cmp = a.blastRadiusCount - b.blastRadiusCount;
          break;
        default:
          cmp = String(a[sortField] ?? "").localeCompare(String(b[sortField] ?? ""));
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [allChanges, presetView, statFilter, catFilter, stateFilter, riskFilter, searchText, sortField, sortDir]);

  const toggleSort = (f: SortField) => {
    if (sortField === f) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortField(f);
      setSortDir("asc");
    }
  };

  const renderSortIcon = (f: SortField) => {
    if (sortField !== f) return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    return sortDir === "asc" ? <ArrowUp className="h-3 w-3 text-indigo-600" /> : <ArrowDown className="h-3 w-3 text-indigo-600" />;
  };

  const exportCSV = () => {
    const headers = ["ChangeNo", "Category", "State", "Risk", "Priority", "Title", "StagedCIs", "CMDBCommitted", "Requester", "PlannedStartUTC"];
    const rows = visibleChanges.map((c) => [
      c.changeNo,
      c.category,
      c.state,
      c.riskLevel,
      c.priority,
      `"${c.title.replace(/"/g, '""')}"`,
      c.stagedCiCount,
      c.cmdbCommitted ? "YES" : "NO",
      c.requesterName,
      c.plannedStartUtc,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `opsplatform-changes-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
      setStageCustomPairs(Object.entries(node.customFields ?? {}).map(([key, val]) => ({ key, value: String(val ?? "") })));
    }
    setStageModalOpen(true);
  };

  const handleSaveStagedCI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !openedId || stageCIId <= 0) return;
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
      await stageChangeCIAttributes(accessToken, openedId, { ciId: stageCIId, patch });
      setStageModalOpen(false);
      setBanner({
        tone: "ok",
        text: isZh
          ? "已将修改后的 CI 属性写入「变更临时暂存表 (STAGED)」！CMDB 生产库尚未改动，待变更流程成功关闭后再原子提交。"
          : "Staged CI edits in temporary table; production CMDB untouched until Change completes.",
      });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Stage CI failed" });
    }
  };

  const handleBatchLinkCIs = async () => {
    if (!accessToken || !openedId || multiSelectedIds.length === 0) return;
    try {
      await batchStageChangeCIs(accessToken, openedId, multiSelectedIds);
      setMultiCIOpen(false);
      setMultiSelectedIds([]);
      setBanner({
        tone: "ok",
        text: isZh
          ? `已批量关联 ${multiSelectedIds.length} 条配置项至变更暂存表（可逐条点击「修改暂存属性」）。`
          : `Batch linked ${multiSelectedIds.length} CIs to staging table.`,
      });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Batch link CIs failed" });
    }
  };

  const handleSaveAsTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !openedId || !tplName.trim()) return;
    try {
      const res = await saveChangeAsTemplate(accessToken, openedId, {
        name: tplName.trim(),
        description: tplDesc.trim(),
        scope: tplScope,
      });
      setSaveTplOpen(false);
      setTplName("");
      setTplDesc("");
      setBanner({
        tone: "ok",
        text: isZh
          ? `已保存为${res.data.template.scope === "PERSONAL" ? "个人模板" : "公共模板"}「${res.data.template.name}」（含 ${(res.data.template.defaultCiIds ?? []).length} 条预关联 CI）！`
          : `Saved template "${res.data.template.name}" (${res.data.template.scope}).`,
      });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Save template failed" });
    }
  };

  const handleStartInlineEdit = () => {
    if (!detail) return;
    setEditTitle(detail.change.title);
    setEditDesc(detail.change.description);
    setEditImpl(detail.change.implementationPlan);
    setEditRollback(detail.change.rollbackPlan);
    setEditReason(detail.change.changeReason);
    setEditImpact(detail.change.impact);
    setEditUrgency(detail.change.urgency);
    setEditPriority(detail.change.priority);
    setEditingMeta(true);
  };

  const handleSaveInlineEdit = async () => {
    if (!accessToken || !openedId) return;
    try {
      await updateChangeInline(accessToken, openedId, {
        title: editTitle,
        description: editDesc,
        implementationPlan: editImpl,
        rollbackPlan: editRollback,
        changeReason: editReason,
        impact: editImpact,
        urgency: editUrgency,
        priority: editPriority,
      });
      setEditingMeta(false);
      setBanner({ tone: "ok", text: isZh ? "变更单信息已保存。" : "Change details saved." });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Update failed" });
    }
  };

  const handlePostActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !openedId || !noteText.trim()) return;
    await addChangeActivity(accessToken, openedId, noteVis, noteText.trim());
    setNoteText("");
    refreshAll();
  };

  const handleSubmitWorkflow = async () => {
    if (!accessToken || !openedId) return;
    try {
      const res = await submitChangeWorkflow(accessToken, openedId);
      setBanner({
        tone: "ok",
        text: isZh
          ? `已启动类别工作流 ${res.data.detail.change.workflowKey}，当前状态：${res.data.detail.change.state}`
          : `Launched workflow ${res.data.detail.change.workflowKey}`,
      });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Submit workflow failed" });
    }
  };

  const handleTransition = async (targetState: string) => {
    if (!accessToken || !openedId) return;
    try {
      const res = await transitionChangeState(accessToken, openedId, targetState);
      if (targetState === "CLOSED") {
        setBanner({
          tone: "ok",
          text: isZh
            ? `✅ 变更单 ${res.data.detail.change.changeNo} 已成功关闭！暂存表中的 ${(res.data.detail.stagedCis ?? []).length} 项 CI 属性已原子写回 CMDB 生产库！`
            : `Change ${res.data.detail.change.changeNo} CLOSED and staged CIs committed to CMDB!`,
        });
      } else if (targetState === "ROLLED_BACK" || targetState === "CANCELLED") {
        setBanner({
          tone: "ok",
          text: isZh ? `🛡️ 变更单已转为 ${targetState}，暂存属性已作废，CMDB 生产库零污染。` : `Change ${targetState}; CMDB untouched.`,
        });
      } else {
        setBanner({ tone: "ok", text: isZh ? `状态已推进至 ${targetState}。` : `Transitioned to ${targetState}.` });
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
        text: isZh ? `已保存「${CATEGORY_BADGE[cat].zh}」类别流程配置 -> ${p.workflowKey}` : `Saved ${cat} -> ${p.workflowKey}`,
      });
      refreshAll();
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : "Save policy failed" });
    }
  };

  const filteredTemplates = templates.filter((t) => tplFilterScope === "ALL" || t.scope === tplFilterScope);
  const filteredMultiCIs = cmdbNodes.filter((n) => {
    const q = multiCISearch.trim().toLowerCase();
    if (!q) return true;
    return n.ciCode.toLowerCase().includes(q) || n.name["zh-CN"].toLowerCase().includes(q) || n.name["en-US"].toLowerCase().includes(q);
  });

  // Stats summary
  const openCount = allChanges.filter((c) => !["CLOSED", "CANCELLED", "ROLLED_BACK"].includes(c.state)).length;
  const emergencyCount = allChanges.filter((c) => c.category === "EMERGENCY").length;
  const stagedTotal = allChanges.filter((c) => !c.cmdbCommitted && c.stagedCiCount > 0).length;
  const committedTotal = allChanges.filter((c) => c.cmdbCommitted).length;

  // =========================================================================
  // VIEW A: BMC 65/35 CHANGE DETAIL VIEW (CONSISTENT WITH INCIDENT DETAIL!)
  // =========================================================================
  if (openedId) {
    const isLocked =
      detail &&
      (detail.change.state === "CLOSED" || detail.change.state === "ROLLED_BACK" || detail.change.state === "CANCELLED");

    const activityRail = (
      <div className="lg:col-span-4 space-y-4">
        <FormlessCard
          className="p-4 space-y-3"
          title={isZh ? `活动与审计日志 (${activities.length})` : `Activity & Audit (${activities.length})`}
          headerRight={
            <button
              type="button"
              onClick={() => setActivitySide((s) => (s === "right" ? "left" : "right"))}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200 cursor-pointer"
              title={isZh ? "切换活动栏至左侧或右侧" : "Swap Activity Side"}
            >
              <ArrowLeftRight className="h-3 w-3" />
              <span>{activitySide === "right" ? (isZh ? "移至左侧" : "Move Left") : isZh ? "移至右侧" : "Move Right"}</span>
            </button>
          }
        >
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setRailTab("notes")}
              className={`rounded-lg py-1.5 cursor-pointer ${
                railTab === "notes" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600"
              }`}
            >
              {isZh ? `协同笔记 (${activities.length})` : `Notes (${activities.length})`}
            </button>
            <button
              type="button"
              onClick={() => setRailTab("audit")}
              className={`rounded-lg py-1.5 cursor-pointer ${
                railTab === "audit" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600"
              }`}
            >
              {isZh ? "字段审计日志" : "Audit Trail"}
            </button>
          </div>

          {railTab === "audit" && accessToken && detail ? (
            <div className="max-h-[600px] overflow-y-auto pr-1">
              <AuditTrailTimeline
                token={accessToken}
                moduleKey="change"
                recordId={detail.change.id}
                locale={locale}
                timezone={profile?.timezoneResolved.effectiveTimezone}
              />
            </div>
          ) : (
          <>
          <form onSubmit={handlePostActivity} className="space-y-2 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setNoteVis("PUBLIC")}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  noteVis === "PUBLIC" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {isZh ? "公开进展" : "Public"}
              </button>
              <button
                type="button"
                onClick={() => setNoteVis("INTERNAL")}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  noteVis === "INTERNAL" ? "bg-amber-600 text-white" : "bg-slate-100 text-slate-600"
                }`}
              >
                {isZh ? "内部工作笔记" : "Internal"}
              </button>
            </div>
            <textarea
              rows={2}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder={isZh ? "输入变更评审意见、实施进展或核验记录..." : "Add a work note..."}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!noteText.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-600 disabled:opacity-40 cursor-pointer"
              >
                <Send className="h-3 w-3" />
                <span>{isZh ? "发布日志" : "Post Note"}</span>
              </button>
            </div>
          </form>

          <ol className="space-y-2 max-h-[560px] overflow-y-auto pr-1 text-xs border-t border-slate-100 pt-3">
            {activities.map((a) => (
              <li
                key={a.id}
                className={`rounded-xl p-3 ring-1 space-y-1 ${
                  a.activityType === "CMDB_COMMITTED"
                    ? "bg-emerald-50 ring-emerald-200"
                    : a.visibility === "INTERNAL"
                      ? "bg-amber-50/70 ring-amber-200/70"
                      : "bg-slate-50 ring-slate-200/70"
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-800">{a.actorName}</span>
                    <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[9px] ring-1 ring-slate-200">
                      {a.activityType}
                    </span>
                  </div>
                  <span className="font-mono">{a.createdAtUtc.slice(5, 19).replace("T", " ")}</span>
                </div>
                <p className="text-slate-700 leading-relaxed whitespace-pre-wrap">{a.content}</p>
              </li>
            ))}
          </ol>
          </>
          )}
        </FormlessCard>
      </div>
    );

    const mainDetailPane = (
      <div className="lg:col-span-8 space-y-4">
        {detail ? (
          <FormlessCard className="p-6 space-y-5">
            {/* Detail Header (Matches Incident Detail) */}
            <div className="space-y-3 border-b border-slate-100 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${(CATEGORY_BADGE[detail.change.category] ?? CATEGORY_BADGE.NORMAL).cls}`}>
                    {isZh ? (CATEGORY_BADGE[detail.change.category] ?? CATEGORY_BADGE.NORMAL).zh : detail.change.category}
                  </span>
                  <code className="rounded bg-indigo-50 px-2.5 py-0.5 font-mono text-xs font-bold text-indigo-700">
                    {detail.change.changeNo}
                  </code>
                  <StatusBadge tone={(STATE_LABEL[detail.change.state] ?? { tone: "neutral" }).tone}>
                    {isZh ? (STATE_LABEL[detail.change.state]?.zh ?? detail.change.state) : detail.change.state}
                  </StatusBadge>
                  <StatusBadge tone={detail.change.riskLevel === "CRITICAL" ? "error" : detail.change.riskLevel === "HIGH" ? "warn" : "ok"}>
                    {isZh ? `风险 ${detail.change.riskLevel}` : `Risk ${detail.change.riskLevel}`}
                  </StatusBadge>
                  <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-700">
                    {detail.change.priority || "P3"}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {!isLocked && !editingMeta && (
                    <button
                      type="button"
                      onClick={handleStartInlineEdit}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{isZh ? "编辑信息" : "Edit"}</span>
                    </button>
                  )}
                  {editingMeta && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleSaveInlineEdit()}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{isZh ? "保存" : "Save"}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMeta(false)}
                        className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-600 cursor-pointer"
                      >
                        {isZh ? "取消" : "Cancel"}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {editingMeta ? (
                <input
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-xl border border-indigo-300 bg-white px-3 py-2 text-lg font-bold text-slate-900"
                />
              ) : (
                <h1 className="text-xl font-bold text-slate-900 leading-snug">{detail.change.title}</h1>
              )}

              <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
                <span>创建时间: <strong className="font-mono text-slate-700">{detail.change.createdAtUtc.slice(0, 19).replace("T", " ")}Z</strong></span>
                <span>计划窗口: <strong className="font-mono text-indigo-700">{detail.change.plannedStartUtc.slice(0, 16).replace("T", " ")} ~ {detail.change.plannedEndUtc.slice(5, 16).replace("T", " ")}</strong></span>
                <span>类别流程: <code className="font-mono font-semibold text-indigo-700">{detail.change.workflowKey}</code></span>
              </div>
            </div>

            {/* CMDB Transactional Staging Guarantee Strip */}
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl p-3.5 ring-1 text-xs ${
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
                      ? "✅ 变更已成功关闭：暂存表中的 CI 属性已原子同步至 CMDB 生产库 (COMMITTED)"
                      : detail.change.state === "ROLLED_BACK" || detail.change.state === "CANCELLED"
                        ? "🛡️ 变更已回退/取消：暂存修改已作废，CMDB 生产库保持原样零污染"
                        : "🔒 CMDB 生产库事务保护中：关联 CI 的属性修改仅存入临时暂存表 (STAGED)，变更成功关闭后自动更新 CMDB"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveSection("cmdb")}
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                前往 CMDB 核验 →
              </button>
            </div>

            {/* Structured 3-Column BMC Metadata Grid (Formless Clean Reading View) */}
            <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-3 border-b border-slate-100 pb-4 text-xs">
              <div>
                <div className="text-[11px] text-slate-400">客户 / 申请人 (Customer)</div>
                <div className="mt-0.5 font-semibold text-slate-800">{detail.change.customerName || detail.change.requesterName}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">归属公司与站点 (Location)</div>
                <div className="mt-0.5 font-semibold text-slate-800">
                  {detail.change.locationCompany} · {detail.change.locationSite}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">变更协调组 (Coordinator Group)</div>
                <div className="mt-0.5 font-semibold text-slate-800">{detail.change.coordinatorGroup}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">影响度 / 紧急度 (Impact / Urgency)</div>
                {editingMeta ? (
                  <div className="mt-1 flex gap-1">
                    <input value={editImpact} onChange={(e) => setEditImpact(e.target.value)} className="w-1/2 rounded border border-slate-200 px-1.5 py-1 text-[11px]" />
                    <input value={editUrgency} onChange={(e) => setEditUrgency(e.target.value)} className="w-1/2 rounded border border-slate-200 px-1.5 py-1 text-[11px]" />
                  </div>
                ) : (
                  <div className="mt-0.5 font-semibold text-slate-800">
                    {detail.change.impact} / {detail.change.urgency}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[11px] text-slate-400">变更原因 (Change Reason)</div>
                {editingMeta ? (
                  <input value={editReason} onChange={(e) => setEditReason(e.target.value)} className="mt-1 w-full rounded border border-slate-200 px-2 py-1 text-[11px]" />
                ) : (
                  <div className="mt-0.5 font-semibold text-slate-800">{detail.change.changeReason || "常规运维变更"}</div>
                )}
              </div>
              <div>
                <div className="text-[11px] text-slate-400">关联业务服务 (Service)</div>
                <div className="mt-0.5 font-semibold text-indigo-700">{detail.change.serviceName || "核心业务群"}</div>
              </div>
              <div className="sm:col-span-3 pt-1">
                <div className="text-[11px] text-slate-400">详细说明 (Description)</div>
                {editingMeta ? (
                  <textarea rows={2} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-xs" />
                ) : (
                  <p className="mt-1 text-slate-700 leading-relaxed whitespace-pre-wrap">{detail.change.description || "—"}</p>
                )}
              </div>
            </div>

            {/* Bottom Structured Tabs (Matching Incident Detail's Clean Tab Strip) */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
                <div className="flex gap-1 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setDetailTab("cis")}
                    className={`border-b-2 px-3.5 py-2 transition cursor-pointer ${
                      detailTab === "cis" ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    关联配置项与属性暂存 ({stagedCis.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab("tasks")}
                    className={`border-b-2 px-3.5 py-2 transition cursor-pointer ${
                      detailTab === "tasks" ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    关联任务 (Tasks)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab("plans")}
                    className={`border-b-2 px-3.5 py-2 transition cursor-pointer ${
                      detailTab === "plans" ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    实施/回退预案 & 爆炸半径 ({impactedServices.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab("workflow")}
                    className={`border-b-2 px-3.5 py-2 transition cursor-pointer ${
                      detailTab === "workflow" ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    审批流与冲突检查 ({conflicts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab("attachments")}
                    className={`border-b-2 px-3.5 py-2 transition cursor-pointer ${
                      detailTab === "attachments" ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    流程附件 (≤5)
                  </button>
                </div>
                {detailTab === "cis" && !isLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      setMultiSelectedIds([]);
                      setMultiCISearch("");
                      setMultiCIOpen(true);
                    }}
                    className="mb-1.5 inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>批量关联多条 CI</span>
                  </button>
                )}
              </div>

              {/* TAB 1: MULTI-CI & STAGED ATTRIBUTE DIFFS */}
              {detailTab === "cis" && (
                <div className="space-y-3">
                  {stagedCis.length === 0 ? (
                    <div className="rounded-xl bg-slate-50 p-8 text-center text-xs text-slate-400 ring-1 ring-slate-200">
                      暂未关联配置项，点击右上角「批量关联多条 CI」可一次勾选多条 CMDB 记录。
                    </div>
                  ) : (
                    stagedCis.map((st) => (
                      <div key={st.id} className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200 space-y-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <code className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                              {st.ciCode}
                            </code>
                            <span className="font-bold text-slate-900">
                              <BilingualText value={st.ciName} locale={locale} />
                            </span>
                            <StatusBadge tone={st.status === "COMMITTED" ? "ok" : st.status === "STAGED" ? "warn" : "error"}>
                              {st.status === "STAGED" ? "暂存表待提交 (STAGED)" : st.status === "COMMITTED" ? "已同步 CMDB (COMMITTED)" : st.status}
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
                                <span>修改暂存属性</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void removeChangeStagedCI(accessToken!, detail.change.id, st.ciId).then(refreshAll)}
                                className="rounded-lg bg-white p-1 text-rose-500 ring-1 ring-rose-200 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                        {(st.diffs ?? []).length > 0 ? (
                          <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200/80 space-y-1.5">
                            <div className="text-[10px] font-bold uppercase text-slate-400">
                              属性修改对比（CMDB 生产基线 → 变更暂存目标值）
                            </div>
                            {(st.diffs ?? []).map((d, i) => (
                              <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 font-mono text-[11px]">
                                <span className="font-bold text-slate-700 min-w-[140px]">{d.field}</span>
                                <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through">
                                  {d.before === undefined || d.before === null || d.before === "" ? "(空)" : String(d.before)}
                                </span>
                                <ArrowRight className="h-3 w-3 text-slate-400 shrink-0" />
                                <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-800">{String(d.after)}</span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500">已关联该 CI（尚未修改属性，可点击「修改暂存属性」发起配置修改）。</div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* TAB 1b: REUSABLE ASSOCIATED TASKS */}
              {detailTab === "tasks" && accessToken && (
                <TaskManagerSection
                  token={accessToken}
                  moduleKey="change"
                  recordId={detail.change.id}
                  recordNo={detail.change.changeNo}
                  locale={locale}
                  currentUserId={profile?.userId}
                  readOnly={Boolean(isLocked)}
                />
              )}

              {/* TAB 2: IMPLEMENTATION / ROLLBACK PLANS & BLAST RADIUS */}
              {detailTab === "plans" && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200">
                      <div className="font-bold text-slate-800 mb-1.5">实施计划 (Implementation Plan)</div>
                      {editingMeta ? (
                        <textarea rows={4} value={editImpl} onChange={(e) => setEditImpl(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs" />
                      ) : (
                        <p className="whitespace-pre-wrap text-slate-600 leading-relaxed">{detail.change.implementationPlan || "—"}</p>
                      )}
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200">
                      <div className="font-bold text-slate-800 mb-1.5">回退预案 (Rollback Plan)</div>
                      {editingMeta ? (
                        <textarea rows={4} value={editRollback} onChange={(e) => setEditRollback(e.target.value)} className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs" />
                      ) : (
                        <p className="whitespace-pre-wrap text-slate-600 leading-relaxed">{detail.change.rollbackPlan || "—"}</p>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl bg-indigo-50/50 p-4 ring-1 ring-indigo-200/70 space-y-2">
                    <div className="font-bold text-indigo-900">CMDB 拓扑爆炸半径（上游受影响核心服务：{impactedServices.length} 个）</div>
                    {impactedServices.length === 0 ? (
                      <div className="text-[11px] text-indigo-700/70">当前关联 CI 未波及上游业务服务。</div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {impactedServices.map((sv) => (
                          <span key={sv} className="rounded-md bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
                            {sv}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: WORKFLOW & SCHEDULE COLLISIONS */}
              {detailTab === "workflow" && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200">
                    <div>
                      <div className="font-bold text-slate-800">
                        类别绑定工作流：<code className="font-mono text-indigo-700">{detail.change.workflowKey}</code>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {detail.workflowInstance
                          ? `流程实例 ${detail.workflowInstance.instance.instanceNo} · 状态：${detail.workflowInstance.instance.state}`
                          : "尚未发起审批流，可点击上方「发起类别审批流」启动。"}
                      </div>
                    </div>
                    {detail.change.workflowInstanceId && detail.change.workflowInstanceId !== "0" ? (
                      <button
                        type="button"
                        onClick={() => openWorkflowInstance(detail.change.workflowInstanceId)}
                        className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3.5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>查看审批流实时进度</span>
                      </button>
                    ) : null}
                  </div>
                  <div className="rounded-xl bg-rose-50/50 p-4 ring-1 ring-rose-200/70 space-y-2">
                    <div className="flex items-center gap-1.5 font-bold text-rose-900">
                      <AlertTriangle className="h-4 w-4 text-rose-600" />
                      <span>同时间窗 CI 碰撞冲突检测 ({conflicts.length})</span>
                    </div>
                    {conflicts.length === 0 ? (
                      <div className="text-[11px] text-emerald-700 font-medium">✓ 当前变更窗口内无同 CI 碰撞冲突</div>
                    ) : (
                      conflicts.map((cf, i) => (
                        <div key={i} className="rounded-lg bg-white p-2.5 text-[11px] text-rose-800 ring-1 ring-rose-200">
                          <strong>{cf.conflictingChangeNo}</strong> · {cf.overlapReason} ({cf.plannedWindow})
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: UNIVERSAL ATTACHMENTS (MAX 5, <20MB) */}
              {detailTab === "attachments" && (
                <AttachmentSection
                  token={accessToken}
                  entityType="change"
                  recordId={detail.change.id}
                  locale={locale}
                  readOnly={Boolean(isLocked)}
                />
              )}
            </div>
          </FormlessCard>
        ) : (
          <FormlessCard className="p-10 text-center text-xs text-slate-400">正在加载变更详情...</FormlessCard>
        )}
      </div>
    );

    return (
      <div className="space-y-4">
        {/* Sticky Detail Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-5 py-3 shadow-xs ring-1 ring-slate-900/[0.06] text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setOpenedId(null);
                setEditingMeta(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回变更列表</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTplName(detail ? `${detail.change.title} (模板)` : "");
                setTplDesc("");
                setTplScope("PERSONAL");
                setSaveTplOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-1.5 font-semibold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 cursor-pointer"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>保存为模板 (个人/公共)</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {detail && detail.change.state === "DRAFT" && (!detail.change.workflowInstanceId || detail.change.workflowInstanceId === "0") && (
              <button
                type="button"
                onClick={() => void handleSubmitWorkflow()}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Play className="h-3.5 w-3.5" />
                <span>发起类别审批流</span>
              </button>
            )}
            {allowedNextStates.map((ns) => {
              const isClose = ns === "CLOSED";
              const isDanger = ns === "ROLLED_BACK" || ns === "CANCELLED";
              return (
                <button
                  key={ns}
                  type="button"
                  onClick={() => void handleTransition(ns)}
                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 font-semibold transition cursor-pointer ${
                    isClose
                      ? "bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs"
                      : isDanger
                        ? "bg-rose-50 text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100"
                        : "bg-slate-900 text-white hover:bg-slate-800"
                  }`}
                >
                  {isClose && <CheckCircle2 className="h-3.5 w-3.5" />}
                  {isDanger && <RotateCcw className="h-3.5 w-3.5" />}
                  <span>{isClose ? "验收完成并提交至 CMDB" : `推进至 ${STATE_LABEL[ns]?.zh ?? ns}`}</span>
                </button>
              );
            })}
          </div>
        </div>

        {banner && (
          <div
            className={`rounded-2xl px-4 py-3 text-xs font-semibold ring-1 ${
              banner.tone === "ok" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-rose-50 text-rose-800 ring-rose-200"
            }`}
          >
            {banner.text}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {activitySide === "left" ? (
            <>
              {activityRail}
              {mainDetailPane}
            </>
          ) : (
            <>
              {mainDetailPane}
              {activityRail}
            </>
          )}
        </div>

        {/* Save-as-Template Modal (Personal / Public) */}
        {saveTplOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
            <form onSubmit={handleSaveAsTemplate} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h3 className="text-base font-bold text-slate-900">将当前变更保存为模板</h3>
                <button type="button" onClick={() => setSaveTplOpen(false)} className="text-slate-400 cursor-pointer">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <label className="block">
                <span className="font-semibold text-slate-700">模板名称 *</span>
                <input
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">模板说明</span>
                <textarea
                  rows={2}
                  value={tplDesc}
                  onChange={(e) => setTplDesc(e.target.value)}
                  placeholder="说明适用场景、默认关联的 CI 与实施步骤..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5"
                />
              </label>
              <div className="space-y-1.5">
                <span className="font-semibold text-slate-700">模板可见范围 *</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTplScope("PERSONAL")}
                    className={`rounded-xl p-3 text-left ring-1 cursor-pointer ${
                      tplScope === "PERSONAL" ? "bg-amber-50 ring-2 ring-amber-500 text-amber-950" : "bg-slate-50 ring-slate-200"
                    }`}
                  >
                    <div className="font-bold">★ 个人模板 (Personal)</div>
                    <div className="text-[10px] opacity-75 mt-0.5">仅您本人新建变更时可见复用</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTplScope("PUBLIC")}
                    className={`rounded-xl p-3 text-left ring-1 cursor-pointer ${
                      tplScope === "PUBLIC" ? "bg-sky-50 ring-2 ring-sky-500 text-sky-950" : "bg-slate-50 ring-slate-200"
                    }`}
                  >
                    <div className="font-bold">🌐 公共模板 (Public)</div>
                    <div className="text-[10px] opacity-75 mt-0.5">全租户运维工程师均可共享复用</div>
                  </button>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setSaveTplOpen(false)} className="rounded-xl bg-slate-100 px-4 py-2 text-slate-700 cursor-pointer">
                  取消
                </button>
                <button type="submit" className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                  确认保存模板
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Batch Multi-CI Selector Modal */}
        {multiCIOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
            <div className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">批量关联 CMDB 配置项（支持多选）</h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">勾选多条 CI 后将统一加入变更暂存表，不直接修改生产 CMDB</p>
                </div>
                <button type="button" onClick={() => setMultiCIOpen(false)} className="text-slate-400 cursor-pointer">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={multiCISearch}
                  onChange={(e) => setMultiCISearch(e.target.value)}
                  placeholder="按 CI 编码或名称筛选..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-2"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 max-h-72 overflow-y-auto pr-1">
                {filteredMultiCIs.map((n) => {
                  const already = stagedCis.some((s) => s.ciId === n.id);
                  const checked = multiSelectedIds.includes(n.id);
                  return (
                    <button
                      key={n.id}
                      type="button"
                      disabled={already}
                      onClick={() =>
                        setMultiSelectedIds((prev) => (prev.includes(n.id) ? prev.filter((x) => x !== n.id) : [...prev, n.id]))
                      }
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left ring-1 transition ${
                        already
                          ? "bg-slate-100 text-slate-400 ring-slate-200 cursor-not-allowed"
                          : checked
                            ? "bg-indigo-50 ring-2 ring-indigo-600 text-indigo-950 cursor-pointer"
                            : "bg-slate-50 ring-slate-200 hover:bg-white cursor-pointer"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <code className="font-mono font-bold text-indigo-700">{n.ciCode}</code>
                          {already && <span className="text-[9px] text-slate-400">(已关联)</span>}
                        </div>
                        <div className="truncate text-[11px]">{n.name[locale]}</div>
                      </div>
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-md border shrink-0 ${
                          checked ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white"
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                <span className="text-slate-500">本次新勾选：{multiSelectedIds.length} 条 CI</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setMultiCIOpen(false)} className="rounded-xl bg-slate-100 px-4 py-2 text-slate-700 cursor-pointer">
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={multiSelectedIds.length === 0}
                    onClick={() => void handleBatchLinkCIs()}
                    className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
                  >
                    确认批量关联 ({multiSelectedIds.length})
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Single-CI Attribute Staging Editor Modal */}
        {stageModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
            <form onSubmit={handleSaveStagedCI} className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl space-y-4 text-xs">
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">编辑 CI 变更暂存属性</h3>
                  <p className="mt-0.5 text-[11px] text-amber-700 font-medium">
                    🔒 修改仅写入临时暂存表 (chg_ci_attr_staging)，变更成功关闭后再原子同步至 CMDB 生产库。
                  </p>
                </div>
                <button type="button" onClick={() => setStageModalOpen(false)} className="text-slate-400 cursor-pointer">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="font-semibold text-slate-700">CI 中文名称</span>
                  <input value={stageNameZh} onChange={(e) => setStageNameZh(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2" />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">CI 英文名称</span>
                  <input value={stageNameEn} onChange={(e) => setStageNameEn(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2" />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <label className="block">
                  <span className="font-semibold text-slate-700">生命周期状态</span>
                  <select value={stageLifecycle} onChange={(e) => setStageLifecycle(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="MAINTENANCE">MAINTENANCE</option>
                    <option value="MAINTENANCE_VERIFIED">MAINTENANCE_VERIFIED</option>
                    <option value="DECOMMISSIONING">DECOMMISSIONING</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">环境层级</span>
                  <select value={stageEnvTier} onChange={(e) => setStageEnvTier(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
                    <option value="PROD">PROD</option>
                    <option value="UAT">UAT</option>
                    <option value="DR">DR</option>
                    <option value="DEV">DEV</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">部署区域</span>
                  <input value={stageSiteRegion} onChange={(e) => setStageSiteRegion(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono" />
                </label>
              </div>
              <div className="space-y-2 rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200">
                <div className="font-bold text-slate-800">自定义扩展属性 (customFields)</div>
                {stageCustomPairs.map((pair, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      value={pair.key}
                      onChange={(e) => setStageCustomPairs((prev) => prev.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)))}
                      className="w-40 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                    />
                    <input
                      value={pair.value}
                      onChange={(e) => setStageCustomPairs((prev) => prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))}
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                    />
                    <button type="button" onClick={() => setStageCustomPairs((prev) => prev.filter((_, i) => i !== idx))} className="text-rose-500 cursor-pointer">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex items-center gap-2 pt-1">
                  <input value={newCustomKey} onChange={(e) => setNewCustomKey(e.target.value)} placeholder="新增属性键" className="w-40 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-mono text-[11px]" />
                  <input value={newCustomVal} onChange={(e) => setNewCustomVal(e.target.value)} placeholder="属性值" className="flex-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 font-mono text-[11px]" />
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
                    + 新增
                  </button>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setStageModalOpen(false)} className="rounded-xl bg-slate-100 px-4 py-2 text-slate-700 cursor-pointer">
                  取消
                </button>
                <button type="submit" className="rounded-xl bg-amber-600 px-5 py-2 font-semibold text-white hover:bg-amber-700 cursor-pointer">
                  写入变更暂存表
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // VIEW B: UNIFIED CHANGE CONSOLE (MATCHING INCIDENT CONSOLE TABLE STYLE!)
  // =========================================================================
  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3 shadow-xs ring-1 ring-slate-900/[0.06]">
        <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 text-xs font-semibold gap-1">
          <button
            type="button"
            onClick={() => setSubTab("console")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              subTab === "console" ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            <span>变更控制台 ({allChanges.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("templates")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              subTab === "templates" ? "bg-amber-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span>变更模板库 ({templates.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("policies")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              subTab === "policies" ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>分类与流程配置</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setWizardTemplate(null);
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>新建变更单</span>
          </button>
          <button
            type="button"
            onClick={refreshAll}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>刷新</span>
          </button>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold ring-1 ${
            banner.tone === "ok" ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-rose-50 text-rose-800 ring-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* TAB 1: UNIFIED SORTABLE & FILTERABLE CHANGE CONSOLE TABLE */}
      {subTab === "console" && (
        <div className="space-y-3">
          {/* Interactive Clickable KPI Stats Strip (Screenshot 3) */}
          {showStats && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
              {(
                [
                  { key: "OPEN", label: "在途未完成变更", count: openCount, color: "text-slate-900", ring: "ring-indigo-500 bg-indigo-50/40" },
                  { key: "EMERGENCY", label: "紧急变更 (EMERGENCY)", count: emergencyCount, color: "text-rose-600", ring: "ring-rose-500 bg-rose-50/40" },
                  { key: "STAGED", label: "CI 属性暂存待同步", count: stagedTotal, color: "text-amber-600", ring: "ring-amber-500 bg-amber-50/40" },
                  { key: "COMMITTED", label: "已闭环同步至 CMDB", count: committedTotal, color: "text-emerald-600", ring: "ring-emerald-500 bg-emerald-50/40" },
                ] as const
              ).map((card) => {
                const active = statFilter === card.key;
                return (
                  <button
                    key={card.key}
                    type="button"
                    onClick={() => {
                      setCatFilter("");
                      setStateFilter("");
                      setRiskFilter("");
                      setSearchText("");
                      setStatFilter((prev) => (prev === card.key ? "NONE" : card.key));
                    }}
                    className={`text-left rounded-2xl p-3.5 transition cursor-pointer ring-1 ${
                      active ? `ring-2 ${card.ring} shadow-xs` : "bg-white ring-slate-200/80 hover:ring-indigo-300 hover:shadow-xs"
                    }`}
                    title={isZh ? "点击按此指标展示对应变更记录" : "Click to show matching changes"}
                  >
                    <div className="text-slate-500">{card.label}</div>
                    <div className={`mt-1 text-xl font-bold font-mono ${card.color}`}>{card.count}</div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Unified Filter & Search Strip (Matches Incident Console!) */}
          <div className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-900/[0.06] space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={presetView}
                  onChange={(e) => setPresetView(e.target.value as PresetView)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
                >
                  <option value="ALL_OPEN">All Open Changes (所有未完成变更)</option>
                  <option value="ALL">All Changes (全部变更)</option>
                  <option value="EMERGENCY">Emergency Changes (紧急变更)</option>
                  <option value="NORMAL">Normal Changes (常规变更)</option>
                  <option value="STANDARD">Standard Changes (标准变更)</option>
                  <option value="CLOSED">Closed & Committed (已闭环同步)</option>
                </select>
                <button
                  type="button"
                  onClick={() => setShowStats((s) => !s)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1.5 font-medium text-indigo-700 hover:bg-indigo-50 cursor-pointer"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span>{showStats ? "隐藏统计信息" : "显示统计信息"}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-500">共 {visibleChanges.length} 条记录</span>
                <button
                  type="button"
                  onClick={exportCSV}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>导出 CSV</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-500">
                <Filter className="h-3.5 w-3.5" />
                筛选器:
              </span>
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
              >
                <option value="">全部分类</option>
                <option value="EMERGENCY">紧急变更</option>
                <option value="NORMAL">常规变更</option>
                <option value="STANDARD">标准变更</option>
              </select>
              <select
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
              >
                <option value="">全部状态</option>
                {Object.entries(STATE_LABEL).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.zh}
                  </option>
                ))}
              </select>
              <select
                value={riskFilter}
                onChange={(e) => setRiskFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
              >
                <option value="">全部风险</option>
                <option value="CRITICAL">CRITICAL</option>
                <option value="HIGH">HIGH</option>
                <option value="MEDIUM">MEDIUM</option>
                <option value="LOW">LOW</option>
              </select>
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="搜索变更单号、摘要、业务服务或协调组..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              {(catFilter || stateFilter || riskFilter || searchText) && (
                <button
                  type="button"
                  onClick={() => {
                    setCatFilter("");
                    setStateFilter("");
                    setRiskFilter("");
                    setSearchText("");
                  }}
                  className="text-indigo-600 font-semibold hover:underline cursor-pointer"
                >
                  重置
                </button>
              )}
            </div>

            {/* Zero-Horizontal-Scroll Enterprise Table */}
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full table-fixed divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    {(
                      [
                        ["category", "分类", "w-[64px]"],
                        ["changeNo", "变更单号", "w-[126px]"],
                        ["state", "状态", "w-[88px]"],
                        ["riskLevel", "风险", "w-[84px]"],
                        ["title", "变更摘要", ""],
                        ["stagedCiCount", "关联 CI / 暂存", "w-[122px]"],
                        ["requesterName", "申请人 / 协调组", "w-[120px]"],
                        ["plannedStartUtc", "计划开始", "w-[116px]"],
                        ["blastRadiusCount", "影响", "w-[66px]"],
                      ] as [SortField, string, string][]
                    ).map(([field, label, widthCls]) => (
                      <th key={field} className={`${widthCls} px-2 py-2.5`}>
                        <button
                          type="button"
                          onClick={() => toggleSort(field)}
                          className="inline-flex items-center gap-0.5 hover:text-indigo-700 cursor-pointer truncate max-w-full"
                        >
                          <span className="truncate">{label}</span>
                          {renderSortIcon(field)}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {visibleChanges.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-slate-400">
                        未找到符合筛选条件的变更单。
                      </td>
                    </tr>
                  ) : (
                    visibleChanges.map((c) => {
                      const cb = CATEGORY_BADGE[c.category] ?? CATEGORY_BADGE.NORMAL;
                      const sl = STATE_LABEL[c.state] ?? { zh: c.state, tone: "neutral" as const };
                      return (
                        <tr
                          key={c.id}
                          onClick={() => setOpenedId(c.id)}
                          className="hover:bg-indigo-50/40 transition cursor-pointer"
                        >
                          <td className="px-2 py-2.5 truncate">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${cb.cls}`}>{cb.zh}</span>
                          </td>
                          <td className="px-2 py-2.5 truncate">
                            <code className="font-mono text-[11px] font-bold text-indigo-700 hover:underline block truncate" title={c.changeNo}>
                              {c.changeNo}
                            </code>
                          </td>
                          <td className="px-2 py-2.5 truncate">
                            <StatusBadge tone={sl.tone}>{sl.zh}</StatusBadge>
                          </td>
                          <td className="px-2 py-2.5 truncate font-mono text-[11px] font-semibold text-slate-700">
                            {c.riskLevel} · {c.priority || "P3"}
                          </td>
                          <td className="px-2 py-2.5">
                            <div className="font-semibold text-slate-900 truncate" title={c.title}>{c.title}</div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {c.serviceName || "核心服务"} · {c.workflowKey}
                            </div>
                          </td>
                          <td className="px-2 py-2.5 truncate">
                            <span className="inline-flex items-center gap-1 max-w-full">
                              <Database className="h-3 w-3 shrink-0 text-indigo-500" />
                              <span className="font-mono font-bold">{c.stagedCiCount}</span>
                              {c.cmdbCommitted ? (
                                <span className="truncate rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                                  已同步
                                </span>
                              ) : (
                                <span className="truncate rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                  暂存表
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="px-2 py-2.5 truncate">
                            <div className="font-medium text-slate-800 truncate">{c.requesterName}</div>
                            <div className="text-[10px] text-slate-400 truncate">{c.coordinatorGroup}</div>
                          </td>
                          <td className="px-2 py-2.5 truncate font-mono text-[10px] text-slate-600">
                            {c.plannedStartUtc.slice(0, 16).replace("T", " ")}
                          </td>
                          <td className="px-2 py-2.5 truncate font-mono text-[11px] text-slate-700">
                            {c.blastRadiusCount} 节点
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PERSONAL & PUBLIC CHANGE TEMPLATE LIBRARY */}
      {subTab === "templates" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white p-3.5 ring-1 ring-slate-200 text-xs">
            <div className="flex gap-1.5">
              {(
                [
                  ["ALL", `全部模板 (${templates.length})`],
                  ["PERSONAL", `★ 我的个人模板 (${templates.filter((t) => t.scope === "PERSONAL").length})`],
                  ["PUBLIC", `🌐 公共模板 (${templates.filter((t) => t.scope === "PUBLIC").length})`],
                ] as const
              ).map(([sc, lbl]) => (
                <button
                  key={sc}
                  type="button"
                  onClick={() => setTplFilterScope(sc)}
                  className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                    tplFilterScope === sc ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500">
              提示：打开任意已有变更单详情页，点击顶部「保存为模板」即可将其保存为个人或公共模板。
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {filteredTemplates.map((t) => (
              <FormlessCard key={t.id} className="p-5 flex flex-col justify-between space-y-3 text-xs">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${(CATEGORY_BADGE[t.category] ?? CATEGORY_BADGE.NORMAL).cls}`}>
                      {(CATEGORY_BADGE[t.category] ?? CATEGORY_BADGE.NORMAL).zh}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        t.scope === "PERSONAL" ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800"
                      }`}
                    >
                      {t.scope === "PERSONAL" ? "★ 个人模板" : "🌐 公共模板"}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">{t.name}</h3>
                  <p className="text-[11px] text-slate-500 leading-relaxed">{t.description || t.summaryTemplate}</p>
                  <div className="flex flex-wrap gap-1.5 pt-1 text-[10px] font-mono text-slate-600">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5">预关联 {(t.defaultCiIds ?? []).length} 条 CI</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5">{t.priority}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5">创建人: {t.ownerName}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setWizardTemplate(t);
                      setCreateOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>使用此模板新建</span>
                  </button>
                  {(isAdmin || t.ownerUserId === profile?.userId) && (
                    <button
                      type="button"
                      onClick={() => void deleteChangeTemplate(accessToken!, t.id).then(refreshAll)}
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                      title="删除模板"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </FormlessCard>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: CONFIGURABLE CHANGE CATEGORY WORKFLOW POLICIES */}
      {subTab === "policies" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {(["STANDARD", "NORMAL", "EMERGENCY"] as ChangeCategory[]).map((cat) => {
            const p = policyDrafts[cat];
            if (!p) return null;
            const cb = CATEGORY_BADGE[cat];
            return (
              <FormlessCard key={cat} className="p-5 space-y-3.5 text-xs">
                <div className="border-b border-slate-100 pb-3">
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${cb.cls}`}>{cb.zh}变更 ({cat})</span>
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    <BilingualText value={p.description} locale={locale} />
                  </p>
                </div>
                <label className="block">
                  <span className="font-semibold text-slate-700">绑定审批与执行工作流 (workflowKey)</span>
                  <select
                    disabled={!isAdmin}
                    value={p.workflowKey}
                    onChange={(e) => setPolicyDrafts((prev) => ({ ...prev, [cat]: { ...prev[cat], workflowKey: e.target.value } }))}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium"
                  >
                    {!wfDefOptions.some((w) => w.defKey === p.workflowKey) && p.workflowKey && (
                      <option value={p.workflowKey}>{p.workflowKey}</option>
                    )}
                    {wfDefOptions.map((w) => (
                      <option key={w.defKey} value={w.defKey}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="font-semibold text-slate-700">默认风险等级</span>
                    <select
                      disabled={!isAdmin}
                      value={p.defaultRiskLevel}
                      onChange={(e) =>
                        setPolicyDrafts((prev) => ({
                          ...prev,
                          [cat]: { ...prev[cat], defaultRiskLevel: e.target.value as ChangeCategoryPolicyDTO["defaultRiskLevel"] },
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
                    <span className="font-semibold text-slate-700">提前申报 (小时)</span>
                    <input
                      type="number"
                      min={0}
                      disabled={!isAdmin}
                      value={p.leadTimeHours}
                      onChange={(e) => setPolicyDrafts((prev) => ({ ...prev, [cat]: { ...prev[cat], leadTimeHours: Number(e.target.value) } }))}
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
                      onChange={(e) => setPolicyDrafts((prev) => ({ ...prev, [cat]: { ...prev[cat], autoApprove: e.target.checked } }))}
                    />
                    <span>允许自动免审直通排期</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!isAdmin}
                      checked={p.requireCab}
                      onChange={(e) => setPolicyDrafts((prev) => ({ ...prev, [cat]: { ...prev[cat], requireCab: e.target.checked } }))}
                    />
                    <span>强制经 CAB/ECAB 变更委员会会签</span>
                  </label>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setActiveSection("workflow")}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                  >
                    <GitBranch className="h-3.5 w-3.5" />
                    <span>去流程设计器编排 →</span>
                  </button>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => void handleSavePolicy(cat)}
                      className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-600 cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>保存类别配置</span>
                    </button>
                  )}
                </div>
              </FormlessCard>
            );
          })}
        </div>
      )}

      {/* BMC Helix Create Change Request Wizard Modal (with Template Picker, Org Sites, Multi-CI & Attachments!) */}
      <ChangeCreateWizardModal
        open={createOpen}
        locale={locale}
        policies={policies}
        templates={templates}
        cmdbNodes={cmdbNodes}
        orgCompanies={orgCompanies}
        orgSites={orgSites}
        orgSupportGroups={orgSupportGroups}
        orgUsers={orgQuery.data?.data.users ?? []}
        initialTemplate={wizardTemplate}
        defaultRequesterName={profile?.username ?? "admin"}
        onClose={() => {
          setCreateOpen(false);
          setWizardTemplate(null);
        }}
        onSubmit={async (payload, files) => {
          if (!accessToken) return;
          const res = await createChange(accessToken, payload);
          const createdId = res.data.detail.change.id;
          if (files && files.length > 0) {
            for (const f of files) {
              await uploadAttachment(accessToken, "change", createdId, f);
            }
          }
          setCreateOpen(false);
          setWizardTemplate(null);
          setOpenedId(createdId);
          setBanner({
            tone: "ok",
            text: `已创建变更单 ${res.data.detail.change.changeNo}（已关联 ${(res.data.detail.stagedCis ?? []).length} 条 CI 至暂存表${files?.length ? `，并上传 ${files.length} 个附件` : ""}）。`,
          });
          refreshAll();
        }}
      />
    </div>
  );
}
