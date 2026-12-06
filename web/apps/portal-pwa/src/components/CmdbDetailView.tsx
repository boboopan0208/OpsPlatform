import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowLeftRight,
  Database,
  Edit3,
  GitBranch,
  Link2,
  Maximize2,
  Network,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  addCmdbCIActivity,
  createCmdbRelation,
  deleteCmdbRelation,
  expandCmdbNodeNeighbors,
  fetchCatalogRequests,
  fetchChanges,
  fetchCmdbCenteredSubgraph,
  fetchCmdbCIDetail,
  fetchCmdbClasses,
  fetchCmdbRelClasses,
  fetchCmdbTopology,
  fetchIncidents,
  fetchOrgHierarchy,
  linkCmdbCIPerson,
  linkCmdbCIRecord,
  unlinkCmdbCIPerson,
  unlinkCmdbCIRecord,
  updateCmdbCI,
  type CMDBClassAttributeDTO,
  type CMDBTopologyEdgeDTO,
  type CMDBTopologyNodeDTO,
} from "@opsplatform/api-client";
import { CmdbClassIcon } from "./cmdbIcons";
import { AttachmentSection } from "./AttachmentSection";
import { G6TopologyCanvas } from "./G6TopologyCanvas";

export function CmdbDetailView({
  ciId,
  token,
  locale,
  onBack,
  onOpenCI,
}: {
  ciId: number;
  token: string;
  locale: "zh-CN" | "en-US";
  onBack: () => void;
  onOpenCI: (id: number) => void;
}) {
  const isZh = locale === "zh-CN";
  const queryClient = useQueryClient();

  const [activitySide, setActivitySide] = useState<"left" | "right">("right");
  const [bottomTab, setBottomTab] = useState<"related" | "assets" | "people" | "attachments">("assets");
  const [noteText, setNoteText] = useState("");
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  // Inline Edit CI Profile
  const [editing, setEditing] = useState(false);
  const [edNameZh, setEdNameZh] = useState("");
  const [edStatus, setEdStatus] = useState("ACTIVE");
  const [edEnv, setEdEnv] = useState("PROD");
  const [edCompany, setEdCompany] = useState("");
  const [edSite, setEdSite] = useState("");
  const [edImpact, setEdImpact] = useState("");
  const [edUrgency, setEdUrgency] = useState("");
  const [edCategory, setEdCategory] = useState("");
  const [edTag, setEdTag] = useState("");
  const [edSerial, setEdSerial] = useState("");
  const [edMfg, setEdMfg] = useState("");
  const [edDesc, setEdDesc] = useState("");
  const [edCustomFields, setEdCustomFields] = useState<Record<string, string>>({});

  // Relate Existing Asset Modal (Screenshot 5 exact match!)
  const [relateAssetOpen, setRelateAssetOpen] = useState(false);
  const [assetSearch, setAssetSearch] = useState("");
  const [assetSelectedIds, setAssetSelectedIds] = useState<number[]>([]);
  const [assetRelKey, setAssetRelKey] = useState("DEPENDS_ON");
  const [assetDirection, setAssetDirection] = useState<"CHILD" | "PARENT">("CHILD");
  const [relatingSaving, setRelatingSaving] = useState(false);

  // Relate Existing Cross-Module Ticket Modal (Incident / Change / Service Request)
  const [relateItemOpen, setRelateItemOpen] = useState(false);
  const [relateItemType, setRelateItemType] = useState<"INCIDENT" | "CHANGE" | "SERVICE_REQUEST">("CHANGE");
  const [relateItemSearch, setRelateItemSearch] = useState("");

  // Relate Person / Support Group Modal
  const [relatePersonOpen, setRelatePersonOpen] = useState(false);
  const [personType, setPersonType] = useState<"USER" | "SUPPORT_GROUP">("USER");
  const [personTargetId, setPersonTargetId] = useState<number>(0);
  const [personRole, setPersonRole] = useState("Supported by");

  // Interactive ±3-Hop CI Explorer Modal (Screenshot 6 exact behavior!)
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [explorerNodes, setExplorerNodes] = useState<CMDBTopologyNodeDTO[]>([]);
  const [explorerEdges, setExplorerEdges] = useState<CMDBTopologyEdgeDTO[]>([]);
  const [explorerSelectedId, setExplorerSelectedId] = useState<number | null>(null);
  const [explorerRemovedIds, setExplorerRemovedIds] = useState<Set<number>>(new Set());
  const [explorerMsg, setExplorerMsg] = useState<string>("");
  const [explorerFit, setExplorerFit] = useState(0);
  const [explorerLoading, setExplorerLoading] = useState(false);

  const detailQuery = useQuery({
    queryKey: ["cmdb-ci-detail", ciId, token],
    queryFn: () => fetchCmdbCIDetail(token, ciId),
  });
  const classesQuery = useQuery({
    queryKey: ["cmdb-classes", token],
    queryFn: () => fetchCmdbClasses(token),
  });
  const topoQuery = useQuery({
    queryKey: ["cmdb-topology", token],
    queryFn: () => fetchCmdbTopology(token),
  });
  const relClassesQuery = useQuery({
    queryKey: ["cmdb-rel-classes", token],
    queryFn: () => fetchCmdbRelClasses(token),
  });
  const orgQuery = useQuery({
    queryKey: ["org-hierarchy", token],
    queryFn: () => fetchOrgHierarchy(token),
  });
  const incidentsQuery = useQuery({
    queryKey: ["incidents-list", token],
    queryFn: () => fetchIncidents(token),
    enabled: relateItemOpen && relateItemType === "INCIDENT",
  });
  const changesQuery = useQuery({
    queryKey: ["changes-list", token],
    queryFn: () => fetchChanges(token),
    enabled: relateItemOpen && relateItemType === "CHANGE",
  });
  const reqsQuery = useQuery({
    queryKey: ["it-service-requests", token],
    queryFn: () => fetchCatalogRequests(token),
    enabled: relateItemOpen && relateItemType === "SERVICE_REQUEST",
  });

  const detail = detailQuery.data?.data.detail;
  const ci = detail?.ci;
  const allClasses = classesQuery.data?.data.classes ?? [];
  const ciClassMeta = useMemo(
    () => allClasses.find((c) => c.classKey === ci?.classKey) ?? null,
    [allClasses, ci?.classKey],
  );
  const schemaAttributes = useMemo<Array<CMDBClassAttributeDTO & { isOwn: boolean }>>(() => {
    if (!ciClassMeta) return [];
    const ownSet = new Set((ciClassMeta.attributes ?? []).map((a) => a.name));
    const seen = new Set<string>();
    const out: Array<CMDBClassAttributeDTO & { isOwn: boolean }> = [];
    for (const a of ciClassMeta.inheritedAttributes ?? []) {
      if (seen.has(a.name)) continue;
      seen.add(a.name);
      out.push({ ...a, isOwn: ownSet.has(a.name) });
    }
    for (const a of ciClassMeta.attributes ?? []) {
      if (seen.has(a.name)) continue;
      seen.add(a.name);
      out.push({ ...a, isOwn: true });
    }
    return out;
  }, [ciClassMeta]);
  const extraCustomEntries = useMemo(() => {
    const schemaNames = new Set(schemaAttributes.map((a) => a.name));
    return Object.entries(ci?.customFields ?? {}).filter(([k]) => !schemaNames.has(k));
  }, [ci?.customFields, schemaAttributes]);
  const allNodes = topoQuery.data?.data.graph.nodes ?? [];
  const relClasses = relClassesQuery.data?.data.relClasses ?? [];
  const org = orgQuery.data?.data;

  const refreshDetail = () => {
    void queryClient.invalidateQueries({ queryKey: ["cmdb-ci-detail", ciId] });
    void queryClient.invalidateQueries({ queryKey: ["cmdb-topology"] });
  };

  const startEdit = () => {
    if (!ci) return;
    setEdNameZh(ci.name["zh-CN"] || ci.name["en-US"] || ci.ciCode);
    setEdStatus(ci.lifecycleStatus);
    setEdEnv(ci.envTier);
    setEdCompany(ci.companyName || "");
    setEdSite(ci.siteName || ci.siteRegion || "");
    setEdImpact(ci.impact || "3-Moderate/Limited");
    setEdUrgency(ci.urgency || "3-Medium");
    setEdCategory(ci.productCategory || "");
    setEdTag(ci.tagNumber || "");
    setEdSerial(ci.serialNumber || "");
    setEdMfg(ci.manufacturer || "");
    setEdDesc(ci.description || "");
    const nextCustom: Record<string, string> = {};
    for (const [k, v] of Object.entries(ci.customFields ?? {})) {
      nextCustom[k] = v === null || v === undefined ? "" : String(v);
    }
    for (const attr of schemaAttributes) {
      if (!(attr.name in nextCustom)) {
        nextCustom[attr.name] = "";
      }
    }
    setEdCustomFields(nextCustom);
    setEditing(true);
  };

  const handleSaveProfile = async () => {
    if (!ci) return;
    const mergedCustom: Record<string, unknown> = { ...(ci.customFields ?? {}) };
    for (const attr of schemaAttributes) {
      const raw = (edCustomFields[attr.name] ?? "").trim();
      if (!raw) {
        delete mergedCustom[attr.name];
      } else if (attr.type === "number" || attr.type === "integer") {
        const parsed = Number(raw);
        mergedCustom[attr.name] = Number.isNaN(parsed) ? raw : parsed;
      } else if (attr.type === "boolean") {
        mergedCustom[attr.name] = raw === "true";
      } else {
        mergedCustom[attr.name] = raw;
      }
    }
    await updateCmdbCI(token, ci.id, {
      name: { "zh-CN": edNameZh, "en-US": ci.name["en-US"] || edNameZh },
      lifecycleStatus: edStatus,
      envTier: edEnv,
      companyName: edCompany,
      siteName: edSite,
      impact: edImpact,
      urgency: edUrgency,
      productCategory: edCategory,
      tagNumber: edTag,
      serialNumber: edSerial,
      manufacturer: edMfg,
      description: edDesc,
      customFields: mergedCustom,
    });
    setEditing(false);
    setBanner({ ok: true, msg: isZh ? "配置项详情与类动态属性已保存。" : "CI profile & class attributes saved." });
    refreshDetail();
  };

  const handlePostNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    await addCmdbCIActivity(token, ciId, noteText.trim(), "NOTE");
    setNoteText("");
    refreshDetail();
  };

  // Batch Relate Assets (Screenshot 5!)
  const candidateAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    return allNodes.filter((n) => {
      if (n.id === ciId) return false;
      if (!q) return true;
      return `${n.ciCode} ${n.name["zh-CN"]} ${n.name["en-US"]} ${n.classKey} ${n.siteRegion} ${n.envTier}`.toLowerCase().includes(q);
    });
  }, [allNodes, ciId, assetSearch]);

  const handleSaveAssetRelations = async () => {
    if (assetSelectedIds.length === 0) return;
    setRelatingSaving(true);
    let okCount = 0;
    let lastErr = "";
    try {
      for (const otherId of assetSelectedIds) {
        try {
          await createCmdbRelation(token, {
            relKey: assetRelKey,
            sourceCiId: assetDirection === "CHILD" ? ciId : otherId,
            targetCiId: assetDirection === "CHILD" ? otherId : ciId,
          });
          okCount++;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : "Failed";
        }
      }
      setRelateAssetOpen(false);
      setAssetSelectedIds([]);
      setBanner({
        ok: okCount > 0,
        msg:
          okCount > 0
            ? isZh
              ? `✅ 已成功关联 ${okCount} 条配置项关系（${assetRelKey} / ${assetDirection}）${lastErr ? `；部分跳过：${lastErr}` : ""}`
              : `Linked ${okCount} CI relation(s)`
            : lastErr || "No relation created",
      });
      refreshDetail();
    } finally {
      setRelatingSaving(false);
    }
  };

  // Open ±3-Hop Centered CI Explorer
  const openExplorer = async () => {
    setExplorerOpen(true);
    setExplorerLoading(true);
    setExplorerRemovedIds(new Set());
    setExplorerSelectedId(ciId);
    try {
      const res = await fetchCmdbCenteredSubgraph(token, ciId, 3);
      setExplorerNodes(res.data.subgraph.nodes ?? []);
      setExplorerEdges(res.data.subgraph.edges ?? []);
      setExplorerMsg(
        isZh
          ? `已加载以 ${ci?.ciCode ?? ciId} 为原点的上下 3 层关联拓扑（${(res.data.subgraph.nodes ?? []).length} 个节点，${(res.data.subgraph.edges ?? []).length} 条关系）。双击任意节点可继续加载其关联 CI；选中节点按 Delete 键仅从当前视图移除（不修改数据库）。`
          : `Loaded ±3-hop topology centered on ${ci?.ciCode}. Double-click any node to expand; press Delete to remove from view only.`,
      );
      setExplorerFit((v) => v + 1);
    } finally {
      setExplorerLoading(false);
    }
  };

  // Double-click any node in CI Explorer -> dynamically load & merge its connected CIs!
  const handleExpandNode = async (targetId: number) => {
    setExplorerLoading(true);
    try {
      const res = await expandCmdbNodeNeighbors(token, targetId);
      const addedNodes = res.data.subgraph.nodes ?? [];
      const addedEdges = res.data.subgraph.edges ?? [];
      let newNodeCount = 0;
      setExplorerNodes((prev) => {
        const byId = new Map(prev.map((n) => [n.id, n]));
        for (const n of addedNodes) {
          if (!byId.has(n.id)) {
            byId.set(n.id, n);
            newNodeCount++;
          }
        }
        return Array.from(byId.values());
      });
      setExplorerEdges((prev) => {
        const byId = new Map(prev.map((e) => [e.id, e]));
        for (const e of addedEdges) {
          byId.set(e.id, e);
        }
        return Array.from(byId.values());
      });
      // Also un-hide any newly expanded neighbor if it was previously removed from view
      setExplorerRemovedIds((prev) => {
        const next = new Set(prev);
        for (const n of addedNodes) {
          if (n.id !== targetId) next.delete(n.id);
        }
        return next;
      });
      const clicked = addedNodes.find((n) => n.id === targetId);
      setExplorerMsg(
        isZh
          ? `🔍 已双击扩展节点 ${clicked?.ciCode ?? targetId}：新增展现 ${newNodeCount} 个关联 CI（含 ${addedEdges.length} 条关系）。`
          : `Expanded ${clicked?.ciCode ?? targetId}: +${newNodeCount} CIs loaded.`,
      );
      setExplorerFit((v) => v + 1);
    } finally {
      setExplorerLoading(false);
    }
  };

  // Remove selected node from current Explorer view ONLY (zero DB change!)
  const handleRemoveSelectedFromView = () => {
    if (!explorerSelectedId) return;
    if (explorerSelectedId === ciId) {
      setExplorerMsg(isZh ? "中心原点 CI 不可移除，请选择其他关联节点后按 Delete 键移出当前视图。" : "Center origin CI cannot be removed.");
      return;
    }
    const targetNode = explorerNodes.find((n) => n.id === explorerSelectedId);
    setExplorerRemovedIds((prev) => {
      const next = new Set(prev);
      next.add(explorerSelectedId);
      return next;
    });
    setExplorerSelectedId(null);
    setExplorerMsg(
      isZh
        ? `🧹 已从当前拓扑视图暂时移除「${targetNode?.ciCode ?? explorerSelectedId}」（仅影响本次视图，未修改数据库，下次打开仍然存在）。`
        : `Removed ${targetNode?.ciCode} from current view only (DB untouched).`,
    );
  };

  // Keyboard Delete / Backspace listener while CI Explorer is open!
  useEffect(() => {
    if (!explorerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "Delete" || e.key === "Backspace") {
        if (explorerSelectedId && explorerSelectedId !== ciId) {
          e.preventDefault();
          handleRemoveSelectedFromView();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [explorerOpen, explorerSelectedId, ciId, explorerNodes]);

  const visibleExplorerNodes = useMemo(
    () => explorerNodes.filter((n) => !explorerRemovedIds.has(n.id)),
    [explorerNodes, explorerRemovedIds],
  );
  const visibleExplorerNodeSet = useMemo(() => new Set(visibleExplorerNodes.map((n) => n.id)), [visibleExplorerNodes]);
  const visibleExplorerEdges = useMemo(
    () => explorerEdges.filter((e) => visibleExplorerNodeSet.has(e.sourceCiId) && visibleExplorerNodeSet.has(e.targetCiId)),
    [explorerEdges, visibleExplorerNodeSet],
  );

  const activityRail = (
    <div className="lg:col-span-4 space-y-4">
      <FormlessCard
        className="p-4 space-y-3"
        title={isZh ? `活动与关联日志 Activity (${(detail?.activities ?? []).length})` : `Activity (${(detail?.activities ?? []).length})`}
        headerRight={
          <button
            type="button"
            onClick={() => setActivitySide((s) => (s === "right" ? "left" : "right"))}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-200 cursor-pointer"
          >
            <ArrowLeftRight className="h-3 w-3" />
            <span>{activitySide === "right" ? (isZh ? "移至左侧" : "Move Left") : isZh ? "移至右侧" : "Move Right"}</span>
          </button>
        }
      >
        <form onSubmit={handlePostNote} className="space-y-2 text-xs">
          <textarea
            rows={3}
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder={isZh ? "添加配置项维护笔记或变更观察..." : "Start typing to add a note..."}
            className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="submit"
            disabled={!noteText.trim()}
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40 cursor-pointer"
          >
            <Send className="h-3 w-3" />
            <span>{isZh ? "发布笔记" : "Post Note"}</span>
          </button>
        </form>
        <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1 text-xs">
          {(detail?.activities ?? []).length === 0 ? (
            <div className="py-6 text-center text-slate-400">{isZh ? "暂无动态记录" : "No activity yet"}</div>
          ) : (
            (detail?.activities ?? []).map((act) => (
              <div key={act.id} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/70 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-800">{act.authorName}</span>
                  <span className="font-mono text-[10px] text-slate-400">{act.createdAtUtc.slice(0, 16).replace("T", " ")}</span>
                </div>
                <p className="text-slate-700 leading-relaxed">{act.content}</p>
              </div>
            ))
          )}
        </div>
      </FormlessCard>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Top Detail Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-5 py-3 shadow-xs ring-1 ring-slate-900/[0.06] text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{isZh ? "返回 CMDB 控制台" : "Back to CMDB Console"}</span>
          </button>
          <button
            type="button"
            onClick={() => void openExplorer()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span>{isZh ? "拓扑展示 (CI Explorer ±3层)" : "CI Explorer (±3 Hops)"}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {!editing ? (
            <button
              type="button"
              onClick={startEdit}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>{isZh ? "编辑配置项" : "Edit CI"}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handleSaveProfile()}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{isZh ? "保存修改" : "Save"}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-xl bg-slate-100 px-3 py-1.5 font-semibold text-slate-600 cursor-pointer"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={refreshDetail}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1.5 text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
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

      {/* 65/35 BMC Helix CI Detail Layout (Screenshot 4) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {activitySide === "left" && activityRail}

        <div className="lg:col-span-8 space-y-4">
          {ci ? (
            <FormlessCard className="p-6 space-y-5">
              {/* CI Title Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200">
                    <CmdbClassIcon iconKey={ci.iconKey} className="h-6 w-6" />
                  </div>
                  <div>
                    {editing ? (
                      <input
                        value={edNameZh}
                        onChange={(e) => setEdNameZh(e.target.value)}
                        className="rounded-lg border border-indigo-300 px-2.5 py-1 text-base font-bold text-slate-900"
                      />
                    ) : (
                      <h2 className="text-xl font-bold text-slate-900">
                        <BilingualText value={ci.name} locale={locale} />
                      </h2>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span>Type: <strong className="text-slate-800">{ci.classKey}</strong></span>
                      <span>·</span>
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">{ci.ciCode}</code>
                      <span>·</span>
                      <StatusBadge tone={ci.lifecycleStatus === "ACTIVE" ? "ok" : "warn"}>{ci.lifecycleStatus}</StatusBadge>
                      <StatusBadge tone="info">{ci.envTier}</StatusBadge>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3-Column BMC Metadata Grid (Matches Screenshot 4) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs border-b border-slate-100 pb-5">
                <div>
                  <div className="text-[11px] text-slate-400">Company / 归属公司</div>
                  {editing ? (
                    <select value={edCompany} onChange={(e) => setEdCompany(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1">
                      <option value={edCompany}>{edCompany || "—"}</option>
                      {(org?.companies ?? []).map((c) => (
                        <option key={c.id} value={c.name[locale]}>{c.name[locale]}</option>
                      ))}
                    </select>
                  ) : (
                    <div className="mt-0.5 font-semibold text-slate-800">{ci.companyName || "Apex Global HQ"}</div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">CI ID / 编号</div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-800">{ci.ciCode} (#{ci.id})</div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Product Category / 分类路径</div>
                  {editing ? (
                    <input value={edCategory} onChange={(e) => setEdCategory(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1" />
                  ) : (
                    <div className="mt-0.5 font-medium text-indigo-700">{ci.productCategory || ci.classPath}</div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] text-slate-400">Impact / 影响度</div>
                  {editing ? (
                    <input value={edImpact} onChange={(e) => setEdImpact(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1" />
                  ) : (
                    <div className="mt-0.5 font-medium text-slate-800">{ci.impact || "None set"}</div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Tag Number / 资产标签</div>
                  {editing ? (
                    <input value={edTag} onChange={(e) => setEdTag(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1" />
                  ) : (
                    <div className="mt-0.5 font-mono text-slate-700">{ci.tagNumber || "None set"}</div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Site / 所在地点</div>
                  {editing ? (
                    <select value={edSite} onChange={(e) => setEdSite(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1">
                      <option value={edSite}>{edSite || "—"}</option>
                      {(org?.sites ?? []).map((s) => (
                        <option key={s.id} value={`${s.regionCode} / ${s.name[locale]}`}>{s.name[locale]} ({s.timezone})</option>
                      ))}
                    </select>
                  ) : (
                    <div className="mt-0.5 font-medium text-slate-800">{ci.siteName || ci.siteRegion || "None set"}</div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] text-slate-400">Urgency / 紧迫度</div>
                  {editing ? (
                    <input value={edUrgency} onChange={(e) => setEdUrgency(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1" />
                  ) : (
                    <div className="mt-0.5 font-medium text-slate-800">{ci.urgency || "None set"}</div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Serial Number / 序列号</div>
                  {editing ? (
                    <input value={edSerial} onChange={(e) => setEdSerial(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1" />
                  ) : (
                    <div className="mt-0.5 font-mono text-slate-700">{ci.serialNumber || "None set"}</div>
                  )}
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Manufacturer / 厂商</div>
                  {editing ? (
                    <input value={edMfg} onChange={(e) => setEdMfg(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1" />
                  ) : (
                    <div className="mt-0.5 font-medium text-slate-800">{ci.manufacturer || "None set"}</div>
                  )}
                </div>

                <div className="sm:col-span-3">
                  <div className="text-[11px] text-slate-400">Description / 描述</div>
                  {editing ? (
                    <textarea rows={2} value={edDesc} onChange={(e) => setEdDesc(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2" />
                  ) : (
                    <p className="mt-0.5 text-slate-700 leading-relaxed">
                      {ci.description || (isZh ? "核心生产配置项，受 CMDB 变更暂存回写红线与 5 跳爆炸半径拓扑保护。" : "Managed enterprise configuration item.")}
                    </p>
                  )}
                </div>

                {/* Dynamic Class Attributes (Auto-synced from CMDB Class Manager!) */}
                {schemaAttributes.length > 0 && (
                  <div className="sm:col-span-3 mt-1 rounded-xl bg-slate-50/80 p-3.5 ring-1 ring-slate-200/70 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-700">
                        {isZh
                          ? `类扩展属性（cmdb.core:${ci.classKey} · 含继承属性，随 CMDB 管理后台自动同步）`
                          : `Class Schema Attributes (cmdb.core:${ci.classKey})`}
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                        {schemaAttributes.length} {isZh ? "项字段" : "fields"}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      {schemaAttributes.map((attr) => {
                        const lbl = attr.label?.[locale] || attr.label?.["zh-CN"] || attr.name;
                        const currentVal = ci.customFields?.[attr.name];
                        const editVal = edCustomFields[attr.name] ?? "";
                        return (
                          <div key={attr.name} className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200/70">
                            <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                              <span className="truncate font-medium text-slate-600">
                                {lbl}
                                {attr.required && <span className="ml-0.5 text-rose-500">*</span>}
                              </span>
                              <span className="font-mono text-[9px] text-slate-400">{attr.name}</span>
                            </div>
                            {editing ? (
                              attr.type === "boolean" ? (
                                <select
                                  value={editVal}
                                  onChange={(e) =>
                                    setEdCustomFields((prev) => ({ ...prev, [attr.name]: e.target.value }))
                                  }
                                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs"
                                >
                                  <option value="">{isZh ? "未设置" : "Unset"}</option>
                                  <option value="true">{isZh ? "是 (true)" : "Yes (true)"}</option>
                                  <option value="false">{isZh ? "否 (false)" : "No (false)"}</option>
                                </select>
                              ) : (
                                <input
                                  type={
                                    attr.type === "number" || attr.type === "integer"
                                      ? "number"
                                      : attr.type === "date"
                                        ? "date"
                                        : "text"
                                  }
                                  value={editVal}
                                  onChange={(e) =>
                                    setEdCustomFields((prev) => ({ ...prev, [attr.name]: e.target.value }))
                                  }
                                  className="mt-1 w-full rounded-md border border-slate-200 px-2 py-1 text-xs"
                                />
                              )
                            ) : (
                              <div className="mt-0.5 font-mono text-xs font-semibold text-slate-800 break-all">
                                {currentVal !== undefined && currentVal !== null && String(currentVal) !== ""
                                  ? String(currentVal)
                                  : isZh
                                    ? "未设置"
                                    : "Unset"}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {extraCustomEntries.length > 0 && (
                  <div className="sm:col-span-3 flex flex-wrap gap-1.5 pt-1">
                    {extraCustomEntries.map(([k, v]) => (
                      <span key={k} className="rounded-lg bg-slate-50 px-2.5 py-1 font-mono text-[11px] text-slate-700 ring-1 ring-slate-200">
                        <strong className="text-slate-500">{k}:</strong> {String(v)}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Bottom Cross-Module Association Tabs (Screenshots 4 & 6 Exact Match!) */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
                  <div className="flex items-center gap-1 overflow-x-auto text-xs font-semibold">
                    {(
                      [
                        ["related", isZh ? "关联工单 Related items" : "Related items", (detail?.relatedItems ?? []).length, <Link2 key="r" className="h-3.5 w-3.5" />],
                        ["assets", isZh ? "关联配置 Assets" : "Assets", (detail?.relatedAssets ?? []).length, <Database key="a" className="h-3.5 w-3.5" />],
                        ["people", isZh ? "关联人员 People" : "People", (detail?.people ?? []).length, <Users key="p" className="h-3.5 w-3.5" />],
                        ["attachments", isZh ? "附件 Attachments" : "Attachments", 5, <Paperclip key="f" className="h-3.5 w-3.5" />],
                      ] as const
                    ).map(([key, lbl, cnt, ic]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setBottomTab(key)}
                        className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 transition cursor-pointer ${
                          bottomTab === key ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500 hover:text-slate-900"
                        }`}
                      >
                        {ic}
                        <span>{lbl}</span>
                        <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-bold text-white">{cnt}</span>
                      </button>
                    ))}
                  </div>

                  {/* Screenshot 6 Red-Box Button: CI Explorer */}
                  <button
                    type="button"
                    onClick={() => void openExplorer()}
                    className="mb-1 inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Network className="h-3.5 w-3.5" />
                    <span>{isZh ? "CI Explorer (拓扑展示)" : "CI Explorer"}</span>
                  </button>
                </div>

                {/* TAB 1: RELATED CROSS-MODULE ITEMS (INCIDENTS / CHANGES / REQUESTS) */}
                {bottomTab === "related" && (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          setRelateItemSearch("");
                          setRelateItemOpen(true);
                        }}
                        className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{isZh ? "关联已有工单 (事件 / 变更 / 服务请求)" : "Relate existing item"}</span>
                      </button>
                    </div>
                    {(detail?.relatedItems ?? []).length === 0 ? (
                      <div className="rounded-xl bg-slate-50 p-6 text-center text-slate-400">暂无关联事件、变更或服务请求。</div>
                    ) : (
                      <div className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                        {(detail?.relatedItems ?? []).map((it) => (
                          <div key={it.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <StatusBadge tone={it.targetType === "INCIDENT" ? "error" : it.targetType === "CHANGE" ? "warn" : "info"}>
                                {it.targetType}
                              </StatusBadge>
                              <code className="font-mono font-bold text-indigo-700">{it.targetNo}</code>
                              <span className="truncate font-medium text-slate-800">{it.targetTitle}</span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{it.relationType}</span>
                            </div>
                            {!it.autoLinked && (
                              <button
                                type="button"
                                onClick={() => void unlinkCmdbCIRecord(token, ciId, it.id).then(refreshDetail)}
                                className="text-rose-500 hover:text-rose-700 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 2: RELATED ASSETS (CIs) + SEARCH MODAL (Screenshots 5 & 6) */}
                {bottomTab === "assets" && (
                  <div className="space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          setAssetSearch("");
                          setAssetSelectedIds([]);
                          setRelateAssetOpen(true);
                        }}
                        className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>{isZh ? "关联其他配置项 (搜索并多选 CI)" : "Relate existing asset"}</span>
                      </button>
                    </div>
                    {(detail?.relatedAssets ?? []).length === 0 ? (
                      <div className="rounded-xl bg-slate-50 p-6 text-center text-slate-400">
                        {isZh ? "尚未关联其他配置项，点击上方「关联其他配置项」搜索添加，随后可点击右上角「CI Explorer」查看 ±3 层拓扑。" : "You have not related any asset yet."}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                        {(detail?.relatedAssets ?? []).map((a) => (
                          <div key={a.relationId} className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-slate-50">
                            <button
                              type="button"
                              onClick={() => onOpenCI(a.otherCiId)}
                              className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                            >
                              <CmdbClassIcon iconKey={a.otherIconKey} className="h-4 w-4 text-indigo-600 shrink-0" />
                              <code className="font-mono font-bold text-indigo-700">{a.otherCiCode}</code>
                              <span className="truncate font-semibold text-slate-900">
                                <BilingualText value={a.otherCiName} locale={locale} />
                              </span>
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                {a.direction} · {a.relKey} (<BilingualText value={a.label} locale={locale} />)
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteCmdbRelation(token, a.relationId).then(refreshDetail)}
                              className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                              title={isZh ? "解除此数据库关系" : "Delete relationship"}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: PEOPLE & SUPPORT GROUPS */}
                {bottomTab === "people" && (
                  <div className="space-y-3 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setPersonTargetId(org?.users[0]?.id ?? 0);
                        setRelatePersonOpen(true);
                      }}
                      className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{isZh ? "关联负责人 / 支持组" : "Relate person or support group"}</span>
                    </button>
                    {(detail?.people ?? []).length === 0 ? (
                      <div className="rounded-xl bg-slate-50 p-6 text-center text-slate-400">暂无关联人员或支持组。</div>
                    ) : (
                      <div className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                        {(detail?.people ?? []).map((p) => (
                          <div key={p.id} className="flex items-center justify-between px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <StatusBadge tone={p.personType === "SUPPORT_GROUP" ? "info" : "ok"}>{p.personType}</StatusBadge>
                              <span className="font-semibold text-slate-900">{p.targetName}</span>
                              <span className="text-slate-500">· {p.roleLabel}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void unlinkCmdbCIPerson(token, ciId, p.id).then(refreshDetail)}
                              className="text-rose-500 hover:text-rose-700 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 4: ATTACHMENTS */}
                {bottomTab === "attachments" && (
                  <AttachmentSection token={token} entityType="cmdb_ci" recordId={String(ciId)} locale={locale} />
                )}
              </div>
            </FormlessCard>
          ) : (
            <FormlessCard className="p-10 text-center text-xs text-slate-400">正在加载配置项详情...</FormlessCard>
          )}
        </div>

        {activitySide === "right" && activityRail}
      </div>

      {/* MODAL 1: RELATE EXISTING ASSETS (EXACT SCREENSHOT 5 SEARCH + MULTI-SELECT + REL CLASS + DIRECTION!) */}
      {relateAssetOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex h-[82vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/15 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-slate-900">{isZh ? "关联配置项 (Relate Configuration Items)" : "Relate items"}</h3>
                <p className="text-[11px] text-slate-500">
                  {isZh ? "搜索并勾选多条配置项，在底部选择关系类型与父子方向保存。" : "Search and check multiple CIs, then pick Relationship class & direction."}
                </p>
              </div>
              <button type="button" onClick={() => setRelateAssetOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={assetSearch}
                  onChange={(e) => setAssetSearch(e.target.value)}
                  placeholder={isZh ? "搜索 CI 名称、编号、类型、区域或环境..." : "Search CI name, code, class..."}
                  className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <span className="font-semibold text-indigo-700">
                {isZh ? `已勾选 ${assetSelectedIds.length} 条 / 共 ${candidateAssets.length} 条` : `${assetSelectedIds.length} selected / ${candidateAssets.length}`}
              </span>
            </div>

            <div className="flex-1 overflow-auto">
              <table className="min-w-full divide-y divide-slate-200 text-left">
                <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 w-10">选</th>
                    <th className="px-3 py-2.5">CI Type</th>
                    <th className="px-3 py-2.5">CI Name</th>
                    <th className="px-3 py-2.5">CI ID</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Env</th>
                    <th className="px-3 py-2.5">Site / Region</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {candidateAssets.map((n) => {
                    const checked = assetSelectedIds.includes(n.id);
                    return (
                      <tr
                        key={n.id}
                        onClick={() =>
                          setAssetSelectedIds((prev) => (prev.includes(n.id) ? prev.filter((x) => x !== n.id) : [...prev, n.id]))
                        }
                        className={`cursor-pointer ${checked ? "bg-indigo-50/70" : "hover:bg-slate-50"}`}
                      >
                        <td className="px-4 py-2.5">
                          <input type="checkbox" checked={checked} readOnly className="cursor-pointer accent-rose-600" />
                        </td>
                        <td className="px-3 py-2.5 font-medium text-slate-700">{n.classKey}</td>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">
                          <BilingualText value={n.name} locale={locale} />
                        </td>
                        <td className="px-3 py-2.5 font-mono text-indigo-700">{n.ciCode}</td>
                        <td className="px-3 py-2.5"><StatusBadge tone="ok">{n.lifecycleStatus}</StatusBadge></td>
                        <td className="px-3 py-2.5 font-mono">{n.envTier}</td>
                        <td className="px-3 py-2.5 text-slate-500">{n.siteRegion}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
              <div className="flex flex-wrap items-center gap-3">
                <label className="block">
                  <span className="font-semibold text-slate-700">Relationship class <span className="text-rose-600">*</span></span>
                  <select
                    value={assetRelKey}
                    onChange={(e) => setAssetRelKey(e.target.value)}
                    className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    {relClasses.map((rc) => (
                      <option key={rc.relKey} value={rc.relKey}>
                        {rc.displayName[locale]} ({rc.relKey})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">Relationship 方向</span>
                  <select
                    value={assetDirection}
                    onChange={(e) => setAssetDirection(e.target.value as "CHILD" | "PARENT")}
                    className="mt-1 block rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs"
                  >
                    <option value="CHILD">Child (当前 CI → 指向所选 CI)</option>
                    <option value="PARENT">Parent (所选 CI → 指向当前 CI)</option>
                  </select>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRelateAssetOpen(false)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={assetSelectedIds.length === 0 || relatingSaving}
                  onClick={() => void handleSaveAssetRelations()}
                  className="rounded-lg bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-45 cursor-pointer"
                >
                  {relatingSaving ? "保存中..." : `Save (${assetSelectedIds.length})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: RELATE CROSS-MODULE TICKET (INCIDENT / CHANGE / SERVICE REQUEST) */}
      {relateItemOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="flex max-h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/15 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-sm font-bold text-slate-900">{isZh ? "关联其他模块记录（事件 / 变更 / 服务请求）" : "Relate Cross-Module Record"}</h3>
              <button type="button" onClick={() => setRelateItemOpen(false)} className="cursor-pointer"><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
              <select
                value={relateItemType}
                onChange={(e) => setRelateItemType(e.target.value as "INCIDENT" | "CHANGE" | "SERVICE_REQUEST")}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold"
              >
                <option value="CHANGE">变更单 (Change)</option>
                <option value="INCIDENT">事件单 (Incident)</option>
                <option value="SERVICE_REQUEST">服务请求 (Service Request)</option>
              </select>
              <input
                value={relateItemSearch}
                onChange={(e) => setRelateItemSearch(e.target.value)}
                placeholder="输入单号或标题搜索..."
                className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5"
              />
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 p-4">
              {relateItemType === "CHANGE" &&
                (changesQuery.data?.data.changes ?? [])
                  .filter((c) => `${c.changeNo} ${c.title}`.toLowerCase().includes(relateItemSearch.toLowerCase()))
                  .map((c) => (
                    <div key={c.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <code className="font-mono font-bold text-indigo-700 mr-2">{c.changeNo}</code>
                        <span className="font-medium text-slate-800">{c.title}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await linkCmdbCIRecord(token, ciId, {
                            targetType: "CHANGE",
                            targetId: c.id,
                            targetNo: c.changeNo,
                            targetTitle: c.title,
                            relationType: "CHANGED_BY",
                          });
                          setRelateItemOpen(false);
                          refreshDetail();
                        }}
                        className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        关联
                      </button>
                    </div>
                  ))}
              {relateItemType === "INCIDENT" &&
                (incidentsQuery.data?.data.items ?? [])
                  .filter((i) => `${i.ticketNo} ${i.title}`.toLowerCase().includes(relateItemSearch.toLowerCase()))
                  .map((i) => (
                    <div key={i.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <code className="font-mono font-bold text-rose-700 mr-2">{i.ticketNo}</code>
                        <span className="font-medium text-slate-800">{i.title}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await linkCmdbCIRecord(token, ciId, {
                            targetType: "INCIDENT",
                            targetId: i.id,
                            targetNo: i.ticketNo,
                            targetTitle: i.title,
                            relationType: "IMPACTED_BY",
                          });
                          setRelateItemOpen(false);
                          refreshDetail();
                        }}
                        className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        关联
                      </button>
                    </div>
                  ))}
              {relateItemType === "SERVICE_REQUEST" &&
                (reqsQuery.data?.data.requests ?? [])
                  .filter((r) => `${r.requestNo} ${r.title}`.toLowerCase().includes(relateItemSearch.toLowerCase()))
                  .map((r) => (
                    <div key={r.id} className="flex items-center justify-between py-2.5">
                      <div>
                        <code className="font-mono font-bold text-sky-700 mr-2">{r.requestNo}</code>
                        <span className="font-medium text-slate-800">{r.title}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await linkCmdbCIRecord(token, ciId, {
                            targetType: "SERVICE_REQUEST",
                            targetId: r.id,
                            targetNo: r.requestNo,
                            targetTitle: r.title,
                            relationType: "REQUESTED_FOR",
                          });
                          setRelateItemOpen(false);
                          refreshDetail();
                        }}
                        className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        关联
                      </button>
                    </div>
                  ))}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: RELATE PERSON / SUPPORT GROUP */}
      {relatePersonOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="text-sm font-bold text-slate-900">关联负责人或支持组</h3>
              <button type="button" onClick={() => setRelatePersonOpen(false)} className="cursor-pointer"><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPersonType("USER");
                  setPersonTargetId(org?.users[0]?.id ?? 0);
                }}
                className={`rounded-lg py-1.5 font-semibold cursor-pointer ${personType === "USER" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}
              >
                人员 (User)
              </button>
              <button
                type="button"
                onClick={() => {
                  setPersonType("SUPPORT_GROUP");
                  setPersonTargetId(org?.supportGroups[0]?.id ?? 0);
                }}
                className={`rounded-lg py-1.5 font-semibold cursor-pointer ${personType === "SUPPORT_GROUP" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}
              >
                支持组 (Group)
              </button>
            </div>
            <select
              value={personTargetId}
              onChange={(e) => setPersonTargetId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2"
            >
              {personType === "USER"
                ? (org?.users ?? []).map((u) => (
                    <option key={u.id} value={u.id}>{u.displayName[locale]} ({u.username})</option>
                  ))
                : (org?.supportGroups ?? []).map((g) => (
                    <option key={g.id} value={g.id}>{g.name[locale]} ({g.code})</option>
                  ))}
            </select>
            <select value={personRole} onChange={(e) => setPersonRole(e.target.value)} className="w-full rounded-lg border border-slate-200 px-3 py-2">
              <option value="Supported by">Supported by (运维支持)</option>
              <option value="Owned by">Owned by (资产责任人)</option>
              <option value="Managed by">Managed by (管理员)</option>
              <option value="Used by">Used by (业务使用方)</option>
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setRelatePersonOpen(false)} className="rounded-lg bg-slate-100 px-3 py-1.5 cursor-pointer">取消</button>
              <button
                type="button"
                onClick={async () => {
                  const targetName =
                    personType === "USER"
                      ? (org?.users ?? []).find((u) => u.id === personTargetId)?.displayName[locale] ?? String(personTargetId)
                      : (org?.supportGroups ?? []).find((g) => g.id === personTargetId)?.name[locale] ?? String(personTargetId);
                  await linkCmdbCIPerson(token, ciId, { personType, targetId: personTargetId, targetName, roleLabel: personRole });
                  setRelatePersonOpen(false);
                  refreshDetail();
                }}
                className="rounded-lg bg-indigo-600 px-4 py-1.5 font-semibold text-white cursor-pointer"
              >
                保存关联
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 4: INTERACTIVE ±3-HOP CI EXPLORER (DOUBLE-CLICK EXPAND + DELETE VIEW-ONLY REMOVE!) */}
      {explorerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <div className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/20 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 bg-slate-50">
              <div className="flex items-center gap-2.5">
                <Network className="h-5 w-5 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {isZh ? `CI Explorer 动态拓扑 — 原点：${ci?.ciCode}（默认上下 3 层）` : `CI Explorer — Origin: ${ci?.ciCode} (±3 Hops)`}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {isZh
                      ? "💡 双击画布中任意 CI 可动态加载其关联 CI；选中节点后按 Delete 键或点右侧按钮仅从当前视图移除（不修改数据库）。"
                      : "Double-click any node to expand its neighbors; select & press Delete to remove from view only."}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!explorerSelectedId || explorerSelectedId === ciId}
                  onClick={handleRemoveSelectedFromView}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{isZh ? "从当前视图移除 (Delete)" : "Remove from View (Delete)"}</span>
                </button>
                <button
                  type="button"
                  disabled={!explorerSelectedId}
                  onClick={() => explorerSelectedId && void handleExpandNode(explorerSelectedId)}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isZh ? "展开选中节点关联 CI" : "Expand Selected"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void openExplorer()}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{isZh ? "重置 ±3 层视图" : "Reset ±3 Hops"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExplorerFit((v) => v + 1)}
                  className="rounded-lg bg-white p-1.5 text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer"
                  title="Fit View"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setExplorerOpen(false)}
                  className="rounded-lg bg-slate-200 p-1.5 text-slate-700 hover:bg-slate-300 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {explorerMsg && (
              <div className="border-b border-indigo-100 bg-indigo-50/70 px-5 py-2 text-[11px] font-medium text-indigo-900 flex items-center justify-between">
                <span>{explorerMsg}</span>
                {explorerLoading && <span className="font-mono text-indigo-600">Loading...</span>}
              </div>
            )}

            <div className="flex-1 overflow-hidden bg-white p-3">
              <G6TopologyCanvas
                nodes={visibleExplorerNodes}
                edges={visibleExplorerEdges}
                locale={locale}
                selectedNodeId={explorerSelectedId}
                centerNodeId={ciId}
                impactedNodeIds={new Set()}
                impactedEdgeIds={new Set()}
                hiddenClassKeys={new Set()}
                layoutKind="impact"
                direction="up"
                routingKind="avoid-nodes"
                dragMode="select"
                onSelectNode={(id) => setExplorerSelectedId(id)}
                onDoubleClickNode={(id) => void handleExpandNode(id)}
                fitTrigger={explorerFit}
              />
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-2 text-[11px] text-slate-500">
              <span>
                {isZh
                  ? `当前画布显示 ${visibleExplorerNodes.length} 个 CI、${visibleExplorerEdges.length} 条关系（已临时隐藏 ${explorerRemovedIds.size} 个）`
                  : `Showing ${visibleExplorerNodes.length} CIs, ${visibleExplorerEdges.length} relations (${explorerRemovedIds.size} hidden from view)`}
              </span>
              <span>{explorerSelectedId ? `Selected CI #${explorerSelectedId}` : "Click to select · Double-click to expand · Press Delete to hide"}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
