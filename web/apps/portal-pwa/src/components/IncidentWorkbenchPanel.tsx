import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Columns,
  Download,
  Edit3,
  ExternalLink,
  Filter,
  Flag,
  Flame,
  GitBranch,
  Link2,
  Mail,
  MessageSquare,
  Network,
  Paperclip,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Sparkles,
  Timer,
  UserCheck,
  UserCircle2,
  Users,
  X,
  Zap,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  addIncidentActivity,
  createIncident,
  dispatchSLATriggers,
  fetchCmdbTopology,
  fetchIncidentAssignees,
  fetchIncidentDetail,
  fetchIncidents,
  fetchModuleWorkflowBindings,
  fetchOrgHierarchy,
  fetchWorkflowDefinitions,
  launchIncidentWorkflow,
  runIncidentAIAssist,
  transitionIncidentState,
  updateIncidentInline,
  uploadAttachment,
  upsertModuleWorkflowBinding,
  type IncidentAIAssistResultDTO,
  type IncidentDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { CmdbClassIcon } from "./cmdbIcons";
import { AttachmentSection } from "./AttachmentSection";
import { TaskManagerSection } from "./TaskManagerSection";
import { AuditTrailTimeline } from "./AuditTrailTimeline";
import { IncidentCreateWizardModal, type IncidentWizardSubmitPayload } from "./IncidentCreateWizardModal";
import { SearchableUserSelect } from "./SearchableUserSelect";

