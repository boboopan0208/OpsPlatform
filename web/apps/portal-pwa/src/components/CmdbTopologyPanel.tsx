import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BarChart3,
  Database,
  Download,
  ExternalLink,
  Filter,
  FolderTree,
  GitBranch,
  MinusSquare,
  Network,
  Palette,
  PlusCircle,
  PlusSquare,
  Search,
  Settings2,
  ShieldAlert,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createCmdbRelation,
  fetchCmdbClasses,
  fetchCmdbRelClasses,
  fetchCmdbTopology,
  fetchOrgHierarchy,
  updateCmdbClassIcon,
  type CMDBClassMetaDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { CMDB_ICON_OPTIONS, CmdbClassIcon } from "./cmdbIcons";
import { CmdbDetailView } from "./CmdbDetailView";
import { CmdbCreateCIModal } from "./CmdbCreateCIModal";

type CmdbSubTab = "console" | "model" | "create";
type CmdbSortField = "ciCode" | "name" | "classKey" | "layer" | "envTier" | "lifecycleStatus" | "siteRegion";

export function CmdbTopologyPanel() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const {
    locale,
    accessToken,
    setActiveSection,
    focusedRecord,
    clearFocusedRecord,
    sectionResetNonce,
  } = useShellStore();
  const isZh = locale === "zh-CN";

  const [subTab, setSubTab] = useState<CmdbSubTab>("console");
  const [openedCiId, setOpenedCiId] = useState<number | null>(null);
  const [autoOpenExplorer, setAutoOpenExplorer] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  // CMDB Console Class Tree & Filter/Sort state (Screenshot 2!)
  const [showStats, setShowStats] = useState(true);
  const [selectedTreeClassPath, setSelectedTreeClassPath] = useState<string>("");
  const [treeSearch, setTreeSearch] = useState("");
  const [collapsedTreePaths, setCollapsedTreePaths] = useState<Set<string>>(new Set());
  const [consoleStatFilter, setConsoleStatFilter] = useState<"NONE" | "ALL" | "SERVICES" | "PROD" | "INFRA">("NONE");
  const [consoleSearch, setConsoleSearch] = useState("");
  const [consoleClassFilter, setConsoleClassFilter] = useState("");
  const [consoleLayerFilter, setConsoleLayerFilter] = useState("");
  const [consoleEnvFilter, setConsoleEnvFilter] = useState("");
  const [consoleSortField, setConsoleSortField] = useState<CmdbSortField>("ciCode");
  const [consoleSortDir, setConsoleSortDir] = useState<"asc" | "desc">("asc");

  // Consume Global Search jump & Breadcrumb reset
  useEffect(() => {
    if (focusedRecord?.moduleKey === "cmdb") {
      const idNum = Number(focusedRecord.recordId);
      if (!Number.isNaN(idNum) && idNum > 0) {
        setOpenedCiId(idNum);
      }
      clearFocusedRecord();
    }
  }, [focusedRecord, clearFocusedRecord]);

  useEffect(() => {
    if (sectionResetNonce > 0) {
      setOpenedCiId(null);
      setSubTab("console");
    }
  }, [sectionResetNonce]);

  const [editingIconClassId, setEditingIconClassId] = useState<number | null>(null);
  const [iconSaving, setIconSaving] = useState(false);

  // Relation test form states
  const [relKey, setRelKey] = useState("DEPENDS_ON");
  const [srcCI, setSrcCI] = useState<number>(3210);
  const [dstCI, setDstCI] = useState<number>(3201);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const topoQuery = useQuery({
    queryKey: ["cmdb-topology", accessToken],
    queryFn: () => fetchCmdbTopology(accessToken!),
    enabled: Boolean(accessToken),
  });

  const classesQuery = useQuery({
    queryKey: ["cmdb-classes", accessToken],
    queryFn: () => fetchCmdbClasses(accessToken!),
    enabled: Boolean(accessToken),
  });

  const relClassesQuery = useQuery({
    queryKey: ["cmdb-rel-classes", accessToken],
    queryFn: () => fetchCmdbRelClasses(accessToken!),
    enabled: Boolean(accessToken),
  });

  const orgQuery = useQuery({
    queryKey: ["org-hierarchy", accessToken],
    queryFn: () => fetchOrgHierarchy(accessToken!),
    enabled: Boolean(accessToken),
  });

  const graph = topoQuery.data?.data.graph;
  const classes = classesQuery.data?.data.classes ?? [];
  const relClasses = relClassesQuery.data?.data.relClasses ?? [];

  const handleUpdateClassIcon = async (classId: number, iconKey: string) => {
    if (!accessToken) return;
    setIconSaving(true);
    try {
      await updateCmdbClassIcon(accessToken, classId, iconKey);
      void queryClient.invalidateQueries({ queryKey: ["cmdb-classes"] });
      void queryClient.invalidateQueries({ queryKey: ["cmdb-topology"] });
      setEditingIconClassId(null);
    } finally {
      setIconSaving(false);
    }
  };

  const handleCreateRelation = async (overrideRel?: { relKey: string; sourceCiId: number; targetCiId: number }) => {
    if (!accessToken) return;
    setFeedback(null);
    try {
      const payload = overrideRel ?? { relKey, sourceCiId: srcCI, targetCiId: dstCI };
      const res = await createCmdbRelation(accessToken, payload);
      setFeedback({
        ok: true,
        msg: `Created relation ${res.data.relation.relKey} (#${res.data.relation.id}) & refreshed 5-hop closure.`,
      });
      void queryClient.invalidateQueries({ queryKey: ["cmdb-topology"] });
      void queryClient.invalidateQueries({ queryKey: ["cmdb-impact"] });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : "Relation rejected" });
    }
  };

  // CMDB Console filtered & sorted list
  const vmNode = graph?.nodes.find((n) => n.ciCode === "VM-SH-DB-01");
  const allCIs = graph?.nodes ?? [];
  const relationCountByCi = useMemo(() => {
    const m = new Map<number, number>();
    for (const e of graph?.edges ?? []) {
      m.set(e.sourceCiId, (m.get(e.sourceCiId) ?? 0) + 1);
      m.set(e.targetCiId, (m.get(e.targetCiId) ?? 0) + 1);
    }
    return m;
  }, [graph]);

  // Build Configuration Class Tree with live cumulative CI counts (Screenshot 2!)
  const classCountByPath = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cls of classes) {
      let total = 0;
      for (const n of allCIs) {
        if (n.classPath === cls.classPath || n.classPath.startsWith(cls.classPath)) {
          total++;
        }
      }
      counts.set(cls.classPath, total);
    }
    return counts;
  }, [classes, allCIs]);

  const classChildrenMap = useMemo(() => {
    const map = new Map<string, CMDBClassMetaDTO[]>();
    for (const cls of classes) {
      const parentKey = cls.parentPath || "__ROOT__";
      const list = map.get(parentKey) ?? [];
      list.push(cls);
      map.set(parentKey, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.classKey.localeCompare(b.classKey));
    }
    return map;
  }, [classes]);

  const visibleTreeRows = useMemo(() => {
    const q = treeSearch.trim().toLowerCase();
    const rows: Array<{ cls: CMDBClassMetaDTO; depth: number; hasChildren: boolean; count: number }> = [];
    if (q) {
      for (const cls of classes) {
        const txt = `${cls.classKey} ${cls.displayName["zh-CN"]} ${cls.displayName["en-US"]} ${cls.classPath}`.toLowerCase();
        if (txt.includes(q)) {
          rows.push({
            cls,
            depth: 0,
            hasChildren: (classChildrenMap.get(cls.classPath)?.length ?? 0) > 0,
            count: classCountByPath.get(cls.classPath) ?? 0,
          });
        }
      }
      return rows;
    }
    const walk = (parentPath: string, depth: number) => {
      const kids = classChildrenMap.get(parentPath) ?? [];
      for (const cls of kids) {
        const grandKids = classChildrenMap.get(cls.classPath) ?? [];
        rows.push({
          cls,
          depth,
          hasChildren: grandKids.length > 0,
          count: classCountByPath.get(cls.classPath) ?? 0,
        });
        if (grandKids.length > 0 && !collapsedTreePaths.has(cls.classPath)) {
          walk(cls.classPath, depth + 1);
        }
      }
    };
    // Start from root classes whose parentPath is empty or not in classes
    const existingPaths = new Set(classes.map((c) => c.classPath));
    const roots = classes
      .filter((c) => !c.parentPath || !existingPaths.has(c.parentPath))
      .sort((a, b) => a.classKey.localeCompare(b.classKey));
    for (const root of roots) {
      const grandKids = classChildrenMap.get(root.classPath) ?? [];
      rows.push({
        cls: root,
        depth: 0,
        hasChildren: grandKids.length > 0,
        count: classCountByPath.get(root.classPath) ?? 0,
      });
      if (grandKids.length > 0 && !collapsedTreePaths.has(root.classPath)) {
        walk(root.classPath, 1);
      }
    }
    return rows;
  }, [classes, classChildrenMap, classCountByPath, collapsedTreePaths, treeSearch]);

  const toggleTreeExpand = (classPath: string) => {
    setCollapsedTreePaths((prev) => {
      const next = new Set(prev);
      if (next.has(classPath)) next.delete(classPath);
      else next.add(classPath);
      return next;
    });
  };

  const selectedTreeClass = useMemo(
    () => classes.find((c) => c.classPath === selectedTreeClassPath) ?? null,
    [classes, selectedTreeClassPath],
  );

  const consoleItems = useMemo(() => {
    const q = consoleSearch.trim().toLowerCase();
    const statusLabelMap: Record<string, string> = {
      ACTIVE: "运行中 启用 正常 active",
      IN_MAINTENANCE: "维护中 检修 maintenance",
      PROVISIONING: "交付中 部署中 provisioning",
      RETIRED: "已退役 下线 retired",
    };
    const filtered = allCIs.filter((n) => {
      if (selectedTreeClassPath && !n.classPath.startsWith(selectedTreeClassPath)) return false;
      if (consoleStatFilter === "SERVICES" && n.layer !== "BUSINESS_SERVICE" && n.layer !== "APPLICATION") return false;
      if (consoleStatFilter === "PROD" && n.envTier !== "PROD") return false;
      if (consoleStatFilter === "INFRA" && n.layer !== "INFRASTRUCTURE" && n.layer !== "MIDDLEWARE") return false;
      if (consoleClassFilter && n.classKey !== consoleClassFilter) return false;
      if (consoleLayerFilter && n.layer !== consoleLayerFilter) return false;
      if (consoleEnvFilter && n.envTier !== consoleEnvFilter) return false;
      if (!q) return true;
      const customText = JSON.stringify(n.customFields ?? {});
      const stAlias = statusLabelMap[n.lifecycleStatus] ?? "";
      return `${n.ciCode} ${n.name["zh-CN"]} ${n.name["en-US"]} ${n.classKey} ${n.classPath} ${n.layer} ${n.lifecycleStatus} ${stAlias} ${n.siteRegion} ${n.envTier} ${customText}`
        .toLowerCase()
        .includes(q);
    });
    return [...filtered].sort((a, b) => {
      let c = 0;
      switch (consoleSortField) {
        case "ciCode": c = a.ciCode.localeCompare(b.ciCode); break;
        case "name": c = (a.name[locale] || a.ciCode).localeCompare(b.name[locale] || b.ciCode, "zh-CN"); break;
        case "classKey": c = a.classKey.localeCompare(b.classKey); break;
        case "layer": c = a.layer.localeCompare(b.layer); break;
        case "envTier": c = a.envTier.localeCompare(b.envTier); break;
        case "lifecycleStatus": c = a.lifecycleStatus.localeCompare(b.lifecycleStatus); break;
        case "siteRegion": c = a.siteRegion.localeCompare(b.siteRegion); break;
      }
      return consoleSortDir === "asc" ? c : -c;
    });
  }, [allCIs, selectedTreeClassPath, consoleStatFilter, consoleClassFilter, consoleLayerFilter, consoleEnvFilter, consoleSearch, consoleSortField, consoleSortDir, locale]);

  const toggleConsoleSort = (field: CmdbSortField) => {
    if (consoleSortField === field) setConsoleSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setConsoleSortField(field);
      setConsoleSortDir("asc");
    }
  };

  const exportCmdbCSV = () => {
    const headers = ["CI Code", "Name", "Class", "Layer", "Status", "Env", "Region", "Relations"];
    const rows = consoleItems.map((n) => [
      n.ciCode,
      `"${(n.name[locale] || n.ciCode).replace(/"/g, '""')}"`,
      n.classKey,
      n.layer,
      n.lifecycleStatus,
      n.envTier,
      n.siteRegion,
      String(relationCountByCi.get(n.id) ?? 0),
    ]);
    const blob = new Blob(["\uFEFF" + [headers.join(","), ...rows.map((r) => r.join(","))].join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `opsplatform-cmdb-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  // If a CI is opened, render BMC 65/35 CI Detail View (with fused CI Explorer & Impact Simulation!)
  if (openedCiId !== null && accessToken) {
    return (
      <CmdbDetailView
        ciId={openedCiId}
        token={accessToken}
        locale={locale}
        autoOpenExplorer={autoOpenExplorer}
        onBack={() => {
          setOpenedCiId(null);
          setAutoOpenExplorer(false);
        }}
        onOpenCI={(nextId) => {
          setAutoOpenExplorer(false);
          setOpenedCiId(nextId);
        }}
      />
    );
  }

  return (
    <div className="space-y-5">
      <FormlessCard
        title={
          <div className="flex flex-wrap items-center gap-2">
            <Network className="h-4 w-4 text-teal-600" />
            <span>{t("cmdb.title")}</span>
          </div>
        }
        subtitle={t("cmdb.subtitle")}
        headerRight={
          graph && (
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge tone="info">{t("cmdb.nodesCount", { count: graph.nodes.length })}</StatusBadge>
              <StatusBadge tone="neutral">{t("cmdb.edgesCount", { count: graph.edges.length })}</StatusBadge>
              <StatusBadge tone="ok">{t("cmdb.closureCount", { count: graph.closureCount })}</StatusBadge>
            </div>
          )
        }
      >
        {/* Top Action Bar (Dynamic Topology & Impact Analysis fused directly inside CI Explorer!) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {(
              [
                { key: "console", label: isZh ? "CMDB 控制台" : "CMDB Console", icon: <Database className="h-3.5 w-3.5" /> },
                { key: "model", label: t("cmdb.tabModel"), icon: <GitBranch className="h-3.5 w-3.5" /> },
                { key: "create", label: isZh ? "关系维护" : "Relations", icon: <PlusCircle className="h-3.5 w-3.5" /> },
              ] as const
            ).map((tb) => (
              <button
                key={tb.key}
                type="button"
                onClick={() => setSubTab(tb.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  subTab === tb.key ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tb.icon}
                <span>{tb.label}</span>
              </button>
            ))}
          </div>

          {subTab === "console" && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setShowStats((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-medium text-indigo-700 hover:bg-indigo-50 transition cursor-pointer"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                <span>{showStats ? (isZh ? "隐藏统计信息" : "Hide Stats") : isZh ? "显示统计信息" : "Show Stats"}</span>
              </button>
              <button
                type="button"
                onClick={exportCmdbCSV}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isZh ? "导出 CSV" : "Export CSV"}</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                <span>{isZh ? "新建配置项 CI" : "New CI"}</span>
              </button>
            </div>
          )}
        </div>

        {/* Sub-tab 0: Unified Enterprise CMDB Console + Left Configuration Class Tree (Screenshot 2!) */}
        {subTab === "console" && (
          <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start text-xs">
            {/* Left Configuration Class Tree Panel */}
            <aside className="w-full lg:w-72 shrink-0 rounded-2xl bg-slate-50/90 p-3 ring-1 ring-slate-200/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-bold text-slate-800">
                  <FolderTree className="h-4 w-4 text-indigo-600" />
                  <span>{isZh ? "配置项分类树" : "CI Class Tree"}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSection("cmdb_admin")}
                  title={isZh ? "前往 CMDB 管理后台维护 CI 类与属性" : "Manage CI classes in CMDB Admin"}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-indigo-700 ring-1 ring-slate-200 hover:bg-indigo-50 cursor-pointer"
                >
                  <Settings2 className="h-3 w-3" />
                  <span>{isZh ? "类管理" : "Classes"}</span>
                </button>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={treeSearch}
                  onChange={(e) => setTreeSearch(e.target.value)}
                  placeholder={isZh ? "按配置类型过滤..." : "Filter CI class..."}
                  className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="max-h-[540px] space-y-0.5 overflow-y-auto pr-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTreeClassPath("");
                    setConsoleClassFilter("");
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition cursor-pointer ${
                    selectedTreeClassPath === ""
                      ? "bg-indigo-600 text-white font-semibold shadow-2xs"
                      : "text-slate-700 hover:bg-white"
                  }`}
                >
                  <span className="truncate">{isZh ? "全部配置类型" : "All CI Classes"}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      selectedTreeClassPath === ""
                        ? "bg-white/20 text-white"
                        : "bg-slate-200/80 text-slate-700"
                    }`}
                  >
                    {allCIs.length}
                  </span>
                </button>

                {visibleTreeRows.map(({ cls, depth, hasChildren, count }) => {
                  const active = selectedTreeClassPath === cls.classPath;
                  const collapsed = collapsedTreePaths.has(cls.classPath);
                  const displayName = cls.displayName[locale] || cls.classKey;
                  return (
                    <div
                      key={cls.id}
                      style={{ paddingLeft: `${depth * 14 + 4}px` }}
                      className={`group flex items-center gap-1 rounded-lg pr-2 py-1.5 transition ${
                        active
                          ? "bg-indigo-50 text-indigo-800 font-semibold ring-1 ring-indigo-300"
                          : "text-slate-700 hover:bg-white"
                      }`}
                    >
                      {hasChildren ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleTreeExpand(cls.classPath);
                          }}
                          className="shrink-0 text-indigo-600 hover:text-indigo-800 cursor-pointer"
                          title={collapsed ? (isZh ? "展开子类" : "Expand") : isZh ? "收起子类" : "Collapse"}
                        >
                          {collapsed ? <PlusSquare className="h-3.5 w-3.5" /> : <MinusSquare className="h-3.5 w-3.5" />}
                        </button>
                      ) : (
                        <span className="w-3.5 shrink-0 text-center text-slate-300">•</span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTreeClassPath((prev) => (prev === cls.classPath ? "" : cls.classPath));
                          setConsoleClassFilter("");
                          setConsoleStatFilter("NONE");
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                      >
                        <CmdbClassIcon
                          iconKey={cls.iconKey}
                          className={`h-3.5 w-3.5 shrink-0 ${active ? "text-indigo-600" : "text-slate-500"}`}
                        />
                        <span className="truncate">
                          <span className="text-slate-400 font-normal">
                            {isZh ? "资产类型: " : "Type: "}
                          </span>
                          <span>{displayName}</span>
                          <span className="ml-1 font-mono text-[11px] font-bold text-indigo-700">({count})</span>
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </aside>

            {/* Right KPI Cards + Search + CI Table */}
            <div className="min-w-0 flex-1 space-y-4">
              {selectedTreeClass && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-indigo-50/70 px-3.5 py-2 ring-1 ring-indigo-200/80">
                  <div className="flex items-center gap-2 text-indigo-900">
                    <CmdbClassIcon iconKey={selectedTreeClass.iconKey} className="h-4 w-4 text-indigo-600" />
                    <span className="font-semibold">
                      {isZh ? "当前配置树筛选：" : "Class Tree Filter: "}
                      {selectedTreeClass.displayName[locale]} ({consoleItems.length})
                    </span>
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 ring-1 ring-indigo-100">
                      cmdb.core:{selectedTreeClass.classKey}
                    </code>
                  </div>
                  <div className="flex items-center gap-2">
                    {!selectedTreeClass.isAbstract && (
                      <button
                        type="button"
                        onClick={() => setCreateModalOpen(true)}
                        className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        {isZh ? `+ 新建此类型 CI` : "+ New CI of Class"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSelectedTreeClassPath("")}
                      className="rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      {isZh ? "清除分类" : "Clear"}
                    </button>
                  </div>
                </div>
              )}

              {/* Clickable KPI Stat Cards (Toggleable via Hide Stats!) */}
              {showStats && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {(
                    [
                      {
                        key: "ALL",
                        label: isZh ? "全部配置项 CI" : "Total CIs",
                        val: allCIs.length,
                        num: "text-slate-900",
                        ring: "ring-indigo-500 bg-indigo-50/40",
                      },
                      {
                        key: "SERVICES",
                        label: isZh ? "业务服务与核心应用" : "Services & Apps",
                        val: allCIs.filter((n) => n.layer === "BUSINESS_SERVICE" || n.layer === "APPLICATION").length,
                        num: "text-teal-700",
                        ring: "ring-teal-500 bg-teal-50/40",
                      },
                      {
                        key: "PROD",
                        label: isZh ? "生产环境 (PROD)" : "Production CIs",
                        val: allCIs.filter((n) => n.envTier === "PROD").length,
                        num: "text-indigo-700",
                        ring: "ring-indigo-500 bg-indigo-50/40",
                      },
                      {
                        key: "INFRA",
                        label: isZh ? "中间件与基础设施" : "Middleware & Infra",
                        val: allCIs.filter((n) => n.layer === "INFRASTRUCTURE" || n.layer === "MIDDLEWARE").length,
                        num: "text-amber-700",
                        ring: "ring-amber-500 bg-amber-50/40",
                      },
                    ] as const
                  ).map((c) => {
                    const active = consoleStatFilter === c.key;
                    return (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => {
                          setSelectedTreeClassPath("");
                          setConsoleClassFilter("");
                          setConsoleLayerFilter("");
                          setConsoleEnvFilter("");
                          setConsoleSearch("");
                          setConsoleStatFilter((prev) => (prev === c.key ? "NONE" : c.key));
                        }}
                        className={`text-left rounded-2xl p-3.5 transition cursor-pointer ring-1 ${
                          active ? `ring-2 ${c.ring} shadow-xs` : "bg-white ring-slate-200/80 hover:ring-indigo-300"
                        }`}
                      >
                        <div className="text-slate-500">{c.label}</div>
                        <div className={`mt-1 text-xl font-bold font-mono ${c.num}`}>{c.val}</div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Filter & Search Bar */}
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-slate-50/90 p-3 ring-1 ring-slate-200/70">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-500">
                  <Filter className="h-3.5 w-3.5" />
                  {isZh ? "筛选器:" : "Filters:"}
                </span>
                <select
                  value={consoleClassFilter}
                  onChange={(e) => setConsoleClassFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                >
                  <option value="">{isZh ? "全部分类" : "All Classes"}</option>
                  {classes
                    .filter((c) => !c.isAbstract)
                    .map((c) => (
                      <option key={c.classKey} value={c.classKey}>
                        {c.displayName[locale] || c.classKey}
                      </option>
                    ))}
                </select>
                <select
                  value={consoleLayerFilter}
                  onChange={(e) => setConsoleLayerFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                >
                  <option value="">{isZh ? "全部架构层" : "All Layers"}</option>
                  <option value="BUSINESS_SERVICE">BUSINESS_SERVICE</option>
                  <option value="APPLICATION">APPLICATION</option>
                  <option value="MIDDLEWARE">MIDDLEWARE</option>
                  <option value="INFRASTRUCTURE">INFRASTRUCTURE</option>
                </select>
                <select
                  value={consoleEnvFilter}
                  onChange={(e) => setConsoleEnvFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                >
                  <option value="">{isZh ? "全部环境" : "All Envs"}</option>
                  <option value="PROD">PROD</option>
                  <option value="STAGING">STAGING</option>
                  <option value="DEV">DEV</option>
                </select>
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={consoleSearch}
                    onChange={(e) => setConsoleSearch(e.target.value)}
                    placeholder={isZh ? "按 CI 编号、名称、状态、分类、区域或属性关键字搜索..." : "Search CI code, name, status, class, keyword..."}
                    className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <span className="text-slate-500 font-medium">
                  {isZh ? `共 ${consoleItems.length} 条配置项` : `${consoleItems.length} CIs`}
                </span>
              </div>

              {/* Zero-Horizontal-Scroll Sortable CMDB Console Table */}
              <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/80">
                <table className="w-full table-fixed divide-y divide-slate-200 text-left">
                  <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 select-none">
                    <tr>
                      {(
                        [
                          ["ciCode", isZh ? "CI 编号" : "CI ID", "w-[116px]"],
                          ["name", isZh ? "配置项名称" : "CI Name", ""],
                          ["classKey", isZh ? "类型 / 层级" : "Type / Layer", "w-[120px]"],
                          ["lifecycleStatus", isZh ? "状态" : "Status", "w-[76px]"],
                          ["envTier", isZh ? "环境 / 区域" : "Env / Region", "w-[106px]"],
                        ] as const
                      ).map(([field, label, widthCls]) => (
                        <th key={field} onClick={() => toggleConsoleSort(field)} className={`${widthCls} px-2.5 py-2.5 cursor-pointer hover:text-indigo-700`}>
                          <span className="inline-flex items-center gap-0.5 truncate max-w-full">
                            <span className="truncate">{label}</span>
                            {consoleSortField === field ? (
                              consoleSortDir === "asc" ? <ArrowUp className="h-3 w-3 shrink-0 text-indigo-600" /> : <ArrowDown className="h-3 w-3 shrink-0 text-indigo-600" />
                            ) : (
                              <ArrowUpDown className="h-3 w-3 shrink-0 opacity-35" />
                            )}
                          </span>
                        </th>
                      ))}
                      <th className="w-[62px] px-2 py-2.5">{isZh ? "关联" : "Rel"}</th>
                      <th className="w-[136px] px-2.5 py-2.5 text-right">{isZh ? "操作" : "Action"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {consoleItems.map((ci) => (
                      <tr
                        key={ci.id}
                        onClick={() => setOpenedCiId(ci.id)}
                        className="hover:bg-indigo-50/40 transition cursor-pointer"
                      >
                        <td className="px-2.5 py-2.5 font-mono text-[11px] font-bold text-indigo-700 truncate" title={ci.ciCode}>
                          {ci.ciCode}
                        </td>
                        <td className="px-2.5 py-2.5 truncate">
                          <div className="flex items-center gap-1.5 font-semibold text-slate-900 min-w-0">
                            <CmdbClassIcon iconKey={ci.iconKey} className="h-4 w-4 text-teal-600 shrink-0" />
                            <span className="truncate">
                              <BilingualText value={ci.name} locale={locale} />
                            </span>
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 truncate">
                          <div className="font-medium text-slate-700 truncate">{ci.classKey}</div>
                          <div className="font-mono text-[10px] text-slate-400 truncate">{ci.layer}</div>
                        </td>
                        <td className="px-2.5 py-2.5 truncate">
                          <StatusBadge tone={ci.lifecycleStatus === "ACTIVE" ? "ok" : "warn"}>{ci.lifecycleStatus}</StatusBadge>
                        </td>
                        <td className="px-2.5 py-2.5 truncate">
                          <div className="font-mono text-[11px] font-semibold text-slate-700 truncate">{ci.envTier}</div>
                          <div className="text-[10px] text-slate-500 truncate">{ci.siteRegion}</div>
                        </td>
                        <td className="px-2 py-2.5 font-mono text-[11px] text-indigo-700 font-semibold truncate">
                          {relationCountByCi.get(ci.id) ?? 0} 条
                        </td>
                        <td className="px-2.5 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setAutoOpenExplorer(true);
                                setOpenedCiId(ci.id);
                              }}
                              title={isZh ? "打开 CI Explorer 动态拓扑与影响面模拟" : "Open CI Explorer Topology"}
                              className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2 py-1 text-[11px] font-semibold text-teal-700 ring-1 ring-teal-200 hover:bg-teal-100 cursor-pointer"
                            >
                              <Network className="h-3 w-3" />
                              <span>{isZh ? "拓扑" : "Topo"}</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setAutoOpenExplorer(false);
                                setOpenedCiId(ci.id);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                            >
                              <span>{isZh ? "详情" : "Detail"}</span>
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {consoleItems.length === 0 && (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                          {isZh ? "未找到符合条件的配置项。" : "No matching configuration items found."}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Sub-tab 2: OO Class Hierarchy (with configurable Icon Picker) & Relationship Rules */}
        {subTab === "model" && (
          <div className="mt-4 space-y-5">
            <div>
              <h3 className="mb-2.5 text-xs font-bold text-slate-800">{t("cmdb.classesTitle")}</h3>
              <div className="space-y-2">
                {classes.map((cls) => {
                  const depth = Math.max(0, cls.classPath.split("/").filter(Boolean).length - 1);
                  const isPicking = editingIconClassId === cls.id;
                  return (
                    <div
                      key={cls.id}
                      style={{ marginLeft: `${depth * 16}px` }}
                      className="rounded-xl bg-slate-50/90 px-3.5 py-2.5 text-xs ring-1 ring-slate-200/70"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-white text-indigo-600 ring-1 ring-slate-200">
                            <CmdbClassIcon iconKey={cls.iconKey} className="h-4 w-4" />
                          </span>
                          <BilingualText
                            value={cls.displayName}
                            locale={locale}
                            className="font-semibold text-slate-900"
                          />
                          <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-indigo-700 ring-1 ring-slate-200">
                            {cls.classPath}
                          </code>
                          <StatusBadge tone={cls.isAbstract ? "neutral" : "ok"}>
                            {cls.isAbstract ? t("cmdb.abstractTag") : t("cmdb.concreteTag")}
                          </StatusBadge>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {cls.inheritedTraits.map((tr) => (
                            <span
                              key={tr}
                              className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700"
                            >
                              {tr}
                            </span>
                          ))}
                          <button
                            type="button"
                            onClick={() => setEditingIconClassId(isPicking ? null : cls.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-indigo-700 ring-1 ring-slate-200 hover:bg-indigo-50 cursor-pointer"
                          >
                            <Palette className="h-3 w-3" />
                            <span>{t("cmdb.iconPanel.changeIcon")}</span>
                          </button>
                        </div>
                      </div>

                      {isPicking && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-200/70 pt-2.5">
                          {CMDB_ICON_OPTIONS.map((opt) => {
                            const selected = cls.iconKey === opt.key;
                            return (
                              <button
                                key={opt.key}
                                type="button"
                                disabled={iconSaving}
                                onClick={() => void handleUpdateClassIcon(cls.id, opt.key)}
                                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] transition cursor-pointer ${
                                  selected
                                    ? "bg-teal-600 text-white"
                                    : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-indigo-50"
                                }`}
                              >
                                <CmdbClassIcon iconKey={opt.key} className="h-3.5 w-3.5" />
                                <span>{locale === "zh-CN" ? opt.label["zh-CN"] : opt.label["en-US"]}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="mb-2.5 text-xs font-bold text-slate-800">{t("cmdb.relClassesTitle")}</h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {relClasses.map((rc) => (
                  <div
                    key={rc.id}
                    className="rounded-xl bg-slate-50/90 p-3.5 text-xs ring-1 ring-slate-200/70 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-900">{rc.relKey}</span>
                      <StatusBadge tone="info">
                        {rc.cardinality} · w={rc.impactWeight}
                      </StatusBadge>
                    </div>
                    <div className="text-slate-600">
                      <BilingualText value={rc.forwardLabel} locale={locale} /> /{" "}
                      <BilingualText value={rc.reverseLabel} locale={locale} /> ({rc.faultPropagation})
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {rc.sourceClassPath} → {rc.targetClassPath}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Sub-tab 3: Create CI & Test Relationship / Anti-Cycle Guard */}
        {subTab === "create" && (
          <div className="mt-4 space-y-4">
            {feedback && (
              <div
                className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs ring-1 ${
                  feedback.ok
                    ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
                    : "bg-rose-50 text-rose-800 ring-rose-200"
                }`}
              >
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="font-mono">{feedback.msg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl bg-slate-50/90 p-5 ring-1 ring-slate-200/70 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <h3 className="text-sm font-bold text-slate-900">{t("cmdb.createCiTitle")}</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {isZh
                      ? "点击下方按钮打开全新向导式新建 CI 表单：先选择配置项类别（CI Class），系统将自动联动加载该类的所有继承属性与专属属性字段，并与「CMDB 管理后台」实时同步。"
                      : "Open the dynamic class-driven Create CI wizard: select a CI class first to dynamically render all inherited and class-specific attributes."}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
                  >
                    <PlusCircle className="h-4 w-4" />
                    <span>{isZh ? "打开新建配置项向导" : "Open Create CI Wizard"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSection("cmdb_admin")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    <span>{isZh ? "前往 CMDB 管理后台管理类" : "Manage CI Classes"}</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl bg-slate-50/90 p-4 ring-1 ring-slate-200/70 space-y-3">
                <h3 className="text-xs font-bold text-slate-900">{t("cmdb.createRelTitle")}</h3>
                <div className="space-y-2.5">
                  <label className="block text-xs">
                    <span className="text-slate-500">{t("cmdb.relType")}</span>
                    <select
                      value={relKey}
                      onChange={(e) => setRelKey(e.target.value)}
                      className="mt-1 w-full rounded-xl bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200"
                    >
                      {relClasses.map((rc) => (
                        <option key={rc.relKey} value={rc.relKey}>
                          {rc.relKey} ({rc.cardinality})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="text-xs">
                      <span className="text-slate-500">{t("cmdb.sourceCi")}</span>
                      <select
                        value={srcCI}
                        onChange={(e) => setSrcCI(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl bg-white px-2.5 py-1.5 text-xs ring-1 ring-slate-200"
                      >
                        {(graph?.nodes ?? []).map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.ciCode}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs">
                      <span className="text-slate-500">{t("cmdb.targetCi")}</span>
                      <select
                        value={dstCI}
                        onChange={(e) => setDstCI(Number(e.target.value))}
                        className="mt-1 w-full rounded-xl bg-white px-2.5 py-1.5 text-xs ring-1 ring-slate-200"
                      >
                        {(graph?.nodes ?? []).map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.ciCode}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCreateRelation()}
                    className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                  >
                    {t("cmdb.createRelBtn")}
                  </button>
                  {vmNode && graph?.nodes[0] && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCreateRelation({
                          relKey: "DEPENDS_ON",
                          sourceCiId: vmNode.id,
                          targetCiId: graph.nodes[0].id,
                        })
                      }
                      className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                    >
                      {t("cmdb.testCycleBtn")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </FormlessCard>

      {accessToken && (
        <CmdbCreateCIModal
          open={createModalOpen}
          token={accessToken}
          locale={locale}
          classes={classes}
          orgCompanies={orgQuery.data?.data.companies ?? []}
          orgSites={orgQuery.data?.data.sites ?? []}
          initialClassKey={selectedTreeClass && !selectedTreeClass.isAbstract ? selectedTreeClass.classKey : undefined}
          onClose={() => setCreateModalOpen(false)}
          onCreated={(ciId, ciCode) => {
            setCreateModalOpen(false);
            setFeedback({ ok: true, msg: isZh ? `成功创建配置项 ${ciCode} (#${ciId})` : `Created CI ${ciCode} (#${ciId})` });
            void queryClient.invalidateQueries({ queryKey: ["cmdb-topology"] });
            void queryClient.invalidateQueries({ queryKey: ["cmdb-classes"] });
            setOpenedCiId(ciId);
          }}
        />
      )}
    </div>
  );
}