const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;
const STATES = ["NEW", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED"] as const;
const OFFLINE_DRAFT_KEY = "opsplatform_m3_incident_offline_draft";

type SortField =
  | "priority"
  | "ticketNo"
  | "state"
  | "sla"
  | "customerName"
  | "assigneeName"
  | "sentiment"
  | "title"
  | "primaryCiCode"
  | "createdAtUtc";

type PresetView = "ALL_OPEN" | "ALL" | "MY_ASSIGNED" | "URGENT_P1_P2" | "PAUSED_SLA" | "RESOLVED_CLOSED";

type ColumnKey =
  | "priority"
  | "ticketNo"
  | "state"
  | "sla"
  | "customerName"
  | "assigneeName"
  | "sentiment"
  | "title"
  | "primaryCiCode"
  | "createdAtUtc";

const DEFAULT_VISIBLE_COLS: Record<ColumnKey, boolean> = {
  priority: true,
  ticketNo: true,
  state: true,
  sla: true,
  customerName: true,
  assigneeName: true,
  sentiment: false,
  title: true,
  primaryCiCode: true,
  createdAtUtc: false,
};

interface LocalTaskItem {
  id: string;
  title: string;
  done: boolean;
}

export function IncidentWorkbenchPanel({ isMobile = false }: { isMobile?: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const {
    locale,
    accessToken,
    profile,
    setActiveSection,
    openWorkflowInstance,
    focusedRecord,
    clearFocusedRecord,
    sectionResetNonce,
  } = useShellStore();
  const isZh = locale === "zh-CN";

  // Navigation: null => Console List View (Screenshot 1); string ID => Full Detail View (Screenshot 2)
  const [openedId, setOpenedId] = useState<string | null>(null);

  useEffect(() => {
    if (focusedRecord?.moduleKey === "incidents") {
      setOpenedId(focusedRecord.recordId);
      clearFocusedRecord();
    }
  }, [focusedRecord, clearFocusedRecord]);

  useEffect(() => {
    if (sectionResetNonce > 0) {
      setOpenedId(null);
    }
  }, [sectionResetNonce]);

  // Console List View state
  const [presetView, setPresetView] = useState<PresetView>("ALL_OPEN");
  const [statFilter, setStatFilter] = useState<"NONE" | "OPEN" | "URGENT" | "SLA_RISK" | "PAUSED">("NONE");
  const [showStats, setShowStats] = useState(true);
  const [searchText, setSearchText] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<string>("");
  const [stateFilter, setStateFilter] = useState<string>("");
  const [slaFilter, setSlaFilter] = useState<string>("");
  const [assigneeFilter, setAssigneeFilter] = useState<string>("");
  const [sortField, setSortField] = useState<SortField>("priority");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [visibleCols, setVisibleCols] = useState<Record<ColumnKey, boolean>>(DEFAULT_VISIBLE_COLS);
  const [colMenuOpen, setColMenuOpen] = useState(false);

  // Detail View state
  const [railPosition, setRailPosition] = useState<"left" | "right">("right");
  const [railTab, setRailTab] = useState<"activity" | "audit" | "resources" | "askAi">("activity");
  const [activityFilter, setActivityFilter] = useState<"ALL" | "PUBLIC" | "INTERNAL">("ALL");
  const [bottomTab, setBottomTab] = useState<"tasks" | "cis" | "related" | "parties" | "triggers" | "attachments" | "workflow">("tasks");
  const [selectedWfKey, setSelectedWfKey] = useState("");
  const [wfActionMsg, setWfActionMsg] = useState<string | null>(null);
  const [wfLaunchedInstId, setWfLaunchedInstId] = useState<string | null>(null);
  const [customerExpanded, setCustomerExpanded] = useState(false);
  const [editingAssignee, setEditingAssignee] = useState(false);

  // Inline edit state
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [editingDesc, setEditingDesc] = useState(false);
  const [draftDesc, setDraftDesc] = useState("");
  const [editingRes, setEditingRes] = useState(false);
  const [draftRes, setDraftRes] = useState("");

  // Full Incident Detail Metadata Inline Edit state (Customer + 3-column metadata)
  const [editingMeta, setEditingMeta] = useState(false);
  const [savingMeta, setSavingMeta] = useState(false);
  const [draftCustomerName, setDraftCustomerName] = useState("");
  const [draftCustomerEmail, setDraftCustomerEmail] = useState("");
  const [draftCustomerPhone, setDraftCustomerPhone] = useState("");
  const [draftIncidentType, setDraftIncidentType] = useState("");
  const [draftReportedSource, setDraftReportedSource] = useState("");
  const [draftPrimaryCiId, setDraftPrimaryCiId] = useState<number>(0);
  const [draftSentiment, setDraftSentiment] = useState("NEUTRAL");
  const [draftPriority, setDraftPriority] = useState("P3");
  const [draftOpCategory, setDraftOpCategory] = useState("");
  const [draftProdCategory, setDraftProdCategory] = useState("");
  const [draftServiceName, setDraftServiceName] = useState("");

  // Embedded AI states (Top summary, field polish cards, Ask OpsAI)
  const [aiSummary, setAiSummary] = useState<IncidentAIAssistResultDTO | null>(null);
  const [aiSummaryLoading, setAiSummaryLoading] = useState(false);
  const [polishPreview, setPolishPreview] = useState<{
    field: "title" | "description" | "resolutionNote";
    result: IncidentAIAssistResultDTO;
  } | null>(null);
  const [polishLoadingField, setPolishLoadingField] = useState<string | null>(null);
  const [askPrompt, setAskPrompt] = useState("");
  const [askResult, setAskResult] = useState<IncidentAIAssistResultDTO | null>(null);
  const [askLoading, setAskLoading] = useState(false);

  // Activity composer & SLA dispatch state
  const [commentVis, setCommentVis] = useState<"PUBLIC" | "INTERNAL">("PUBLIC");
  const [commentText, setCommentText] = useState("");
  const [dispatchBanner, setDispatchBanner] = useState<string | null>(null);

  // Create modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [hasSavedDraft, setHasSavedDraft] = useState<boolean>(
    () => typeof window !== "undefined" && Boolean(localStorage.getItem(OFFLINE_DRAFT_KEY)),
  );

  const listQuery = useQuery({
    queryKey: ["incidents-list", accessToken],
    queryFn: () => fetchIncidents(accessToken!),
    enabled: Boolean(accessToken),
  });

  const assigneesQuery = useQuery({
    queryKey: ["incident-assignees", accessToken],
    queryFn: () => fetchIncidentAssignees(accessToken!),
    enabled: Boolean(accessToken),
  });

  const detailQuery = useQuery({
    queryKey: ["incident-detail", accessToken, openedId],
    queryFn: () => fetchIncidentDetail(accessToken!, openedId!),
    enabled: Boolean(accessToken) && openedId !== null,
  });

  const topoQuery = useQuery({
    queryKey: ["cmdb-topology", accessToken],
    queryFn: () => fetchCmdbTopology(accessToken!),
    enabled: Boolean(accessToken),
  });

  const orgQuery = useQuery({
    queryKey: ["org-hierarchy", accessToken],
    queryFn: () => fetchOrgHierarchy(accessToken!),
    enabled: Boolean(accessToken),
  });

  const rawItems = listQuery.data?.data.items ?? [];
  const detail = detailQuery.data?.data.detail;
  const inc = detail?.incident;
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
        second: "2-digit",
        hour12: false,
      }).format(new Date(utcStr));
    } catch {
      return utcStr;
    }
  };

  const formatDuration = (secs: number) => {
    const abs = Math.max(0, secs);
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    return `${h}h ${m}m`;
  };

  const priorityWeight = (p: string) => ({ P1: 1, P2: 2, P3: 3, P4: 4 }[p] ?? 9);

  const priorityLabel = (p: string) => {
    if (isZh) {
      return { P1: "紧急", P2: "高", P3: "中", P4: "低" }[p] ?? p;
    }
    return { P1: "Critical", P2: "High", P3: "Medium", P4: "Low" }[p] ?? p;
  };

  const priorityBadgeClass = (p: string) => {
    switch (p) {
      case "P1":
        return "bg-rose-700 text-white";
      case "P2":
        return "bg-orange-500 text-white";
      case "P3":
        return "bg-amber-300 text-slate-900";
      case "P4":
        return "bg-lime-500 text-white";
      default:
        return "bg-slate-200 text-slate-800";
    }
  };

  const sentimentLabel = (s: string) => {
    if (isZh) return { NEGATIVE: "负面", NEUTRAL: "中性", POSITIVE: "积极" }[s] ?? "中性";
    return { NEGATIVE: "Negative", NEUTRAL: "Neutral", POSITIVE: "Positive" }[s] ?? "Neutral";
  };

  const slaConsoleLabel = (item: IncidentDTO) => {
    const s = item.sla;
    if (!s) return isZh ? "未绑定服务目标" : "No SLA";
    if (s.status === "BREACHED") return isZh ? "已违反服务目标" : "Breached";
    if (s.status === "PAUSED") return isZh ? `已暂停 (剩余 ${formatDuration(s.remainingSeconds)})` : `Paused (${formatDuration(s.remainingSeconds)})`;
    if (s.status === "MET") return isZh ? "已达标完成" : "Met";
    const pct = s.targetSeconds > 0 ? Math.round((s.elapsedWorkSeconds * 100) / s.targetSeconds) : 0;
    if (pct >= 75) return isZh ? `预警 (${pct}% · 剩 ${formatDuration(s.remainingSeconds)})` : `Warning (${pct}%)`;
    return isZh ? `正常履行中 (剩 ${formatDuration(s.remainingSeconds)})` : `Within Target (${formatDuration(s.remainingSeconds)})`;
  };

  const getSlaTrafficLight = (s?: IncidentDTO["sla"]): "GREEN" | "ORANGE" | "RED" | "NONE" => {
    if (!s) return "NONE";
    if (s.status === "MET") return "GREEN";
    if (s.status === "BREACHED") return "RED";
    const nowMs = Date.now();
    const breachMs = s.breachAtUtc ? new Date(s.breachAtUtc).getTime() : NaN;
    const msLeft = !Number.isNaN(breachMs) ? breachMs - nowMs : s.remainingSeconds * 1000;
    const pct = s.targetSeconds > 0 ? (s.elapsedWorkSeconds * 100) / s.targetSeconds : 0;
    if (msLeft <= 0 || pct >= 90) return "RED";
    if (s.status === "PAUSED" || pct >= 70 || msLeft <= 2 * 3600 * 1000) return "ORANGE";
    return "GREEN";
  };

  const getTargetResponseUtc = (item: IncidentDTO): string | undefined => {
    if (!item.createdAtUtc) return undefined;
    const createdMs = new Date(item.createdAtUtc).getTime();
    if (Number.isNaN(createdMs)) return undefined;
    const respMins = ({ P1: 15, P2: 30, P3: 60, P4: 240 } as Record<string, number>)[item.priority] ?? 60;
    return new Date(createdMs + respMins * 60 * 1000).toISOString();
  };

  const getTargetResolutionUtc = (item: IncidentDTO): string | undefined => {
    if (item.sla?.breachAtUtc) return item.sla.breachAtUtc;
    if (!item.createdAtUtc || !item.sla?.targetSeconds) return undefined;
    const createdMs = new Date(item.createdAtUtc).getTime();
    if (Number.isNaN(createdMs)) return undefined;
    return new Date(createdMs + item.sla.targetSeconds * 1000).toISOString();
  };

  const slaTone = (status?: string) => {
    switch (status) {
      case "RUNNING":
        return "info" as const;
      case "PAUSED":
        return "warn" as const;
      case "MET":
        return "ok" as const;
      case "BREACHED":
        return "error" as const;
      default:
        return "neutral" as const;
    }
  };

  const wfDefsQuery = useQuery({
    queryKey: ["workflow-definitions", accessToken],
    queryFn: () => fetchWorkflowDefinitions(accessToken!),
    enabled: Boolean(accessToken),
    refetchOnMount: "always",
  });
  const wfBindingsQuery = useQuery({
    queryKey: ["workflow-module-bindings", "incident", accessToken],
    queryFn: () => fetchModuleWorkflowBindings(accessToken!, "incident"),
    enabled: Boolean(accessToken),
  });
  const wfDefOptions = useMemo(() => {
    const byKey = new Map<string, { defKey: string; label: string; version: number }>();
    for (const d of wfDefsQuery.data?.data.definitions ?? []) {
      const prev = byKey.get(d.defKey);
      if (!prev || d.version > prev.version) {
        byKey.set(d.defKey, { defKey: d.defKey, label: `${d.name[locale] || d.defKey} (${d.defKey} v${d.version})`, version: d.version });
      }
    }
    return Array.from(byKey.values());
  }, [wfDefsQuery.data, locale]);

  // Filtered + Multi-field Sorted rows for Console List View
  const filteredAndSortedItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = rawItems.filter((item) => {
      if (statFilter === "OPEN" && (item.state === "RESOLVED" || item.state === "CLOSED")) return false;
      if (statFilter === "URGENT" && item.priority !== "P1" && item.priority !== "P2") return false;
      if (
        statFilter === "SLA_RISK" &&
        item.sla?.status !== "BREACHED" &&
        !(item.sla && item.sla.targetSeconds > 0 && item.sla.elapsedWorkSeconds / item.sla.targetSeconds >= 0.75)
      ) {
        return false;
      }
      if (statFilter === "PAUSED" && item.sla?.status !== "PAUSED") return false;
      if (statFilter === "NONE") {
        if (presetView === "ALL_OPEN" && (item.state === "RESOLVED" || item.state === "CLOSED")) return false;
        if (presetView === "MY_ASSIGNED" && profile && item.assigneeUserId !== profile.userId) return false;
        if (presetView === "URGENT_P1_P2" && item.priority !== "P1" && item.priority !== "P2") return false;
        if (presetView === "PAUSED_SLA" && item.sla?.status !== "PAUSED") return false;
        if (presetView === "RESOLVED_CLOSED" && item.state !== "RESOLVED" && item.state !== "CLOSED") return false;
      }

      if (priorityFilter && item.priority !== priorityFilter) return false;
      if (stateFilter && item.state !== stateFilter) return false;
      if (slaFilter && (item.sla?.status ?? "NONE") !== slaFilter) return false;
      if (assigneeFilter) {
        if (assigneeFilter === "UNASSIGNED" && item.assigneeUserId !== 0) return false;
        if (assigneeFilter !== "UNASSIGNED" && String(item.assigneeUserId) !== assigneeFilter) return false;
      }

      if (q) {
        const stateAliases: Record<string, string> = {
          NEW: "新建 new",
          ASSIGNED: "已分派 assigned",
          IN_PROGRESS: "处理中 in_progress",
          PENDING: "挂起 等待 pending",
          RESOLVED: "已解决 resolved",
          CLOSED: "已关闭 closed",
        };
        const haystack = [
          item.ticketNo,
          item.title,
          item.description,
          item.state,
          stateAliases[item.state] ?? "",
          item.priority,
          priorityLabel(item.priority),
          item.customerName,
          item.customerEmail,
          item.assigneeName?.["zh-CN"] ?? "",
          item.assigneeName?.["en-US"] ?? "",
          item.primaryCiCode,
          item.siteRegion,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case "priority":
          cmp = priorityWeight(a.priority) - priorityWeight(b.priority);
          break;
        case "ticketNo":
          cmp = a.ticketNo.localeCompare(b.ticketNo);
          break;
        case "state":
          cmp = STATES.indexOf(a.state) - STATES.indexOf(b.state);
          break;
        case "sla":
          cmp = (a.sla?.remainingSeconds ?? 99999999) - (b.sla?.remainingSeconds ?? 99999999);
          break;
        case "customerName":
          cmp = (a.customerName || "").localeCompare(b.customerName || "", "zh-CN");
          break;
        case "assigneeName":
          cmp = (a.assigneeName?.[locale] ?? "").localeCompare(b.assigneeName?.[locale] ?? "", "zh-CN");
          break;
        case "sentiment":
          cmp = (a.sentiment || "").localeCompare(b.sentiment || "");
          break;
        case "title":
          cmp = a.title.localeCompare(b.title, "zh-CN");
          break;
        case "primaryCiCode":
          cmp = (a.primaryCiCode || "").localeCompare(b.primaryCiCode || "");
          break;
        case "createdAtUtc":
          cmp = new Date(a.createdAtUtc).getTime() - new Date(b.createdAtUtc).getTime();
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [rawItems, presetView, statFilter, priorityFilter, stateFilter, slaFilter, assigneeFilter, searchText, sortField, sortDir, locale, profile]);

  const consoleStats = useMemo(() => {
    const open = rawItems.filter((i) => i.state !== "RESOLVED" && i.state !== "CLOSED").length;
    const urgent = rawItems.filter((i) => i.priority === "P1" || i.priority === "P2").length;
    const slaRisk = rawItems.filter((i) => i.sla?.status === "BREACHED" || (i.sla && i.sla.targetSeconds > 0 && i.sla.elapsedWorkSeconds / i.sla.targetSeconds >= 0.75)).length;
    const paused = rawItems.filter((i) => i.sla?.status === "PAUSED").length;
    return { open, urgent, slaRisk, paused };
  }, [rawItems]);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 text-slate-300" />;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-indigo-600" />
    ) : (
      <ArrowDown className="h-3 w-3 text-indigo-600" />
    );
  };

  const openIncidentDetail = (id: string) => {
    setOpenedId(id);
    setEditingTitle(false);
    setEditingDesc(false);
    setEditingRes(false);
    setEditingMeta(false);
    setEditingAssignee(false);
    setAiSummary(null);
    setPolishPreview(null);
    setAskResult(null);
    setDispatchBanner(null);
  };

  const openMetaEditor = () => {
    if (!inc) return;
    setDraftCustomerName(inc.customerName || "");
    setDraftCustomerEmail(inc.customerEmail || "");
    setDraftCustomerPhone(inc.customerPhone || "");
    setDraftIncidentType(inc.incidentType || "USER_SERVICE_RESTORATION");
    setDraftReportedSource(inc.reportedSource || "Web Portal");
    setDraftPrimaryCiId(inc.primaryCiId || 0);
    setDraftSentiment(inc.sentiment || "NEUTRAL");
    setDraftPriority(inc.priority || "P3");
    setDraftOpCategory(
      String(inc.customFields?.operational_category ?? (isZh ? "基础架构 / 生产事件" : "Infrastructure / Incident")),
    );
    setDraftProdCategory(
      String(inc.customFields?.product_category ?? (isZh ? "核心业务平台" : "Core Business Platform")),
    );
    setDraftServiceName(
      String(inc.customFields?.serviceName ?? (detail?.linkedCi ? detail.linkedCi.name[locale] : "Core Banking Service")),
    );
    setEditingMeta(true);
  };

  const handleSaveMeta = async () => {
    if (!inc) return;
    setSavingMeta(true);
    try {
      await handleSaveInline({
        customerName: draftCustomerName.trim(),
        customerEmail: draftCustomerEmail.trim(),
        customerPhone: draftCustomerPhone.trim(),
        incidentType: draftIncidentType.trim(),
        reportedSource: draftReportedSource.trim(),
        primaryCiId: draftPrimaryCiId,
        sentiment: draftSentiment,
        priority: draftPriority,
        customFields: {
          operational_category: draftOpCategory.trim(),
          product_category: draftProdCategory.trim(),
          serviceName: draftServiceName.trim(),
        },
      });
      setEditingMeta(false);
    } finally {
      setSavingMeta(false);
    }
  };

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["incidents-list"] });
    void queryClient.invalidateQueries({ queryKey: ["incident-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["global-audit-logs"] });
  };

  const handleTransition = async (id: string, targetState: string) => {
    if (!accessToken) return;
    await transitionIncidentState(accessToken, id, targetState);
    refreshAll();
  };

  const handleSaveInline = async (patch: Parameters<typeof updateIncidentInline>[2]) => {
    if (!accessToken || !inc) return;
    await updateIncidentInline(accessToken, inc.id, patch);
    setEditingTitle(false);
    setEditingDesc(false);
    setEditingRes(false);
    setEditingAssignee(false);
    refreshAll();
  };

  const handleGenerateSummary = async () => {
    if (!accessToken || !inc) return;
    setAiSummaryLoading(true);
    try {
      const res = await runIncidentAIAssist(accessToken, inc.id, {
        action: "SUMMARIZE",
        locale,
      });
      setAiSummary(res.data.result);
    } finally {
      setAiSummaryLoading(false);
    }
  };

  const handlePolishField = async (field: "title" | "description" | "resolutionNote", currentText: string) => {
    if (!accessToken || !inc) return;
    setPolishLoadingField(field);
    try {
      const res = await runIncidentAIAssist(accessToken, inc.id, {
        action: "POLISH",
        field,
        text: currentText,
        locale,
      });
      setPolishPreview({ field, result: res.data.result });
    } finally {
      setPolishLoadingField(null);
    }
  };

  const handleApplyPolish = async () => {
    if (!polishPreview || !inc) return;
    const { field, result } = polishPreview;
    if (field === "title") {
      await handleSaveInline({ title: result.resultText });
    } else if (field === "description") {
      await handleSaveInline({ description: result.resultText });
    } else {
      await handleSaveInline({ resolutionNote: result.resultText });
    }
    setPolishPreview(null);
  };

  const handleAskOpsAI = async (customQ?: string) => {
    if (!accessToken || !inc) return;
    const prompt = (customQ ?? askPrompt).trim();
    if (!prompt) return;
    setAskLoading(true);
    try {
      const res = await runIncidentAIAssist(accessToken, inc.id, {
        action: "ASK",
        text: prompt,
        locale,
      });
      setAskResult(res.data.result);
      if (!customQ) setAskPrompt("");
    } finally {
      setAskLoading(false);
    }
  };

  const handlePostActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !inc || !commentText.trim()) return;
    await addIncidentActivity(accessToken, inc.id, commentVis, commentText.trim());
    setCommentText("");
    refreshAll();
  };

  const handleDispatchTriggers = async () => {
    if (!accessToken) return;
    const res = await dispatchSLATriggers(accessToken, 10000);
    const s = res.data.summary;
    setDispatchBanner(
      t("incident.dispatchResult", {
        scanned: s.scannedCount,
        fired: s.firedCount,
        obsolete: s.obsoleteCount,
      }) + ` · ${s.sqlStrategy}`,
    );
    refreshAll();
  };

  const handleExportCSV = () => {
    const header = ["TicketNo", "Priority", "State", "SLA", "Customer", "Assignee", "Sentiment", "CI", "Title", "CreatedUTC"];
    const rows = filteredAndSortedItems.map((it) => [
      it.ticketNo,
      it.priority,
      it.state,
      it.sla?.status ?? "NONE",
      it.customerName,
      it.assigneeName?.[locale] ?? "",
      it.sentiment,
      it.primaryCiCode,
      `"${it.title.replace(/"/g, '""')}"`,
      it.createdAtUtc,
    ]);
    const csv = "\uFEFF" + [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `opsplatform-incidents-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreOfflineDraft = () => {
    localStorage.removeItem(OFFLINE_DRAFT_KEY);
    setHasSavedDraft(false);
  };

  const handleWizardCreateSubmit = async (payload: IncidentWizardSubmitPayload, files: File[]) => {
    if (!accessToken) {
      throw new Error(isZh ? "当前未登录或会话已过期，请重新登录后再提交。" : "Not authenticated. Please sign in again.");
    }
    const { initialWorkNote, ...apiBody } = payload;
    const res = await createIncident(accessToken, apiBody);
    const createdId = res.data.detail.incident.id;
    if (initialWorkNote) {
      await addIncidentActivity(accessToken, createdId, "INTERNAL", initialWorkNote).catch(() => {});
    }
    for (const f of files) {
      await uploadAttachment(accessToken, "incident", createdId, f).catch(() => {});
    }
    localStorage.removeItem(OFFLINE_DRAFT_KEY);
    setHasSavedDraft(false);
    setCreateOpen(false);
    openIncidentDetail(createdId);
    refreshAll();
  };

  const currentTasks: LocalTaskItem[] = useMemo(() => {
    const raw = inc?.customFields?.tasks;
    if (Array.isArray(raw)) {
      return raw.filter((x): x is LocalTaskItem => Boolean(x && typeof x === "object" && "title" in x));
    }
    return [];
  }, [inc]);

  function renderCreateModal() {
    return (
      <IncidentCreateWizardModal
        open={createOpen}
        locale={locale}
        cmdbNodes={topoQuery.data?.data.graph.nodes ?? []}
        assignees={assigneesQuery.data?.data.users ?? []}
        supportGroups={assigneesQuery.data?.data.supportGroups ?? []}
        orgCompanies={orgQuery.data?.data.companies ?? []}
        orgSites={orgQuery.data?.data.sites ?? []}
        orgUnits={orgQuery.data?.data.orgUnits ?? []}
        orgSupportGroups={orgQuery.data?.data.supportGroups ?? []}
        orgUsers={orgQuery.data?.data.users ?? []}
        defaultCustomerName={profile?.displayName?.[locale]}
        defaultCustomerEmail={profile?.email}
        onClose={() => setCreateOpen(false)}
        onSubmit={handleWizardCreateSubmit}
      />
    );
  }

  // --- Mobile ACTION_CARD_STREAM View ---
  if (isMobile) {
    if (openedId && inc) {
      return (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setOpenedId(null)}
            className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{isZh ? "返回事件列表" : "Back to Console"}</span>
          </button>
          <FormlessCard className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${priorityBadgeClass(inc.priority)}`}>
                {priorityLabel(inc.priority)} · {inc.priority}
              </span>
              <code className="font-mono text-xs text-indigo-700">{inc.ticketNo}</code>
            </div>
            <h3 className="text-sm font-bold text-slate-900">{inc.title}</h3>
            <p className="text-xs text-slate-600 leading-relaxed">{inc.description}</p>
            <div className="rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-600 space-y-1">
              <div>{isZh ? "客户" : "Customer"}: <strong>{inc.customerName}</strong></div>
              <div>{isZh ? "受理人" : "Assignee"}: <BilingualText value={inc.assigneeName} locale={locale} /></div>
              <div>SLA: <strong>{slaConsoleLabel(inc)}</strong></div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {inc.allowedNextStates.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => void handleTransition(inc.id, st)}
                  className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white cursor-pointer"
                >
                  → {t(`incident.states.${st}`)}
                </button>
              ))}
            </div>
          </FormlessCard>
        </div>
      );
    }

    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-900">
            {isZh ? `事件行动卡片流 (${rawItems.length})` : `ACTION_CARD_STREAM (${rawItems.length})`}
          </div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t("incident.newTicket")}</span>
          </button>
        </div>

        {hasSavedDraft && (
          <div className="flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
            <span>{t("incident.mobileDraftTitle")}</span>
            <button
              type="button"
              onClick={() => {
                handleRestoreOfflineDraft();
                setCreateOpen(true);
              }}
              className="font-semibold underline cursor-pointer"
            >
              {t("incident.restoreDraft")}
            </button>
          </div>
        )}

        {rawItems.map((item) => (
          <FormlessCard key={item.id} className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${priorityBadgeClass(item.priority)}`}>
                  {priorityLabel(item.priority)}
                </span>
                <button
                  type="button"
                  onClick={() => openIncidentDetail(item.id)}
                  className="font-mono text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  {item.ticketNo}
                </button>
              </div>
              {item.sla && (
                <StatusBadge tone={slaTone(item.sla.status)}>
                  SLA {t(`incident.slaStatus.${item.sla.status}`)}
                </StatusBadge>
              )}
            </div>
            <button
              type="button"
              onClick={() => openIncidentDetail(item.id)}
              className="block text-left text-sm font-semibold text-slate-900 hover:text-indigo-700 cursor-pointer"
            >
              {item.title}
            </button>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{item.customerName}</span>
              <BilingualText value={item.assigneeName} locale={locale} />
            </div>
            <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
              {item.allowedNextStates.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => void handleTransition(item.id, st)}
                  className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                >
                  → {t(`incident.states.${st}`)}
                </button>
              ))}
            </div>
          </FormlessCard>
        ))}

        {createOpen && renderCreateModal()}
      </div>
    );
  }

  // =========================================================================
  // DESKTOP VIEW A: BMC Helix ITSM Console List View (Screenshot 1)
  // =========================================================================
  if (openedId === null) {
    const activeFilterChips: { key: string; label: string; onClear: () => void }[] = [];
    if (presetView !== "ALL") {
      const presetMap: Record<PresetView, string> = {
        ALL_OPEN: isZh ? "状态: 所有未完成的事件" : "Status: All Open Incidents",
        ALL: "",
        MY_ASSIGNED: isZh ? "视图: 我负责的事件" : "View: Assigned to Me",
        URGENT_P1_P2: isZh ? "优先级: 紧急/高 (P1/P2)" : "Priority: P1/P2 Urgent",
        PAUSED_SLA: isZh ? "SLA: 已暂停时钟" : "SLA: Paused",
        RESOLVED_CLOSED: isZh ? "状态: 已解决/已关闭" : "Status: Resolved/Closed",
      };
      activeFilterChips.push({
        key: "preset",
        label: presetMap[presetView],
        onClear: () => setPresetView("ALL"),
      });
    }
    if (priorityFilter) {
      activeFilterChips.push({
        key: "priority",
        label: `${isZh ? "优先级" : "Priority"}: ${priorityLabel(priorityFilter)} (${priorityFilter})`,
        onClear: () => setPriorityFilter(""),
      });
    }
    if (stateFilter) {
      activeFilterChips.push({
        key: "state",
        label: `${isZh ? "状态" : "State"}: ${t(`incident.states.${stateFilter}`)}`,
        onClear: () => setStateFilter(""),
      });
    }
    if (slaFilter) {
      activeFilterChips.push({
        key: "sla",
        label: `SLA: ${t(`incident.slaStatus.${slaFilter}`)}`,
        onClear: () => setSlaFilter(""),
      });
    }
    if (assigneeFilter) {
      const u = assigneesQuery.data?.data.users.find((x) => String(x.userId) === assigneeFilter);
      activeFilterChips.push({
        key: "assignee",
        label: `${isZh ? "受理人" : "Assignee"}: ${assigneeFilter === "UNASSIGNED" ? (isZh ? "未指派" : "Unassigned") : (u?.displayName?.[locale] ?? assigneeFilter)}`,
        onClear: () => setAssigneeFilter(""),
      });
    }

    const allSelected =
      filteredAndSortedItems.length > 0 &&
      filteredAndSortedItems.every((it) => selectedRowIds.includes(it.id));

    return (
      <div className="space-y-4">
        {createOpen && renderCreateModal()}

        <div className="rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/[0.06] overflow-hidden">
          {/* Top Console Bar (BMC Helix Style) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 bg-white">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-bold text-slate-900">
                {isZh ? "事件请求单" : "Incidents"}
              </h2>
              <select
                value={presetView}
                onChange={(e) => setPresetView(e.target.value as PresetView)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
              >
                <option value="ALL_OPEN">{isZh ? "All Open Incidents (所有未完成事件)" : "All Open Incidents"}</option>
                <option value="ALL">{isZh ? "All Incidents (全部事件)" : "All Incidents"}</option>
                <option value="MY_ASSIGNED">{isZh ? "Assigned to Me (指派给我的)" : "Assigned to Me"}</option>
                <option value="URGENT_P1_P2">{isZh ? "Critical & High (紧急/高优事件)" : "Critical & High (P1/P2)"}</option>
                <option value="PAUSED_SLA">{isZh ? "SLA Paused (等待中/SLA暂停)" : "SLA Paused"}</option>
                <option value="RESOLVED_CLOSED">{isZh ? "Resolved & Closed (已解决/已关闭)" : "Resolved & Closed"}</option>
              </select>

              <button
                type="button"
                onClick={() => setShowStats((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 transition cursor-pointer"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>{showStats ? (isZh ? "隐藏事件统计信息" : "Hide Stats") : (isZh ? "显示事件统计信息" : "Show Stats")}</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {hasSavedDraft && (
                <button
                  type="button"
                  onClick={() => {
                    handleRestoreOfflineDraft();
                    setCreateOpen(true);
                  }}
                  className="rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 cursor-pointer"
                >
                  {t("incident.restoreDraft")}
                </button>
              )}
              <button
                type="button"
                onClick={refreshAll}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                title={isZh ? "刷新列表" : "Refresh"}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${listQuery.isFetching ? "animate-spin" : ""}`} />
              </button>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t("incident.newTicket")}</span>
              </button>
            </div>
          </div>

          {/* Interactive Clickable KPI Statistics Strip */}
          {showStats && (
            <div className="grid grid-cols-2 gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3 sm:grid-cols-4">
              {(
                [
                  { key: "OPEN", label: isZh ? "未完成事件" : "Open Incidents", val: consoleStats.open, txt: "text-slate-500", num: "text-slate-900", ring: "ring-indigo-500 bg-indigo-50/40" },
                  { key: "URGENT", label: isZh ? "紧急 / 高优 (P1-P2)" : "Critical / High", val: consoleStats.urgent, txt: "text-rose-600", num: "text-rose-700", ring: "ring-rose-500 bg-rose-50/40" },
                  { key: "SLA_RISK", label: isZh ? "SLA 预警 / 违约" : "SLA Warning / Breached", val: consoleStats.slaRisk, txt: "text-amber-700", num: "text-amber-700", ring: "ring-amber-500 bg-amber-50/40" },
                  { key: "PAUSED", label: isZh ? "SLA 暂停中 (等待)" : "SLA Paused", val: consoleStats.paused, txt: "text-indigo-600", num: "text-indigo-700", ring: "ring-indigo-500 bg-indigo-50/40" },
                ] as const
              ).map((c) => {
                const active = statFilter === c.key;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => {
                      setPriorityFilter("");
                      setStateFilter("");
                      setSlaFilter("");
                      setAssigneeFilter("");
                      setSearchText("");
                      setStatFilter((prev) => (prev === c.key ? "NONE" : c.key));
                    }}
                    className={`text-left rounded-xl px-3.5 py-2.5 transition cursor-pointer ring-1 ${
                      active ? `ring-2 ${c.ring} shadow-xs` : "bg-white ring-slate-200/70 hover:ring-indigo-300"
                    }`}
                  >
                    <div className={`text-[11px] ${c.txt}`}>{c.label}</div>
                    <div className={`mt-0.5 text-lg font-bold ${c.num}`}>{c.val}</div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Common Filter Conditions Bar + Removable Filter Pills */}
          <div className="border-b border-slate-100 px-5 py-3 space-y-2.5 bg-white">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
                <Filter className="h-3.5 w-3.5 text-indigo-600" />
                <span>{isZh ? "常用筛选：" : "Filters:"}</span>
              </span>

              <select
                value={priorityFilter}
                onChange={(e) => setPriorityFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 cursor-pointer"
              >
                <option value="">{isZh ? "优先级：全部" : "Priority: All"}</option>
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {priorityLabel(p)} ({p})
                  </option>
                ))}
              </select>

              <select
                value={stateFilter}
                onChange={(e) => setStateFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 cursor-pointer"
              >
                <option value="">{isZh ? "状态：全部" : "Status: All"}</option>
                {STATES.map((s) => (
                  <option key={s} value={s}>
                    {t(`incident.states.${s}`)}
                  </option>
                ))}
              </select>

              <select
                value={slaFilter}
                onChange={(e) => setSlaFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 cursor-pointer"
              >
                <option value="">{isZh ? "SLA 状态：全部" : "SLM Status: All"}</option>
                <option value="RUNNING">{t("incident.slaStatus.RUNNING")}</option>
                <option value="PAUSED">{t("incident.slaStatus.PAUSED")}</option>
                <option value="BREACHED">{t("incident.slaStatus.BREACHED")}</option>
                <option value="MET">{t("incident.slaStatus.MET")}</option>
              </select>

              <select
                value={assigneeFilter}
                onChange={(e) => setAssigneeFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 cursor-pointer"
              >
                <option value="">{isZh ? "受理人：全部" : "Assignee: All"}</option>
                <option value="UNASSIGNED">{isZh ? "未指派" : "Unassigned"}</option>
                {(assigneesQuery.data?.data.users ?? []).map((u) => (
                  <option key={u.userId} value={String(u.userId)}>
                    {u.displayName[locale]}
                  </option>
                ))}
              </select>

              {activeFilterChips.map((ch) => (
                <span
                  key={ch.key}
                  className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-1 text-[11px] font-medium text-white"
                >
                  <span>{ch.label}</span>
                  <button
                    type="button"
                    onClick={ch.onClear}
                    className="rounded-full p-0.5 hover:bg-indigo-500 cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}

              {(activeFilterChips.length > 0 || searchText) && (
                <button
                  type="button"
                  onClick={() => {
                    setPresetView("ALL");
                    setPriorityFilter("");
                    setStateFilter("");
                    setSlaFilter("");
                    setAssigneeFilter("");
                    setSearchText("");
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-indigo-600 cursor-pointer"
                >
                  {isZh ? "重置全部" : "Reset All"}
                </button>
              )}
            </div>

            {/* Search Box + Count + Export + Visible Columns */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-500">
                {isZh
                  ? `共有 ${filteredAndSortedItems.length} 个事件（总计 ${rawItems.length}），已选定 ${selectedRowIds.length} 个`
                  : `Showing ${filteredAndSortedItems.length} of ${rawItems.length} incidents · ${selectedRowIds.length} selected`}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{isZh ? "导出 CSV" : "Export"}</span>
                </button>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    placeholder={isZh ? "搜索单号、摘要、客户、受理人、CI..." : "Search ID, summary, customer, CI..."}
                    className="w-64 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-7 py-1.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {searchText && (
                    <button
                      type="button"
                      onClick={() => setSearchText("")}
                      className="absolute right-2 top-2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setColMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Columns className="h-3.5 w-3.5 text-indigo-600" />
                    <span>{isZh ? "可见列" : "Columns"}</span>
                    <ChevronDown className="h-3 w-3" />
                  </button>
                  {colMenuOpen && (
                    <div className="absolute right-0 z-30 mt-1.5 w-48 rounded-xl bg-white p-2 shadow-xl ring-1 ring-slate-900/10 space-y-1">
                      {(
                        [
                          ["priority", isZh ? "优先级" : "Priority"],
                          ["ticketNo", isZh ? "显示 ID" : "Display ID"],
                          ["state", isZh ? "状态" : "Status"],
                          ["sla", isZh ? "SLA 状态" : "SLM Status"],
                          ["customerName", isZh ? "客户全名" : "Customer"],
                          ["assigneeName", isZh ? "受理人名称" : "Assignee"],
                          ["sentiment", isZh ? "情感" : "Sentiment"],
                          ["primaryCiCode", isZh ? "关联 CI" : "Linked CI"],
                          ["title", isZh ? "摘要" : "Summary"],
                          ["createdAtUtc", isZh ? "创建时间" : "Created At"],
                        ] as [ColumnKey, string][]
                      ).map(([k, lbl]) => (
                        <label key={k} className="flex items-center gap-2 rounded-lg px-2 py-1 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={visibleCols[k]}
                            onChange={(e) => setVisibleCols((prev) => ({ ...prev, [k]: e.target.checked }))}
                          />
                          <span>{lbl}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Zero-Horizontal-Scroll Sortable Data Table */}
          <div className="overflow-hidden">
            <table className="w-full table-fixed divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 select-none">
                <tr>
                  <th className="w-8 px-2 py-2.5">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={(e) =>
                        setSelectedRowIds(e.target.checked ? filteredAndSortedItems.map((i) => i.id) : [])
                      }
                    />
                  </th>
                  <th className="w-6 px-0.5 py-2.5" title={isZh ? "重大事件标记" : "Major Flag"} />
                  {visibleCols.priority && (
                    <th className="w-[62px] px-1.5 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("priority")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "优先级" : "Prio"} {renderSortIcon("priority")}</span>
                    </th>
                  )}
                  {visibleCols.ticketNo && (
                    <th className="w-[126px] px-2 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("ticketNo")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "事件单号" : "ID"} {renderSortIcon("ticketNo")}</span>
                    </th>
                  )}
                  {visibleCols.state && (
                    <th className="w-[78px] px-1.5 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("state")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "状态" : "Status"} {renderSortIcon("state")}</span>
                    </th>
                  )}
                  {visibleCols.sla && (
                    <th className="w-[148px] px-1.5 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("sla")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "SLA 状态" : "SLA"} {renderSortIcon("sla")}</span>
                    </th>
                  )}
                  {visibleCols.customerName && (
                    <th className="w-[108px] px-2 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("customerName")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "客户" : "Customer"} {renderSortIcon("customerName")}</span>
                    </th>
                  )}
                  {visibleCols.assigneeName && (
                    <th className="w-[88px] px-1.5 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("assigneeName")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "受理人" : "Assignee"} {renderSortIcon("assigneeName")}</span>
                    </th>
                  )}
                  {visibleCols.sentiment && (
                    <th className="w-[62px] px-1.5 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("sentiment")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "情感" : "Mood"} {renderSortIcon("sentiment")}</span>
                    </th>
                  )}
                  {visibleCols.primaryCiCode && (
                    <th className="w-[104px] px-1.5 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("primaryCiCode")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "关联 CI" : "CI"} {renderSortIcon("primaryCiCode")}</span>
                    </th>
                  )}
                  {visibleCols.title && (
                    <th className="px-2 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("title")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "摘要" : "Summary"} {renderSortIcon("title")}</span>
                    </th>
                  )}
                  {visibleCols.createdAtUtc && (
                    <th className="w-[110px] px-2 py-2.5 cursor-pointer hover:text-indigo-700" onClick={() => toggleSort("createdAtUtc")}>
                      <span className="inline-flex items-center gap-0.5">{isZh ? "创建时间" : "Created"} {renderSortIcon("createdAtUtc")}</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredAndSortedItems.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-6 py-12 text-center text-slate-400">
                      {listQuery.isLoading
                        ? isZh ? "正在加载事件列表..." : "Loading incidents..."
                        : isZh ? "没有匹配当前筛选条件的事件单" : "No incidents match current filters"}
                    </td>
                  </tr>
                ) : (
                  filteredAndSortedItems.map((item) => {
                    const checked = selectedRowIds.includes(item.id);
                    return (
                      <tr
                        key={item.id}
                        className={`group transition hover:bg-indigo-50/40 ${checked ? "bg-indigo-50/30" : ""}`}
                      >
                        <td className="px-2 py-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedRowIds((prev) =>
                                e.target.checked ? [...prev, item.id] : prev.filter((x) => x !== item.id),
                              )
                            }
                          />
                        </td>
                        <td className="px-0.5 py-2.5">
                          <Flag
                            className={`h-3.5 w-3.5 ${
                              item.majorIncident || item.priority === "P1"
                                ? "fill-rose-500 text-rose-600"
                                : "fill-amber-400 text-amber-500"
                            }`}
                          />
                        </td>
                        {visibleCols.priority && (
                          <td className="px-1.5 py-2.5">
                            <span
                              className={`inline-block min-w-[40px] rounded-full px-2 py-0.5 text-center text-[11px] font-bold ${priorityBadgeClass(item.priority)}`}
                            >
                              {priorityLabel(item.priority)}
                            </span>
                          </td>
                        )}
                        {visibleCols.ticketNo && (
                          <td className="px-2 py-2.5 truncate">
                            <button
                              type="button"
                              onClick={() => openIncidentDetail(item.id)}
                              className="font-mono text-[11px] font-semibold text-blue-600 hover:text-indigo-800 hover:underline cursor-pointer truncate block max-w-full"
                              title={item.ticketNo}
                            >
                              {item.ticketNo}
                            </button>
                          </td>
                        )}
                        {visibleCols.state && (
                          <td className="px-1.5 py-2.5 truncate">
                            <StatusBadge
                              tone={
                                item.state === "RESOLVED" || item.state === "CLOSED"
                                  ? "ok"
                                  : item.state === "PENDING"
                                    ? "warn"
                                    : "info"
                              }
                            >
                              {t(`incident.states.${item.state}`)}
                            </StatusBadge>
                          </td>
                        )}
                        {visibleCols.sla && (
                          <td className="px-1.5 py-2.5 truncate">
                            {(() => {
                              const light = getSlaTrafficLight(item.sla);
                              const badgeCls =
                                light === "RED"
                                  ? "bg-rose-50 text-rose-700 ring-rose-200 font-semibold"
                                  : light === "ORANGE"
                                    ? "bg-orange-50 text-orange-700 ring-orange-200 font-semibold"
                                    : light === "GREEN"
                                      ? "bg-emerald-50 text-emerald-700 ring-emerald-200 font-medium"
                                      : "bg-slate-50 text-slate-500 ring-slate-200";
                              const dotCls =
                                light === "RED"
                                  ? "bg-rose-600"
                                  : light === "ORANGE"
                                    ? "bg-orange-500"
                                    : light === "GREEN"
                                      ? "bg-emerald-500"
                                      : "bg-slate-400";
                              const lbl = slaConsoleLabel(item);
                              return (
                                <span
                                  title={lbl}
                                  className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[10px] ring-1 ${badgeCls}`}
                                >
                                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotCls}`} />
                                  <span className="truncate">{lbl}</span>
                                </span>
                              );
                            })()}
                          </td>
                        )}
                        {visibleCols.customerName && (
                          <td className="px-2 py-2.5 truncate text-slate-800" title={item.customerName || "—"}>
                            {item.customerName || "—"}
                          </td>
                        )}
                        {visibleCols.assigneeName && (
                          <td className="px-1.5 py-2.5 truncate text-slate-700">
                            <BilingualText value={item.assigneeName} locale={locale} />
                          </td>
                        )}
                        {visibleCols.sentiment && (
                          <td className="px-1.5 py-2.5 truncate">
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${
                                item.sentiment === "NEGATIVE"
                                  ? "bg-rose-50 text-rose-700"
                                  : item.sentiment === "POSITIVE"
                                    ? "bg-emerald-50 text-emerald-700"
                                    : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {sentimentLabel(item.sentiment)}
                            </span>
                          </td>
                        )}
                        {visibleCols.primaryCiCode && (
                          <td className="px-1.5 py-2.5 truncate">
                            {item.primaryCiCode ? (
                              <code
                                title={item.primaryCiCode}
                                className="block truncate rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700"
                              >
                                {item.primaryCiCode}
                              </code>
                            ) : (
                              "—"
                            )}
                          </td>
                        )}
                        {visibleCols.title && (
                          <td className="px-2 py-2.5">
                            <button
                              type="button"
                              onClick={() => openIncidentDetail(item.id)}
                              className="block truncate text-left font-medium text-slate-900 hover:text-indigo-700 cursor-pointer max-w-full"
                              title={item.title}
                            >
                              {item.title}
                            </button>
                          </td>
                        )}
                        {visibleCols.createdAtUtc && (
                          <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] text-slate-500">
                            {formatLocal(item.createdAtUtc)}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // DESKTOP VIEW B: BMC Helix ITSM Full Incident Detail View (Screenshot 2)
  // =========================================================================
  if (detailQuery.isLoading || !detail || !inc) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => setOpenedId(null)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-xs ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{isZh ? "返回事件列表" : "Back to Incident Console"}</span>
        </button>
        {detailQuery.isError ? (
          <FormlessCard className="p-6 text-sm text-rose-700">
            {isZh ? "加载事件详情失败，请点击返回重试。" : "Failed to load incident detail."}
          </FormlessCard>
        ) : (
          <div className="h-96 animate-pulse rounded-2xl bg-white/80 ring-1 ring-slate-200" />
        )}
      </div>
    );
  }

  // Compute live SLA Progress Percentage for Screenshot 2 horizontal bar
  const slaPct = (() => {
    if (!inc.sla || inc.sla.targetSeconds <= 0) return 0;
    if (inc.sla.status === "BREACHED") return 100;
    const raw = Math.round((inc.sla.elapsedWorkSeconds * 100) / inc.sla.targetSeconds);
    return Math.max(4, Math.min(100, raw));
  })();

  const slaTrafficLight = getSlaTrafficLight(inc.sla);
  const slaBarColor =
    slaTrafficLight === "RED"
      ? "bg-rose-600"
      : slaTrafficLight === "ORANGE"
        ? "bg-orange-500"
        : slaTrafficLight === "GREEN"
          ? "bg-emerald-500"
          : "bg-slate-400";
  const slaTextColor =
    slaTrafficLight === "RED"
      ? "text-rose-700"
      : slaTrafficLight === "ORANGE"
        ? "text-orange-700"
        : "text-emerald-700";
  const targetResponseUtc = getTargetResponseUtc(inc);
  const targetResolutionUtc = getTargetResolutionUtc(inc);

  const filteredActivities = detail.activities.filter((a) =>
    activityFilter === "ALL" ? true : a.visibility === activityFilter,
  );

  // Reusable Side Rail (Activity Log / Resources / Ask OpsAI)
  const sideRailNode = (
    <aside className="lg:col-span-4 rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/[0.06] overflow-hidden flex flex-col">
      {/* 4 Side Tabs: Activity / Audit / Resources / Ask OpsAI */}
      <div className="grid grid-cols-4 border-b border-slate-200 bg-slate-50/60 text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => setRailTab("activity")}
          className={`flex items-center justify-center gap-1 py-3 border-b-2 transition cursor-pointer ${
            railTab === "activity"
              ? "border-indigo-600 bg-white text-indigo-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>{isZh ? "活动日志" : "Activity"}</span>
        </button>
        <button
          type="button"
          onClick={() => setRailTab("audit")}
          className={`flex items-center justify-center gap-1 py-3 border-b-2 transition cursor-pointer ${
            railTab === "audit"
              ? "border-indigo-600 bg-white text-indigo-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <Timer className="h-3.5 w-3.5" />
          <span>{isZh ? "审计日志" : "Audit"}</span>
        </button>
        <button
          type="button"
          onClick={() => setRailTab("resources")}
          className={`flex items-center justify-center gap-1 py-3 border-b-2 transition cursor-pointer ${
            railTab === "resources"
              ? "border-indigo-600 bg-white text-indigo-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>{isZh ? "资源" : "Resources"}</span>
        </button>
        <button
          type="button"
          onClick={() => setRailTab("askAi")}
          className={`flex items-center justify-center gap-1 py-3 border-b-2 transition cursor-pointer ${
            railTab === "askAi"
              ? "border-amber-500 bg-white text-amber-700"
              : "border-transparent text-slate-600 hover:text-slate-900"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-500" />
          <span>OpsAI</span>
        </button>
      </div>

      {railTab === "audit" && accessToken && (
        <div className="p-4 max-h-[680px] overflow-y-auto">
          <AuditTrailTimeline
            token={accessToken}
            moduleKey="incident"
            recordId={inc.id}
            locale={locale}
            timezone={effectiveTZ}
          />
        </div>
      )}

      {railTab === "activity" && (
        <div className="p-4 space-y-4">
          <form onSubmit={handlePostActivity} className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-700">
                {isZh ? "新增工作日志 / 回复" : "New note"}
              </span>
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setCommentVis("PUBLIC")}
                  className={`rounded-md px-2 py-0.5 font-medium cursor-pointer ${
                    commentVis === "PUBLIC" ? "bg-indigo-600 text-white" : "text-slate-600"
                  }`}
                >
                  {t("incident.publicReply")}
                </button>
                <button
                  type="button"
                  onClick={() => setCommentVis("INTERNAL")}
                  className={`rounded-md px-2 py-0.5 font-medium cursor-pointer ${
                    commentVis === "INTERNAL" ? "bg-amber-500 text-white" : "text-slate-600"
                  }`}
                >
                  {t("incident.internalNote")}
                </button>
              </div>
            </div>
            <textarea
              rows={3}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={
                isZh
                  ? "输入排查记录、根因定位或客户沟通进展..."
                  : "Start typing to add a note..."
              }
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={!commentText.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
              >
                <Send className="h-3 w-3" />
                <span>{t("incident.postComment")}</span>
              </button>
            </div>
          </form>

          <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500">
            <span>
              {isZh
                ? `第 1 至 ${filteredActivities.length} 条记录（共 ${detail.activities.length} 条）`
                : `1–${filteredActivities.length} of ${detail.activities.length} entries`}
            </span>
            <select
              value={activityFilter}
              onChange={(e) => setActivityFilter(e.target.value as "ALL" | "PUBLIC" | "INTERNAL")}
              className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 cursor-pointer"
            >
              <option value="ALL">{isZh ? "筛选：全部" : "Filter: All"}</option>
              <option value="PUBLIC">{isZh ? "仅公开" : "Public Only"}</option>
              <option value="INTERNAL">{isZh ? "仅内部笔记" : "Internal Only"}</option>
            </select>
          </div>

          <ol className="space-y-2.5 max-h-[580px] overflow-y-auto pr-1">
            {filteredActivities.map((act) => {
              const isSLA = act.content.toLowerCase().includes("sla");
              return (
                <li
                  key={act.id}
                  className={`rounded-xl p-3 text-xs ring-1 ${
                    isSLA
                      ? "bg-rose-50/50 ring-rose-200/70"
                      : act.visibility === "INTERNAL"
                        ? "bg-amber-50/60 ring-amber-200/70"
                        : "bg-slate-50/80 ring-slate-200/60"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <span className="mt-0.5 shrink-0">
                      {isSLA ? (
                        <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                      ) : act.visibility === "INTERNAL" ? (
                        <Edit3 className="h-3.5 w-3.5 text-amber-600" />
                      ) : (
                        <UserCircle2 className="h-3.5 w-3.5 text-indigo-600" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-slate-800 truncate">{act.actorName}</span>
                        <span className="font-mono text-[10px] text-slate-400 shrink-0">
                          {formatLocal(act.createdAtUtc)}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-700 leading-relaxed whitespace-pre-wrap">{act.content}</p>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {railTab === "resources" && (
        <div className="p-4 space-y-3 text-xs">
          <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70 space-y-1.5">
            <div className="font-bold text-slate-900">{isZh ? "当前匹配 SLA 策略" : "Matched SLA Policy"}</div>
            {inc.sla ? (
              <>
                <BilingualText value={inc.sla.policyName} locale={locale} className="text-indigo-700 font-semibold" />
                <div className="text-[11px] text-slate-500">
                  Code: <code>{inc.sla.policyCode}</code> · timer_version: <code>v{inc.sla.timerVersion}</code>
                </div>
                <div className="text-[11px] text-slate-500">
                  {isZh ? "目标时长" : "Target"}: {formatDuration(inc.sla.targetSeconds)} · {isZh ? "已累计" : "Elapsed"}: {formatDuration(inc.sla.elapsedWorkSeconds)}
                </div>
              </>
            ) : (
              <div className="text-slate-500">—</div>
            )}
          </div>
          <div className="rounded-xl bg-indigo-50/60 p-3 ring-1 ring-indigo-200/70 space-y-1.5">
            <div className="font-bold text-indigo-900">{isZh ? "推荐应急处置手册 (SOP)" : "Recommended Runbooks"}</div>
            <ul className="list-disc pl-4 space-y-1 text-slate-700">
              <li>{isZh ? "SOP-001: 数据库连接池饱和应急限流与只读切流操作规程" : "SOP-001: DB Connection Pool Throttling & Read-Replica Failover"}</li>
              <li>{isZh ? "SOP-004: 重大 P1 事件 15 分钟客户通告模板" : "SOP-004: Major P1 Incident 15-min Customer Update Template"}</li>
              <li>{isZh ? "SOP-009: 基于 CMDB 5 跳闭包表的上游影响面核验清单" : "SOP-009: CMDB 5-Hop Closure Blast Radius Checklist"}</li>
            </ul>
          </div>
        </div>
      )}

      {railTab === "askAi" && (
        <div className="p-4 space-y-3 text-xs">
          <div className="rounded-xl bg-gradient-to-br from-amber-50 to-indigo-50 p-3 ring-1 ring-amber-200/70">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <Bot className="h-4 w-4 text-indigo-600" />
              <span>{isZh ? "OpsAI 嵌入式事件助手" : "Embedded OpsAI Assistant"}</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-600">
              {isZh
                ? "基于当前事件单、实时 SLA 与 CMDB 拓扑闭包证据生成，杜绝幻觉编造。"
                : "Grounded in live incident, SLA tracker, and CMDB topology closure facts."}
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              isZh ? "分析当前根因与拓扑影响面" : "Analyze root cause & CMDB impact",
              isZh ? "起草客户安抚公开回复" : "Draft customer reassurance reply",
              isZh ? "生成 ITIL 标准解决方案" : "Draft ITIL resolution note",
            ].map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void handleAskOpsAI(q)}
                className="rounded-lg bg-indigo-50 px-2.5 py-1.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100 cursor-pointer"
              >
                ✨ {q}
              </button>
            ))}
          </div>

          <div className="flex gap-1.5">
            <input
              value={askPrompt}
              onChange={(e) => setAskPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleAskOpsAI();
                }
              }}
              placeholder={isZh ? "向 OpsAI 提问..." : "Ask OpsAI about this incident..."}
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="button"
              disabled={askLoading}
              onClick={() => void handleAskOpsAI()}
              className="rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {askLoading ? "..." : isZh ? "发送" : "Ask"}
            </button>
          </div>

          {askResult && (
            <div className="rounded-xl bg-white p-3 ring-1 ring-indigo-200 space-y-2">
              <div className="text-[11px] font-semibold text-indigo-700">✨ OpsAI {isZh ? "建议结果" : "Response"}</div>
              <p className="whitespace-pre-wrap text-slate-800 leading-relaxed">{askResult.resultText}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setCommentText(askResult.resultText);
                    setRailTab("activity");
                  }}
                  className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                >
                  {isZh ? "填入活动日志" : "Copy to Activity"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveInline({ resolutionNote: askResult.resultText })}
                  className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                >
                  {isZh ? "应用到解决方案" : "Apply to Resolution"}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </aside>
  );

  // Reusable Polish Preview Banner (shown inline right under Title / Description / Resolution Note)
  const renderPolishPreview = (targetField: "title" | "description" | "resolutionNote") => {
    if (!polishPreview || polishPreview.field !== targetField) return null;
    return (
      <div className="mt-2 rounded-xl bg-gradient-to-r from-indigo-50 to-amber-50/70 p-3 ring-1 ring-indigo-300 space-y-2 text-xs">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1 font-bold text-indigo-800">
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>{isZh ? "AI 润色建议预览" : "AI Polish Suggestion"}</span>
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleApplyPolish()}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >
              <Check className="h-3 w-3" />
              <span>{isZh ? "一键应用" : "Apply"}</span>
            </button>
            <button
              type="button"
              onClick={() => setPolishPreview(null)}
              className="rounded-lg bg-white px-2 py-1 text-[11px] text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              {isZh ? "取消" : "Dismiss"}
            </button>
          </div>
        </div>
        <div className="rounded-lg bg-white/95 p-2.5 text-slate-900 whitespace-pre-wrap leading-relaxed ring-1 ring-indigo-100">
          {polishPreview.result.resultText}
        </div>
        {polishPreview.result.bulletPoints.length > 0 && (
          <div className="text-[11px] text-indigo-700">{polishPreview.result.bulletPoints[0]}</div>
        )}
      </div>
    );
  };

  // Main Detail Pane (65% — Screenshot 2 fidelity)
  const mainDetailNode = (
    <div className="lg:col-span-8 rounded-2xl bg-white shadow-sm ring-1 ring-slate-900/[0.06] overflow-hidden divide-y divide-slate-200/80">
      {/* 1. Top Ticket Header: ID, Priority, Title (+ AI Polish), Created/Updated, Status, Major Incident, Resolution Note (+ AI Polish) */}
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
            <code className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-bold text-slate-800">
              {inc.ticketNo}
            </code>
            <select
              value={inc.priority}
              disabled={inc.state === "CLOSED"}
              onChange={(e) => void handleSaveInline({ priority: e.target.value })}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold cursor-pointer ${priorityBadgeClass(inc.priority)}`}
            >
              {PRIORITIES.map((p) => (
                <option key={p} value={p} className="bg-white text-slate-900">
                  {priorityLabel(p)} ({p})
                </option>
              ))}
            </select>
            {inc.majorIncident && (
              <StatusBadge tone="error">
                <Flame className="h-3 w-3" />
                {isZh ? "重大事件" : "Major Incident"}
              </StatusBadge>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setRailPosition((p) => (p === "right" ? "left" : "right"))}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
              title={isZh ? "切换活动日志在左侧或右侧显示" : "Toggle Activity Rail Left/Right"}
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-indigo-600" />
              <span>{railPosition === "left" ? (isZh ? "日志：左侧" : "Log: Left") : (isZh ? "日志：右侧" : "Log: Right")}</span>
            </button>
            <button
              type="button"
              onClick={refreshAll}
              className="rounded-lg bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200 cursor-pointer"
              title={isZh ? "刷新详情" : "Refresh"}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${detailQuery.isFetching ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Title Field + Top-Right AI Polish Button */}
        <div>
          <div className="mb-1 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-400">
              {isZh ? "事件标题（点击原位编辑）" : "Incident Title (Click to edit inline)"}
            </span>
            <button
              type="button"
              disabled={inc.state === "CLOSED" || polishLoadingField === "title"}
              onClick={() => void handlePolishField("title", editingTitle ? draftTitle : inc.title)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200/80 hover:bg-indigo-100 disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-amber-500" />
              <span>{polishLoadingField === "title" ? (isZh ? "润色中..." : "Polishing...") : (isZh ? "AI 润色" : "AI Polish")}</span>
            </button>
          </div>

          {editingTitle ? (
            <div className="flex items-center gap-2">
              <input
                autoFocus
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="flex-1 rounded-xl bg-slate-50 px-3 py-2 text-lg font-bold text-slate-900 ring-2 ring-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleSaveInline({ title: draftTitle })}
                className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-medium text-white cursor-pointer"
              >
                {t("incident.save")}
              </button>
              <button
                type="button"
                onClick={() => setEditingTitle(false)}
                className="rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600 cursor-pointer"
              >
                {t("incident.cancel")}
              </button>
            </div>
          ) : (
            <div
              onClick={() => {
                if (inc.state !== "CLOSED") {
                  setDraftTitle(inc.title);
                  setEditingTitle(true);
                }
              }}
              className="group flex items-start justify-between gap-2 rounded-xl -mx-2 px-2 py-1 hover:bg-slate-50 transition cursor-pointer"
            >
              <h1 className="text-xl font-bold tracking-tight text-slate-900">{inc.title}</h1>
              {inc.state !== "CLOSED" && (
                <Edit3 className="h-4 w-4 shrink-0 text-slate-300 group-hover:text-indigo-600 mt-1" />
              )}
            </div>
          )}
          {renderPolishPreview("title")}
        </div>

        {/* Meta Row: Created / Updated / Status Transitions / Major Incident */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs pt-1">
          <div className="space-y-1 text-slate-500">
            <div>
              {isZh ? "创建时间" : "Created"}:{" "}
              <span className="font-mono text-slate-700">{formatLocal(inc.createdAtUtc)}</span>
            </div>
            <div>
              {isZh ? "更新时间" : "Updated"}:{" "}
              <span className="font-mono text-slate-700">{formatLocal(inc.updatedAtUtc)}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">{isZh ? "当前状态" : "Status"}:</span>
              <StatusBadge
                tone={
                  inc.state === "RESOLVED" || inc.state === "CLOSED"
                    ? "ok"
                    : inc.state === "PENDING"
                      ? "warn"
                      : "info"
                }
              >
                {t(`incident.states.${inc.state}`)}
              </StatusBadge>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {inc.allowedNextStates.map((nextSt) => (
                <button
                  key={nextSt}
                  type="button"
                  onClick={() => void handleTransition(inc.id, nextSt)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                    nextSt === "PENDING"
                      ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
                      : nextSt === "RESOLVED"
                        ? "bg-emerald-600 text-white hover:bg-emerald-700"
                        : "bg-slate-900 text-white hover:bg-slate-800"
                  }`}
                >
                  {nextSt === "PENDING" ? <PauseCircle className="h-3 w-3" /> : <PlayCircle className="h-3 w-3" />}
                  <span>→ {t(`incident.states.${nextSt}`)}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-slate-500">{isZh ? "重大事件" : "Major Incident"}:</span>
              <button
                type="button"
                disabled={inc.state === "CLOSED"}
                onClick={() => void handleSaveInline({ majorIncident: !inc.majorIncident })}
                className="rounded-lg bg-slate-100 px-2 py-0.5 font-semibold text-slate-800 hover:bg-slate-200 cursor-pointer"
              >
                {inc.majorIncident ? (isZh ? "是 (Yes)" : "Yes") : (isZh ? "否 (No)" : "No")}
              </button>
            </div>
            <div className="text-[11px] text-indigo-600 font-medium">
              {isZh ? `所在区域：${inc.siteRegion}` : `Site Region: ${inc.siteRegion}`}
            </div>
          </div>
        </div>

        {/* Resolution Note Field + Top-Right AI Polish Button (Screenshot 2 placement) */}
        <div className="rounded-xl bg-slate-50/80 p-3.5 ring-1 ring-slate-200/70">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              {isZh ? "解决方案说明 (Resolution Note)" : "Resolution Note"}
            </span>
            <button
              type="button"
              disabled={inc.state === "CLOSED" || polishLoadingField === "resolutionNote"}
              onClick={() =>
                void handlePolishField("resolutionNote", editingRes ? draftRes : inc.resolutionNote)
              }
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200/80 hover:bg-indigo-100 disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-amber-500" />
              <span>{polishLoadingField === "resolutionNote" ? (isZh ? "润色中..." : "Polishing...") : (isZh ? "AI 润色" : "AI Polish")}</span>
            </button>
          </div>
          {editingRes ? (
            <div className="space-y-2">
              <textarea
                rows={3}
                autoFocus
                value={draftRes}
                onChange={(e) => setDraftRes(e.target.value)}
                placeholder={isZh ? "输入故障根因、修复步骤与验证结论..." : "Enter root cause and resolution steps..."}
                className="w-full rounded-xl bg-white p-2.5 text-xs text-slate-800 ring-2 ring-indigo-500 focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveInline({ resolutionNote: draftRes })}
                  className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white cursor-pointer"
                >
                  {t("incident.save")}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingRes(false)}
                  className="rounded-lg bg-white px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200 cursor-pointer"
                >
                  {t("incident.cancel")}
                </button>
              </div>
            </div>
          ) : (
            <div
              onClick={() => {
                if (inc.state !== "CLOSED") {
                  setDraftRes(inc.resolutionNote);
                  setEditingRes(true);
                }
              }}
              className="group flex items-start justify-between gap-2 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap cursor-pointer"
            >
              <span>
                {inc.resolutionNote || (isZh ? "点击填写解决方案说明，或点击右上角「AI 润色」自动起草..." : "Click to document resolution note, or click AI Polish...")}
              </span>
              {inc.state !== "CLOSED" && <Edit3 className="h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-indigo-600" />}
            </div>
          )}
          {renderPolishPreview("resolutionNote")}
        </div>

        {/* 2. Full-Width Visual SLA Progress Bar (Traffic-Light Green/Orange/Red + Target Response & Resolution Times!) */}
        <div className="pt-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px] flex items-center">
              <span
                className={`z-10 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white shadow-2xs ${slaBarColor}`}
                title="SLA timer_version"
              >
                {inc.sla?.timerVersion ?? 1}
              </span>
              <div className="relative -ml-1.5 h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${slaBarColor}`}
                  style={{ width: `${slaPct}%` }}
                />
                {/* 70% Orange Warning & 90% Red Critical Milestone Ticks */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-white/90"
                  style={{ left: "70%" }}
                  title={isZh ? "70% 橙色预警线" : "70% Orange Warning"}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-white/90"
                  style={{ left: "90%" }}
                  title={isZh ? "90% 红色高危线" : "90% Red Critical"}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
              {inc.sla ? (
                <>
                  <span className={`font-bold ${slaTextColor}`}>
                    SLA {t(`incident.slaStatus.${inc.sla.status}`)} ({slaPct}%)
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 font-mono">
                    {isZh ? "目标响应" : "Target Response"}: {formatLocal(targetResponseUtc)}
                  </span>
                  <span className={`rounded-md px-2 py-0.5 font-mono font-semibold ring-1 ${
                    slaTrafficLight === "RED"
                      ? "bg-rose-50 text-rose-700 ring-rose-200"
                      : slaTrafficLight === "ORANGE"
                        ? "bg-orange-50 text-orange-700 ring-orange-200"
                        : "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  }`}>
                    {isZh ? "目标解决" : "Target Resolution"}: {formatLocal(targetResolutionUtc)}
                  </span>
                </>
              ) : (
                <span className="text-slate-500">{isZh ? "未绑定 SLA" : "No SLA"}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Top Embedded AI Summary Strip (Exact Screenshot 2 "✨ 使用 AI 生成事件摘要") */}
      <div className="bg-gradient-to-r from-indigo-50/70 via-white to-amber-50/50 px-5 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={aiSummaryLoading}
            onClick={() => void handleGenerateSummary()}
            className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 hover:text-indigo-700 cursor-pointer"
          >
            <Sparkles className="h-4 w-4 text-rose-500" />
            <span>
              {aiSummaryLoading
                ? isZh ? "正在融合事件单、SLA 与 CMDB 拓扑生成 AI 总结..." : "Generating grounded AI summary..."
                : isZh ? "使用 OpsAI 生成事件总结" : "Generate Incident Summary with OpsAI"}
            </span>
          </button>
          <button
            type="button"
            disabled={aiSummaryLoading}
            onClick={() => void handleGenerateSummary()}
            className="text-xs font-semibold text-blue-600 hover:underline cursor-pointer"
          >
            {aiSummary ? (isZh ? "刷新总结" : "Refresh Summary") : (isZh ? "总结事件" : "Summarize Incident")}
          </button>
        </div>

        {aiSummary && (
          <div className="mt-2.5 rounded-xl bg-white p-3.5 ring-1 ring-indigo-200/80 space-y-2 text-xs">
            <p className="font-medium text-slate-900 leading-relaxed">{aiSummary.resultText}</p>
            <ul className="list-disc pl-4 space-y-1 text-slate-600">
              {aiSummary.bulletPoints.map((bp, i) => (
                <li key={i}>{bp}</li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {aiSummary.groundedFacts.map((f, i) => (
                <code key={i} className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-[10px] text-indigo-700">
                  ✓ {f}
                </code>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 4. Customer Info Strip (Exact Screenshot 2 Horizontal Bar + Inline Edit Mode) */}
      <div className="px-5 py-3.5">
        {editingMeta ? (
          <div className="space-y-3 rounded-2xl bg-indigo-50/40 p-4 ring-1 ring-indigo-200/80 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-100 pb-2.5">
              <span className="font-bold text-indigo-900 inline-flex items-center gap-1.5">
                <Edit3 className="h-3.5 w-3.5 text-indigo-600" />
                <span>{isZh ? "编辑事件客户与详情信息（修改后自动记录审计日志）" : "Edit Incident Customer & Metadata"}</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingMeta}
                  onClick={() => void handleSaveMeta()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>{savingMeta ? (isZh ? "保存中..." : "Saving...") : (isZh ? "保存修改" : "Save Changes")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingMeta(false)}
                  className="rounded-lg bg-white px-3 py-1.5 font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  {t("incident.cancel")}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "客户 / 报障人（支持搜索）" : "Customer (Searchable)"}</span>
                <SearchableUserSelect
                  users={(orgQuery.data?.data.users ?? []).map((u) => ({
                    id: u.id,
                    name: u.displayName[locale] || u.username,
                    username: u.username,
                    email: u.email,
                    phone: u.phone,
                    subtitle: u.jobTitle,
                  }))}
                  selectedId={
                    (orgQuery.data?.data.users ?? []).find(
                      (u) => (u.displayName[locale] || u.username) === draftCustomerName || u.username === draftCustomerName,
                    )?.id ?? 0
                  }
                  selectedText={draftCustomerName}
                  allowFreeText
                  onSelectUser={(opt) => {
                    if (opt) {
                      setDraftCustomerName(opt.name);
                      if (opt.email) setDraftCustomerEmail(opt.email);
                      if (opt.phone) setDraftCustomerPhone(opt.phone);
                    } else {
                      setDraftCustomerName("");
                    }
                  }}
                  onFreeTextChange={(txt) => setDraftCustomerName(txt)}
                  placeholder={isZh ? "搜索姓名/账号/邮箱或输入客户名..." : "Search or enter customer..."}
                />
              </div>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "客户邮箱" : "Customer Email"}</span>
                <input
                  type="email"
                  value={draftCustomerEmail}
                  onChange={(e) => setDraftCustomerEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "联系电话" : "Phone"}</span>
                <input
                  value={draftCustomerPhone}
                  onChange={(e) => setDraftCustomerPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5"
                />
              </label>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-600 ring-1 ring-slate-200">
                <UserCircle2 className="h-5 w-5" />
              </span>
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "客户 Customer" : "Customer"}</div>
                <div className="font-semibold text-blue-700">{inc.customerName}</div>
              </div>
            </div>

            <a href={`mailto:${inc.customerEmail}`} className="inline-flex items-center gap-1.5 text-blue-600 hover:underline">
              <Mail className="h-3.5 w-3.5 text-slate-400" />
              <span>{inc.customerEmail}</span>
            </a>

            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <Phone className="h-3.5 w-3.5 text-slate-400" />
              <span>{inc.customerPhone}</span>
            </span>

            <div className="flex items-center gap-2">
              {inc.state !== "CLOSED" && (
                <button
                  type="button"
                  onClick={openMetaEditor}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>{isZh ? "编辑事件信息" : "Edit Info"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCustomerExpanded((v) => !v)}
                className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline cursor-pointer"
              >
                <span>{isZh ? "查看客户详情" : "Show details"}</span>
                <ChevronRight className={`h-3.5 w-3.5 transition ${customerExpanded ? "rotate-90" : ""}`} />
              </button>
            </div>
          </div>
        )}

        {customerExpanded && !editingMeta && (
          <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-3 ring-1 ring-slate-200/70">
            <div>
              <span className="text-slate-400">{isZh ? "组织路径 OrgPath" : "Org Path"}:</span>
              <div className="font-mono text-slate-800 mt-0.5">{inc.orgPath || "/1001/"}</div>
            </div>
            <div>
              <span className="text-slate-400">{isZh ? "站点区域" : "Site Region"}:</span>
              <div className="font-medium text-slate-800 mt-0.5">{inc.siteRegion}</div>
            </div>
            <div>
              <span className="text-slate-400">{isZh ? "客户情感状态" : "Customer Sentiment"}:</span>
              <div className="mt-0.5 flex gap-1">
                {(["NEGATIVE", "NEUTRAL", "POSITIVE"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    disabled={inc.state === "CLOSED"}
                    onClick={() => void handleSaveInline({ sentiment: s })}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      inc.sentiment === s ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"
                    }`}
                  >
                    {sentimentLabel(s)}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 5. Incident Details 3-Column Reading / Editing Grid + Description (+ AI Polish) + Probable Root Cause Box */}
      <div className="p-5 space-y-4 text-xs">
        {editingMeta ? (
          <div className="grid grid-cols-1 gap-3.5 rounded-2xl bg-slate-50/90 p-4 ring-1 ring-indigo-200/80 md:grid-cols-3">
            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "事件类型 Incident Type" : "Incident Type"}</span>
              <select
                value={draftIncidentType}
                onChange={(e) => setDraftIncidentType(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value="USER_SERVICE_RESTORATION">{isZh ? "用户服务恢复 (USER_SERVICE_RESTORATION)" : "User Service Restoration"}</option>
                <option value="INFRASTRUCTURE_EVENT">{isZh ? "基础设施故障 (INFRASTRUCTURE_EVENT)" : "Infrastructure Event"}</option>
                <option value="USER_SERVICE_REQUEST">{isZh ? "用户服务支持 (USER_SERVICE_REQUEST)" : "User Service Request"}</option>
                <option value="SECURITY_INCIDENT">{isZh ? "安全合规事件 (SECURITY_INCIDENT)" : "Security Incident"}</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "优先级 Priority" : "Priority"}</span>
              <select
                value={draftPriority}
                onChange={(e) => setDraftPriority(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value="P1">P1 · 紧急 (Critical)</option>
                <option value="P2">P2 · 高 (High)</option>
                <option value="P3">P3 · 中 (Medium)</option>
                <option value="P4">P4 · 低 (Low)</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "运营分类 Operational Category" : "Operational Category"}</span>
              <input
                value={draftOpCategory}
                onChange={(e) => setDraftOpCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "报告来源 Reported Source" : "Reported Source"}</span>
              <select
                value={draftReportedSource}
                onChange={(e) => setDraftReportedSource(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value="Zabbix SNMP Trap">Zabbix SNMP Trap</option>
                <option value="Alertmanager / Prometheus">Alertmanager / Prometheus</option>
                <option value="Web Portal">{isZh ? "Web 自助门户 (Web Portal)" : "Web Portal"}</option>
                <option value="Email">{isZh ? "电子邮件 (Email)" : "Email"}</option>
                <option value="Phone">{isZh ? "服务台电话 (Phone)" : "Phone"}</option>
                <option value="ChatOps">{isZh ? "企业微信 / 飞书 (ChatOps)" : "ChatOps"}</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "关联配置项 CI" : "Configuration Item (CI)"}</span>
              <select
                value={draftPrimaryCiId}
                onChange={(e) => setDraftPrimaryCiId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value={0}>{isZh ? "— 不关联 CI —" : "— None —"}</option>
                {(topoQuery.data?.data.graph.nodes ?? []).map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.ciCode} · {n.name[locale]}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "产品分类 Product Category" : "Product Category"}</span>
              <input
                value={draftProdCategory}
                onChange={(e) => setDraftProdCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              />
            </label>

            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "影响服务 Service" : "Affected Service"}</span>
              <input
                value={draftServiceName}
                onChange={(e) => setDraftServiceName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "客户情感" : "Sentiment"}</span>
              <select
                value={draftSentiment}
                onChange={(e) => setDraftSentiment(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value="NEGATIVE">{sentimentLabel("NEGATIVE")}</option>
                <option value="NEUTRAL">{sentimentLabel("NEUTRAL")}</option>
                <option value="POSITIVE">{sentimentLabel("POSITIVE")}</option>
              </select>
            </label>
            <div className="flex items-end justify-end gap-2">
              <button
                type="button"
                disabled={savingMeta}
                onClick={() => void handleSaveMeta()}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingMeta ? (isZh ? "保存中..." : "Saving...") : (isZh ? "保存修改" : "Save")}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="rounded-lg bg-white px-3 py-1.5 font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer"
              >
                {t("incident.cancel")}
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="space-y-3">
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "事件类型 Incident Type" : "Incident Type"}</div>
                <div className="mt-0.5 font-medium text-slate-800">{inc.incidentType}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "报告来源 Reported Source" : "Reported Source"}</div>
                <div className="mt-0.5 font-medium text-slate-800">{inc.reportedSource}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "影响服务 Service" : "Affected Service"}</div>
                <div className="mt-0.5 flex items-center gap-1.5 font-semibold text-blue-700">
                  <span>{String(inc.customFields?.serviceName || (detail.linkedCi ? detail.linkedCi.name[locale] : "Core Banking Service"))}</span>
                  {detail.linkedCi && detail.linkedCi.upstreamImpactedCount > 0 && (
                    <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "报告时间 Reported Date" : "Reported Date"}</div>
                <div className="mt-0.5 font-mono text-slate-800">{formatLocal(inc.createdAtUtc)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "关联配置项 CI" : "Configuration Item (CI)"}</div>
                <div className="mt-0.5 flex items-center gap-1.5">
                  {detail.linkedCi ? (
                    <>
                      <CmdbClassIcon iconKey={detail.linkedCi.iconKey} className="h-4 w-4 text-teal-600" />
                      <code className="font-mono font-semibold text-slate-800">{detail.linkedCi.ciCode}</code>
                    </>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "客户情感" : "Sentiment"}</div>
                <div className="mt-0.5 font-medium text-slate-800">{sentimentLabel(inc.sentiment)}</div>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "运营分类 Operational Category" : "Operational Category"}</div>
                <div className="mt-0.5 font-medium text-slate-800">
                  {String(inc.customFields?.operational_category ?? (isZh ? "基础架构 / 生产事件" : "Infrastructure / Incident"))}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "产品分类 Product Category" : "Product Category"}</div>
                <div className="mt-0.5 font-medium text-slate-800">
                  {String(inc.customFields?.product_category ?? (isZh ? "核心业务平台" : "Core Business Platform"))}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">{isZh ? "应用包命名空间 Bundle" : "Bundle Namespace"}</div>
                <div className="mt-0.5 font-mono text-slate-700">{inc.bundleId}</div>
              </div>
            </div>
          </div>
        )}

        {/* Description Field + Top-Right AI Polish Button */}
        <div className="pt-1">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-700">
              {isZh ? "事件详细描述 (Description)" : "Description"}
            </span>
            <button
              type="button"
              disabled={inc.state === "CLOSED" || polishLoadingField === "description"}
              onClick={() => void handlePolishField("description", editingDesc ? draftDesc : inc.description)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200/80 hover:bg-indigo-100 disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-amber-500" />
              <span>{polishLoadingField === "description" ? (isZh ? "润色中..." : "Polishing...") : (isZh ? "AI 润色" : "AI Polish")}</span>
            </button>
          </div>
          {editingDesc ? (
            <div className="space-y-2">
              <textarea
                rows={4}
                autoFocus
                value={draftDesc}
                onChange={(e) => setDraftDesc(e.target.value)}
                className="w-full rounded-xl bg-slate-50 p-3 text-xs text-slate-800 ring-2 ring-indigo-500 focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveInline({ description: draftDesc })}
                  className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white cursor-pointer"
                >
                  {t("incident.save")}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingDesc(false)}
                  className="rounded-lg bg-slate-100 px-3 py-1 text-xs text-slate-600 cursor-pointer"
                >
                  {t("incident.cancel")}
                </button>
              </div>
            </div>
          ) : (
            <div
              onClick={() => {
                if (inc.state !== "CLOSED") {
                  setDraftDesc(inc.description);
                  setEditingDesc(true);
                }
              }}
              className="group flex items-start justify-between gap-2 rounded-xl bg-slate-50/80 p-3.5 text-xs leading-relaxed text-slate-700 whitespace-pre-wrap hover:bg-indigo-50/30 transition cursor-pointer"
            >
              <span>{inc.description || "—"}</span>
              {inc.state !== "CLOSED" && <Edit3 className="h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-indigo-600" />}
            </div>
          )}
          {renderPolishPreview("description")}
        </div>

        {/* Probable Root Cause / CMDB Impact Box (Exact Screenshot 2 Gray-Bordered Banner) */}
        <div className="rounded-xl border border-slate-300 bg-slate-50/90 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-800">
                {isZh ? "主要的潜在原因节点 (CMDB 拓扑影响面)" : "Top Probable Cause Nodes (CMDB Impact)"}
              </span>
              <button
                type="button"
                onClick={() => setActiveSection("cmdb")}
                className="inline-flex items-center gap-1 text-blue-600 hover:underline cursor-pointer"
              >
                <span>{isZh ? "查看拓扑详细信息" : "View Topology Details"}</span>
                <ExternalLink className="h-3 w-3" />
              </button>
            </div>
            {detail.linkedCi && (
              <StatusBadge tone={detail.linkedCi.upstreamImpactedCount > 0 ? "warn" : "ok"}>
                {t("incident.upstreamAffected", { count: detail.linkedCi.upstreamImpactedCount })}
              </StatusBadge>
            )}
          </div>
          {detail.linkedCi ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <code className="rounded-md bg-rose-100 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-800">
                ● {detail.linkedCi.ciCode} ({detail.linkedCi.name[locale]})
              </code>
              {detail.linkedCi.topImpactedCodes.map((c) => (
                <code
                  key={c}
                  className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] text-amber-800 ring-1 ring-amber-200"
                >
                  ↑ {c}
                </code>
              ))}
            </div>
          ) : (
            <div className="text-slate-500">
              {isZh ? "未识别到潜在原因节点（请关联 CMDB 配置项）" : "No probable cause nodes linked."}
            </div>
          )}
        </div>
      </div>

      {/* 6. Assignee & Support Group Strip (Exact Screenshot 2 Bottom-Left Strip) */}
      <div className="px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 font-bold">
              <UserCheck className="h-5 w-5" />
            </span>
            <div>
              <div className="text-[11px] text-slate-400">{isZh ? "处理人 Assigned to" : "Assigned to"}</div>
              <div className="font-semibold text-blue-700">
                <BilingualText value={inc.assigneeName} locale={locale} />
              </div>
              <div className="text-[11px] text-slate-500">
                {isZh ? "支持组" : "Support group"}:{" "}
                <BilingualText value={inc.supportGroupName} locale={locale} />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {profile && inc.assigneeUserId !== profile.userId && inc.state !== "CLOSED" && (
              <button
                type="button"
                onClick={() => void handleSaveInline({ assigneeUserId: profile.userId })}
                className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
              >
                {isZh ? "指派给我 (Assign to me)" : "Assign to me"}
              </button>
            )}
            {inc.state !== "CLOSED" && (
              <button
                type="button"
                onClick={() => setEditingAssignee((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>{isZh ? "改派处理人/支持组" : "Reassign"}</span>
              </button>
            )}
          </div>
        </div>

        {editingAssignee && (
          <div className="mt-3 grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-3 sm:grid-cols-2 ring-1 ring-slate-200">
            <div className="block text-xs space-y-1">
              <span className="text-slate-500">{isZh ? "选择运维工程师（支持搜索）" : "Select Engineer (Searchable)"}</span>
              <SearchableUserSelect
                users={(assigneesQuery.data?.data.users ?? []).map((u) => ({
                  id: u.userId,
                  name: u.displayName[locale] || u.username,
                  username: u.username,
                }))}
                selectedId={inc.assigneeUserId}
                emptyOptionLabel={isZh ? "未指派" : "Unassigned"}
                onSelectUser={(opt) => void handleSaveInline({ assigneeUserId: opt ? opt.id : 0 })}
                placeholder={isZh ? "搜索姓名或账号指派..." : "Search engineer..."}
              />
            </div>
            <label className="block text-xs">
              <span className="text-slate-500">{isZh ? "选择支持组" : "Select Support Group"}</span>
              <select
                value={inc.supportGroupId}
                onChange={(e) => void handleSaveInline({ supportGroupId: Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              >
                {(assigneesQuery.data?.data.supportGroups ?? []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name[locale]} ({g.code})
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </div>

      {/* 7. Related Modules Bottom Tabs (Exact Screenshot 2: Tasks / CIs / Related Items / Related Parties / SLA Triggers) */}
      <div>
        <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 bg-slate-50/70 px-4 pt-2 text-xs font-semibold">
          {(
            [
              ["tasks", isZh ? "子任务 Tasks" : "Tasks", currentTasks.length, <CheckSquare key="t" className="h-3.5 w-3.5" />],
              ["cis", isZh ? "配置项 CIs" : "Configuration Items", detail.linkedCi ? 1 + detail.linkedCi.upstreamImpactedCount : 0, <Network key="c" className="h-3.5 w-3.5" />],
              ["related", isZh ? "关联单据 Related Items" : "Related Items", detail.relatedItems.length, <Link2 key="r" className="h-3.5 w-3.5" />],
              ["parties", isZh ? "干系人 Related Parties" : "Related Parties", detail.participants.length, <Users key="p" className="h-3.5 w-3.5" />],
              ["triggers", isZh ? "SLA 触发器" : "SLA Triggers", detail.triggers.length, <Timer key="s" className="h-3.5 w-3.5" />],
              ["attachments", isZh ? "附件 Attachments" : "Attachments", 5, <Paperclip key="a" className="h-3.5 w-3.5" />],
              ["workflow", isZh ? "关联工作流 Workflow" : "Workflow", wfDefOptions.length, <GitBranch key="w" className="h-3.5 w-3.5" />],
            ] as const
          ).map(([key, label, count, icon]) => (
            <button
              key={key}
              type="button"
              onClick={() => setBottomTab(key)}
              className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 transition cursor-pointer ${
                bottomTab === key
                  ? "border-indigo-600 text-indigo-700 bg-white rounded-t-lg"
                  : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              {icon}
              <span>{label}</span>
              <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                {count}
              </span>
            </button>
          ))}
        </div>

        <div className="p-4 text-xs">
          {bottomTab === "tasks" && accessToken && (
            <TaskManagerSection
              token={accessToken}
              moduleKey="incident"
              recordId={inc.id}
              recordNo={inc.ticketNo}
              locale={locale}
              currentUserId={profile?.userId}
              readOnly={inc.state === "CLOSED"}
            />
          )}

          {bottomTab === "cis" && (
            <div className="space-y-2.5">
              {detail.linkedCi ? (
                <>
                  <div className="flex items-center justify-between rounded-xl bg-teal-50/70 p-3 ring-1 ring-teal-200">
                    <div className="flex items-center gap-2.5">
                      <CmdbClassIcon iconKey={detail.linkedCi.iconKey} className="h-5 w-5 text-teal-700" />
                      <div>
                        <div className="font-bold text-slate-900">
                          {detail.linkedCi.ciCode} · <BilingualText value={detail.linkedCi.name} locale={locale} />
                        </div>
                        <div className="text-[11px] text-slate-500">{detail.linkedCi.classPath}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveSection("cmdb")}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 cursor-pointer"
                    >
                      <Network className="h-3.5 w-3.5" />
                      <span>{isZh ? "打开 CMDB 拓扑" : "Open CMDB Topology"}</span>
                    </button>
                  </div>
                  {detail.linkedCi.topImpactedCodes.length > 0 && (
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                      {detail.linkedCi.topImpactedCodes.map((c) => (
                        <div key={c} className="rounded-lg bg-slate-50 px-3 py-2 font-mono text-slate-700 ring-1 ring-slate-200/70">
                          ↑ {c} ({isZh ? "上游受影响节点" : "Upstream Impacted"})
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-slate-400 py-3">{isZh ? "暂未关联 CMDB 配置项。" : "No Configuration Items linked."}</div>
              )}
            </div>
          )}

          {bottomTab === "related" && (
            <div className="space-y-2">
              {detail.relatedItems.length === 0 ? (
                <div className="text-slate-400 py-3">{isZh ? "暂无关联模块记录。" : "No related items."}</div>
              ) : (
                detail.relatedItems.map((rel, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/70"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <code className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
                          {rel.recordNo}
                        </code>
                        <span className="font-semibold text-slate-800">{rel.title}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                        {rel.moduleRef} · {rel.relationType}
                      </div>
                    </div>
                    <StatusBadge tone="info">{rel.status}</StatusBadge>
                  </div>
                ))
              )}
            </div>
          )}

          {bottomTab === "parties" && (
            <div className="space-y-2">
              {detail.participants.length === 0 ? (
                <div className="text-slate-400 py-3">{isZh ? "暂无协同干系人。" : "No related parties."}</div>
              ) : (
                detail.participants.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/70"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">
                        <BilingualText value={p.displayName} locale={locale} /> ({p.username})
                      </div>
                      <div className="text-[11px] text-slate-500">{p.email}</div>
                    </div>
                    <StatusBadge tone="neutral">{p.participationRole}</StatusBadge>
                  </div>
                ))
              )}
            </div>
          )}

          {bottomTab === "triggers" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">{t("incident.triggersTitle")}</span>
                <button
                  type="button"
                  onClick={() => void handleDispatchTriggers()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                >
                  <Zap className="h-3 w-3" />
                  <span>{t("incident.dispatchNow")}</span>
                </button>
              </div>
              {dispatchBanner && (
                <div className="rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200">
                  {dispatchBanner}
                </div>
              )}
              <div className="space-y-1.5">
                {detail.triggers.map((tr) => (
                  <div
                    key={tr.id}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70"
                  >
                    <div>
                      <span className="font-mono font-bold text-slate-800">
                        {tr.triggerType} (v{tr.timerVersion})
                      </span>
                      <div className="font-mono text-[10px] text-slate-400">
                        UTC: {tr.fireAtUtc} · Local: {formatLocal(tr.fireAtUtc)}
                      </div>
                    </div>
                    <StatusBadge
                      tone={tr.status === "FIRED" ? "error" : tr.status === "OBSOLETE" ? "neutral" : "info"}
                    >
                      {tr.status}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            </div>
          )}

          {bottomTab === "attachments" && (
            <AttachmentSection
              token={accessToken}
              entityType="incident"
              recordId={inc.id}
              locale={locale}
              readOnly={inc.state === "CLOSED"}
            />
          )}

          {bottomTab === "workflow" && (
            <div className="space-y-3">
              <div className="rounded-xl bg-indigo-50/60 p-3.5 ring-1 ring-indigo-200/80 space-y-2.5">
                <div className="font-semibold text-indigo-900">
                  {isZh
                    ? `引用并执行工作流（支持绑定 ${inc.priority} 级事件默认流程）`
                    : `Bind & Execute Workflow for ${inc.priority} Incident`}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={
                      selectedWfKey ||
                      (wfBindingsQuery.data?.data.bindings ?? []).find((b) => b.subKey === inc.priority)?.workflowKey ||
                      wfDefOptions[0]?.defKey ||
                      ""
                    }
                    onChange={(e) => setSelectedWfKey(e.target.value)}
                    className="flex-1 min-w-[220px] rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs"
                  >
                    {wfDefOptions.map((w) => (
                      <option key={w.defKey} value={w.defKey}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      const wk =
                        selectedWfKey ||
                        (wfBindingsQuery.data?.data.bindings ?? []).find((b) => b.subKey === inc.priority)?.workflowKey ||
                        wfDefOptions[0]?.defKey;
                      if (!accessToken || !wk) return;
                      await upsertModuleWorkflowBinding(accessToken, {
                        moduleKey: "incident",
                        subKey: inc.priority,
                        workflowKey: wk,
                        autoLaunch: false,
                      });
                      void queryClient.invalidateQueries({ queryKey: ["workflow-module-bindings"] });
                      setWfActionMsg(isZh ? `已将 ${inc.priority} 事件默认工作流绑定为 ${wk}` : `Bound ${inc.priority} -> ${wk}`);
                    }}
                    className="rounded-lg bg-white px-3 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                  >
                    {isZh ? `保存为 ${inc.priority} 默认流程` : `Save ${inc.priority} Default`}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const wk =
                        selectedWfKey ||
                        (wfBindingsQuery.data?.data.bindings ?? []).find((b) => b.subKey === inc.priority)?.workflowKey ||
                        wfDefOptions[0]?.defKey;
                      if (!accessToken || !wk) return;
                      try {
                        const res = await launchIncidentWorkflow(accessToken, inc.id, wk);
                        setWfLaunchedInstId(res.data.instance.instance.id);
                        setWfActionMsg(
                          isZh
                            ? `✅ 已按工作流 ${res.data.workflowKey} 启动执行！实例 ID #${res.data.instance.instance.id}`
                            : `Launched ${res.data.workflowKey} (#${res.data.instance.instance.id})`,
                        );
                        void queryClient.invalidateQueries({ queryKey: ["workflow-instances"] });
                        void queryClient.invalidateQueries({ queryKey: ["workflow-tasks"] });
                      } catch (err) {
                        setWfActionMsg(err instanceof Error ? err.message : "Launch failed");
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    <PlayCircle className="h-3.5 w-3.5" />
                    <span>{isZh ? "按此工作流启动执行" : "Launch Workflow"}</span>
                  </button>
                </div>
                {wfActionMsg && (
                  <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200">
                    <span>{wfActionMsg}</span>
                    {wfLaunchedInstId && (
                      <button
                        type="button"
                        onClick={() => openWorkflowInstance(wfLaunchedInstId)}
                        className="inline-flex items-center gap-1 font-bold text-indigo-700 hover:underline cursor-pointer"
                      >
                        <span>{isZh ? "查看流程执行轨迹" : "Inspect Flow"}</span>
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {createOpen && renderCreateModal()}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {railPosition === "left" ? (
          <>
            {sideRailNode}
            {mainDetailNode}
          </>
        ) : (
          <>
            {mainDetailNode}
            {sideRailNode}
          </>
        )}
      </div>
    </div>
  );
}
