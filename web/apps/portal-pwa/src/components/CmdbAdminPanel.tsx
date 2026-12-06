import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Database,
  Edit3,
  GitBranch,
  Layers,
  Palette,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createCmdbClass,
  deleteCmdbClass,
  fetchCmdbClasses,
  fetchCmdbRelClasses,
  updateCmdbClass,
  updateCmdbClassIcon,
  type CMDBClassAttributeInput,
  type CMDBClassMetaDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { CMDB_ICON_OPTIONS, CmdbClassIcon } from "./cmdbIcons";

const LAYERS = [
  { value: "BUSINESS_SERVICE", zh: "业务服务层 (BUSINESS_SERVICE)" },
  { value: "APPLICATION", zh: "应用系统层 (APPLICATION)" },
  { value: "MIDDLEWARE", zh: "中间件/数据层 (MIDDLEWARE)" },
  { value: "INFRASTRUCTURE", zh: "基础设施层 (INFRASTRUCTURE)" },
] as const;

const ATTR_TYPES = [
  { value: "string", label: "文本 (string)" },
  { value: "number", label: "数字 (number)" },
  { value: "boolean", label: "布尔 (boolean)" },
  { value: "date", label: "日期 (date)" },
] as const;

export function CmdbAdminPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken } = useShellStore();
  const isZh = locale === "zh-CN";

  const [classFilter, setClassFilter] = useState("");
  const [selectedClassId, setSelectedClassId] = useState<number>(0);
  const [expandedPaths, setExpandedPaths] = useState<Record<string, boolean>>({});
  const [detailTab, setDetailTab] = useState<"attributes" | "icon_traits" | "relations">("attributes");
  const [attrFilter, setAttrFilter] = useState("");
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  // Create Subclass Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newParentPath, setNewParentPath] = useState("/BaseElement/");
  const [newClassKey, setNewClassKey] = useState("");
  const [newNameZh, setNewNameZh] = useState("");
  const [newNameEn, setNewNameEn] = useState("");
  const [newDescZh, setNewDescZh] = useState("");
  const [newLayer, setNewLayer] = useState("INFRASTRUCTURE");
  const [newIconKey, setNewIconKey] = useState("server");
  const [newIsAbstract, setNewIsAbstract] = useState(false);
  const [newTraits, setNewTraits] = useState("monitorable,managed");

  // Edit Selected Class Modal
  const [editOpen, setEditOpen] = useState(false);
  const [edNameZh, setEdNameZh] = useState("");
  const [edNameEn, setEdNameEn] = useState("");
  const [edDescZh, setEdDescZh] = useState("");
  const [edLayer, setEdLayer] = useState("INFRASTRUCTURE");
  const [edTraits, setEdTraits] = useState("");

  // Add Attribute Modal
  const [addAttrOpen, setAddAttrOpen] = useState(false);
  const [attrName, setAttrName] = useState("");
  const [attrLabelZh, setAttrLabelZh] = useState("");
  const [attrLabelEn, setAttrLabelEn] = useState("");
  const [attrType, setAttrType] = useState("string");
  const [attrRequired, setAttrRequired] = useState(false);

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

  const classes = classesQuery.data?.data.classes ?? [];
  const relClasses = relClassesQuery.data?.data.relClasses ?? [];

  useEffect(() => {
    if (classes.length > 0 && (!selectedClassId || !classes.some((c) => c.id === selectedClassId))) {
      const root = classes.find((c) => c.classPath === "/BaseElement/") ?? classes[0];
      setSelectedClassId(root.id);
    }
  }, [classes, selectedClassId]);

  const activeClass = classes.find((c) => c.id === selectedClassId) ?? classes[0];

  const refreshCMDB = () => {
    void queryClient.invalidateQueries({ queryKey: ["cmdb-classes"] });
    void queryClient.invalidateQueries({ queryKey: ["cmdb-topology"] });
    void queryClient.invalidateQueries({ queryKey: ["cmdb-ci-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["cmdb-rel-classes"] });
  };

  // Build inheritance tree children map by parentPath
  const childrenByParent = useMemo(() => {
    const map = new Map<string, CMDBClassMetaDTO[]>();
    const q = classFilter.trim().toLowerCase();
    for (const c of classes) {
      if (q) {
        const hit = `${c.classKey} ${c.displayName["zh-CN"]} ${c.displayName["en-US"]} ${c.classPath}`.toLowerCase().includes(q);
        if (!hit) continue;
      }
      const p = c.parentPath || "";
      const list = map.get(p) ?? [];
      list.push(c);
      map.set(p, list);
    }
    return map;
  }, [classes, classFilter]);

  const renderTreeNodes = (parentPath: string, depth: number): React.ReactNode => {
    const list = childrenByParent.get(parentPath) ?? [];
    if (list.length === 0) return null;
    return list.map((cls) => {
      const kids = childrenByParent.get(cls.classPath) ?? [];
      const expanded = expandedPaths[cls.classPath] !== false;
      const selected = activeClass?.id === cls.id;
      return (
        <div key={cls.id}>
          <div
            style={{ paddingLeft: `${depth * 14 + 8}px` }}
            onClick={() => setSelectedClassId(cls.id)}
            className={`flex items-center gap-1.5 rounded-xl py-2 pr-2.5 text-xs transition cursor-pointer ${
              selected ? "bg-indigo-50 text-indigo-800 font-bold ring-1 ring-indigo-200" : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            {kids.length > 0 ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedPaths((prev) => ({ ...prev, [cls.classPath]: !expanded }));
                }}
                className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
            ) : (
              <span className="w-4 shrink-0" />
            )}
            <CmdbClassIcon iconKey={cls.iconKey} className="h-4 w-4 shrink-0 text-teal-600" />
            <span className="truncate flex-1">
              <BilingualText value={cls.displayName} locale={locale} />
            </span>
            <span className="font-mono text-[10px] text-slate-400">{cls.classKey}</span>
          </div>
          {kids.length > 0 && expanded && renderTreeNodes(cls.classPath, depth + 1)}
        </div>
      );
    });
  };

  // Filtered root nodes (if search active, flatten matches so nothing hides under collapsed parents)
  const flatFilteredClasses = useMemo(() => {
    const q = classFilter.trim().toLowerCase();
    if (!q) return [];
    return classes.filter((c) =>
      `${c.classKey} ${c.displayName["zh-CN"]} ${c.displayName["en-US"]} ${c.classPath}`.toLowerCase().includes(q),
    );
  }, [classes, classFilter]);

  const handleCreateSubclass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newClassKey.trim() || !newNameZh.trim()) return;
    try {
      const res = await createCmdbClass(accessToken, {
        classKey: newClassKey.trim(),
        parentPath: newParentPath,
        displayName: { "zh-CN": newNameZh.trim(), "en-US": newNameEn.trim() || newNameZh.trim() },
        description: { "zh-CN": newDescZh.trim() || newNameZh.trim(), "en-US": newDescZh.trim() || newNameEn.trim() || newNameZh.trim() },
        isAbstract: newIsAbstract,
        layer: newLayer,
        iconKey: newIconKey,
        traits: newTraits.split(",").map((s) => s.trim()).filter(Boolean),
        attributes: [],
      });
      setCreateOpen(false);
      setNewClassKey("");
      setNewNameZh("");
      setNewNameEn("");
      setNewDescZh("");
      setSelectedClassId(res.data.class.id);
      setBanner({
        ok: true,
        msg: isZh
          ? `✅ 已创建 CI 类「${res.data.class.displayName["zh-CN"]} (${res.data.class.classKey})」，CMDB 控制台配置树与新建 CI 向导已自动同步！`
          : `Created CMDB class ${res.data.class.classKey}.`,
      });
      refreshCMDB();
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Create class failed" });
    }
  };

  const handleSaveClassMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !activeClass) return;
    try {
      await updateCmdbClass(accessToken, activeClass.id, {
        displayName: { "zh-CN": edNameZh.trim(), "en-US": edNameEn.trim() || edNameZh.trim() },
        description: { "zh-CN": edDescZh.trim(), "en-US": edDescZh.trim() },
        layer: edLayer,
        traits: edTraits.split(",").map((s) => s.trim()).filter(Boolean),
      });
      setEditOpen(false);
      setBanner({ ok: true, msg: isZh ? "✅ CI 类元信息已保存并同步至所有子类与表单。" : "Class updated." });
      refreshCMDB();
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Update class failed" });
    }
  };

  const handleAddAttribute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !activeClass || !attrName.trim()) return;
    const nextAttrs: CMDBClassAttributeInput[] = [
      ...(activeClass.attributes ?? []),
      {
        name: attrName.trim().replace(/\s+/g, "_"),
        type: attrType,
        label: { "zh-CN": attrLabelZh.trim() || attrName.trim(), "en-US": attrLabelEn.trim() || attrLabelZh.trim() || attrName.trim() },
        required: attrRequired,
      },
    ];
    try {
      await updateCmdbClass(accessToken, activeClass.id, { attributes: nextAttrs });
      setAddAttrOpen(false);
      setAttrName("");
      setAttrLabelZh("");
      setAttrLabelEn("");
      setAttrType("string");
      setAttrRequired(false);
      setBanner({
        ok: true,
        msg: isZh
          ? `✅ 已为「${activeClass.displayName["zh-CN"]}」新增属性，该类及其子类的 CI 详情页、新建页已自动更新！`
          : "Attribute added and propagated to CI forms & detail views!",
      });
      refreshCMDB();
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Add attribute failed" });
    }
  };

  const handleRemoveOwnAttribute = async (nameToRemove: string) => {
    if (!accessToken || !activeClass) return;
    const nextAttrs = (activeClass.attributes ?? []).filter((a) => a.name !== nameToRemove);
    await updateCmdbClass(accessToken, activeClass.id, { attributes: nextAttrs });
    setBanner({ ok: true, msg: isZh ? `🗑️ 已从本类移除属性 ${nameToRemove}` : `Removed attribute ${nameToRemove}` });
    refreshCMDB();
  };

  const handleDeleteClass = async () => {
    if (!accessToken || !activeClass) return;
    try {
      await deleteCmdbClass(accessToken, activeClass.id);
      setSelectedClassId(0);
      setBanner({ ok: true, msg: isZh ? `🗑️ 已删除 CI 类 ${activeClass.classKey}` : `Deleted class ${activeClass.classKey}` });
      refreshCMDB();
    } catch (err) {
      let msg = err instanceof Error ? err.message : "Delete failed";
      try {
        const parsed = JSON.parse(msg) as { detail?: string };
        if (parsed.detail) msg = parsed.detail;
      } catch {
        // plain string
      }
      setBanner({ ok: false, msg });
    }
  };

  // Compute own vs inherited attributes for activeClass
  const ownAttrNames = new Set((activeClass?.attributes ?? []).map((a) => a.name));
  const inheritedOnlyAttrs = (activeClass?.inheritedAttributes ?? []).filter((a) => !ownAttrNames.has(a.name));
  const allDisplayAttrs = [
    ...(activeClass?.attributes ?? []).map((a) => ({ ...a, origin: `cmdb.core:${activeClass?.classKey}`, isOwn: true })),
    ...inheritedOnlyAttrs.map((a) => ({ ...a, origin: isZh ? "继承自父类" : "Inherited", isOwn: false })),
  ].filter((a) => {
    const q = attrFilter.trim().toLowerCase();
    if (!q) return true;
    return `${a.name} ${a.label["zh-CN"]} ${a.label["en-US"]} ${a.type}`.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-4">
      {/* Header Strip (OpsPlatform Native CMDB Class Manager — zero BMC naming!) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3.5 shadow-xs ring-1 ring-slate-900/[0.06]">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Database className="h-4 w-4 text-teal-600" />
            <span>{isZh ? "CMDB 管理后台 · 类管理器 (Class Manager)" : "CMDB Administration · Class Manager"}</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isZh
              ? "面向对象配置模型治理（cmdb.core）：管理 CI 继承类树与动态属性；新增 CI 类或属性后，CMDB 配置树、新建 CI 向导与详情页自动生效"
              : "Manage OpsPlatform OO-CMDB class hierarchy & custom attributes; all changes immediately update CMDB console, create wizard & CI detail."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setNewParentPath(activeClass?.classPath ?? "/BaseElement/");
              setNewLayer(activeClass?.layer ?? "INFRASTRUCTURE");
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isZh ? "创建 CI 子类" : "Create Subclass"}</span>
          </button>
          <button
            type="button"
            onClick={refreshCMDB}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{isZh ? "刷新" : "Refresh"}</span>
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
          <button type="button" onClick={() => setBanner(null)} className="cursor-pointer"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {/* Main 12-Col Class Manager Layout (Matches Screenshot 3) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {/* LEFT PANE: Class Hierarchy Tree */}
        <FormlessCard className="lg:col-span-4 p-4 space-y-3" title={isZh ? `CI 类继承树 (${classes.length})` : `Class Tree (${classes.length})`}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              placeholder={isZh ? "按类名称或编码过滤..." : "Filter by class name..."}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="max-h-[560px] overflow-y-auto space-y-0.5 pr-1">
            {classFilter.trim()
              ? flatFilteredClasses.map((cls) => (
                  <div
                    key={cls.id}
                    onClick={() => setSelectedClassId(cls.id)}
                    className={`flex items-center gap-2 rounded-xl px-3 py-2 text-xs cursor-pointer ${
                      activeClass?.id === cls.id ? "bg-indigo-50 text-indigo-800 font-bold ring-1 ring-indigo-200" : "text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    <CmdbClassIcon iconKey={cls.iconKey} className="h-4 w-4 text-teal-600" />
                    <span className="truncate flex-1"><BilingualText value={cls.displayName} locale={locale} /></span>
                    <span className="font-mono text-[10px] text-slate-400">{cls.classKey}</span>
                  </div>
                ))
              : renderTreeNodes("", 0)}
          </div>
        </FormlessCard>

        {/* RIGHT PANE: Selected Class Detail + Attributes Table */}
        <div className="lg:col-span-8">
          {activeClass ? (
            <FormlessCard className="p-6 space-y-5">
              {/* Top Class Identity + Actions */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-4">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 ring-1 ring-teal-200">
                    <CmdbClassIcon iconKey={activeClass.iconKey} className="h-7 w-7" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900">
                        <BilingualText value={activeClass.displayName} locale={locale} />
                      </h3>
                      <code className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-indigo-700">
                        cmdb.core:{activeClass.classKey}
                      </code>
                      {activeClass.isAbstract && <StatusBadge tone="neutral">抽象基类 (Abstract)</StatusBadge>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>命名空间: <strong className="font-mono text-slate-700">cmdb.core</strong></span>
                      <span>·</span>
                      <span>物化路径: <code className="font-mono text-slate-700">{activeClass.classPath}</code></span>
                      <span>·</span>
                      <span>架构层: <strong className="text-slate-700">{activeClass.layer}</strong></span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setEdNameZh(activeClass.displayName["zh-CN"]);
                      setEdNameEn(activeClass.displayName["en-US"]);
                      setEdDescZh(activeClass.description["zh-CN"]);
                      setEdLayer(activeClass.layer);
                      setEdTraits((activeClass.traits ?? []).join(", "));
                      setEditOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>编辑</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewParentPath(activeClass.classPath);
                      setNewLayer(activeClass.layer);
                      setCreateOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-50 px-3 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>添加子类</span>
                  </button>
                  {activeClass.classPath !== "/BaseElement/" && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteClass()}
                      className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>删除</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Description & Model Metadata */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-xl bg-slate-50/90 p-3.5 text-xs ring-1 ring-slate-200/70">
                <div className="sm:col-span-3">
                  <span className="text-slate-400">类描述：</span>
                  <span className="text-slate-700"><BilingualText value={activeClass.description} locale={locale} /></span>
                </div>
                <div>
                  <span className="text-slate-400">数据模型：</span>
                  <span className="font-mono font-semibold text-slate-800">OpsPlatform Common Data Model</span>
                </div>
                <div>
                  <span className="text-slate-400">混入特征 (Traits)：</span>
                  <span className="font-mono text-indigo-700">{(activeClass.inheritedTraits ?? []).join(", ") || "—"}</span>
                </div>
                <div>
                  <span className="text-slate-400">总属性数：</span>
                  <span className="font-mono font-bold text-slate-900">
                    {(activeClass.inheritedAttributes ?? []).length}（本类 {(activeClass.attributes ?? []).length}）
                  </span>
                </div>
              </div>

              {/* Sub-tabs: Attributes | Icon & Traits | Relations */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
                  <div className="flex items-center gap-1 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => setDetailTab("attributes")}
                      className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2 cursor-pointer ${
                        detailTab === "attributes" ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500"
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      <span>属性 ({allDisplayAttrs.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab("icon_traits")}
                      className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2 cursor-pointer ${
                        detailTab === "icon_traits" ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500"
                      }`}
                    >
                      <Palette className="h-3.5 w-3.5" />
                      <span>图标与显示</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDetailTab("relations")}
                      className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2 cursor-pointer ${
                        detailTab === "relations" ? "border-indigo-600 text-indigo-700" : "border-transparent text-slate-500"
                      }`}
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      <span>关系约束 ({relClasses.length})</span>
                    </button>
                  </div>

                  {detailTab === "attributes" && (
                    <div className="flex items-center gap-2 pb-1.5">
                      <input
                        value={attrFilter}
                        onChange={(e) => setAttrFilter(e.target.value)}
                        placeholder="按属性名称筛选..."
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => setAddAttrOpen(true)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>添加属性</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* TAB 1: ATTRIBUTES TABLE (Matches Screenshot 3!) */}
                {detailTab === "attributes" && (
                  <div className="overflow-hidden rounded-xl ring-1 ring-slate-200/80 text-xs">
                    <table className="w-full table-fixed divide-y divide-slate-200 text-left">
                      <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <tr>
                          <th className="px-4 py-2.5">属性键名 (Field Key)</th>
                          <th className="px-3 py-2.5">中文名称</th>
                          <th className="px-3 py-2.5">来源 / 命名空间</th>
                          <th className="px-3 py-2.5">类型</th>
                          <th className="px-3 py-2.5">录入模式</th>
                          <th className="px-3 py-2.5 text-right">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {allDisplayAttrs.map((a) => (
                          <tr key={`${a.origin}-${a.name}`} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5 font-mono font-semibold text-indigo-700">{a.name}</td>
                            <td className="px-3 py-2.5 font-medium text-slate-900">
                              <BilingualText value={a.label} locale={locale} />
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[11px] text-slate-500">{a.origin}</td>
                            <td className="px-3 py-2.5 uppercase font-mono text-[11px] text-slate-700">{a.type}</td>
                            <td className="px-3 py-2.5">
                              <StatusBadge tone={a.required ? "warn" : "neutral"}>
                                {a.required ? "REQUIRED" : "OPTIONAL"}
                              </StatusBadge>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {a.isOwn ? (
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveOwnAttribute(a.name)}
                                  className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                                  title="删除本类属性"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-400">父类继承</span>
                              )}
                            </td>
                          </tr>
                        ))}
                        {allDisplayAttrs.length === 0 && (
                          <tr>
                            <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                              暂无自定义属性，点击右上角「+ 添加属性」后将自动同步至该类的 CI 详情页与新建向导。
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* TAB 2: ICON PICKER */}
                {detailTab === "icon_traits" && (
                  <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6 text-xs">
                    {CMDB_ICON_OPTIONS.map((opt) => {
                      const active = activeClass.iconKey === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={async () => {
                            await updateCmdbClassIcon(accessToken!, activeClass.id, opt.key);
                            setBanner({ ok: true, msg: `✅ 已更新类图标为 ${opt.label["zh-CN"]}` });
                            refreshCMDB();
                          }}
                          className={`flex flex-col items-center gap-1.5 rounded-xl p-3 transition cursor-pointer ring-1 ${
                            active ? "bg-indigo-50 text-indigo-700 ring-2 ring-indigo-500 font-bold" : "bg-slate-50 text-slate-700 ring-slate-200 hover:bg-white"
                          }`}
                        >
                          <CmdbClassIcon iconKey={opt.key} className="h-5 w-5" />
                          <span className="text-[11px]">{isZh ? opt.label["zh-CN"] : opt.label["en-US"]}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* TAB 3: RELATIONSHIPS */}
                {detailTab === "relations" && (
                  <div className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200 text-xs">
                    {relClasses.map((rc) => (
                      <div key={rc.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-white">
                        <div>
                          <span className="font-bold text-slate-900"><BilingualText value={rc.displayName} locale={locale} /></span>
                          <code className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700">{rc.relKey}</code>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {rc.sourceClassPath} → {rc.targetClassPath} · 基数 {rc.cardinality} · 故障传播 {rc.faultPropagation}
                          </div>
                        </div>
                        <StatusBadge tone="info">权重 {rc.impactWeight}</StatusBadge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </FormlessCard>
          ) : (
            <FormlessCard className="p-10 text-center text-xs text-slate-400">请选择左侧 CI 类查看详情</FormlessCard>
          )}
        </div>
      </div>

      {/* MODAL: CREATE SUBCLASS */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleCreateSubclass} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">创建新 CI 类（自动继承父类属性）</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="cursor-pointer"><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <label className="block">
              <span className="font-semibold text-slate-700">继承父类 (Parent Class)</span>
              <select value={newParentPath} onChange={(e) => setNewParentPath(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono">
                {classes.map((c) => (
                  <option key={c.id} value={c.classPath}>
                    {c.displayName[locale]} ({c.classPath})
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-700">类编码 (ClassKey) *</span>
                <input required value={newClassKey} onChange={(e) => setNewClassKey(e.target.value)} placeholder="如：LoadBalancer / K8sCluster" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">架构层级</span>
                <select value={newLayer} onChange={(e) => setNewLayer(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2">
                  {LAYERS.map((l) => <option key={l.value} value={l.value}>{l.zh}</option>)}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-700">中文显示名称 *</span>
                <input required value={newNameZh} onChange={(e) => setNewNameZh(e.target.value)} placeholder="如：负载均衡器" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">英文名称</span>
                <input value={newNameEn} onChange={(e) => setNewNameEn(e.target.value)} placeholder="Load Balancer" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
            </div>
            <label className="block">
              <span className="font-semibold text-slate-700">描述</span>
              <input value={newDescZh} onChange={(e) => setNewDescZh(e.target.value)} placeholder="描述该 CI 类的用途与管理边界..." className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-700">类图标</span>
                <select value={newIconKey} onChange={(e) => setNewIconKey(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2">
                  {CMDB_ICON_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label["zh-CN"]} ({o.key})</option>)}
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">混入特征 (逗号分隔)</span>
                <input value={newTraits} onChange={(e) => setNewTraits(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
              </label>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={newIsAbstract} onChange={(e) => setNewIsAbstract(e.target.checked)} />
              <span className="text-slate-700">抽象基类（仅用于继承，不直接实例化 CI）</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-700 cursor-pointer">取消</button>
              <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                <Save className="h-3.5 w-3.5" />
                <span>创建并生效</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: EDIT CLASS */}
      {editOpen && activeClass && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleSaveClassMeta} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">编辑类元信息 ({activeClass.classKey})</h3>
              <button type="button" onClick={() => setEditOpen(false)} className="cursor-pointer"><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <label className="block">
              <span className="font-semibold text-slate-700">中文名称 *</span>
              <input required value={edNameZh} onChange={(e) => setEdNameZh(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">英文名称</span>
              <input value={edNameEn} onChange={(e) => setEdNameEn(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">描述</span>
              <textarea rows={2} value={edDescZh} onChange={(e) => setEdDescZh(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 p-2" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">架构层级</span>
              <select value={edLayer} onChange={(e) => setEdLayer(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2">
                {LAYERS.map((l) => <option key={l.value} value={l.value}>{l.zh}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">混入特征 (Traits)</span>
              <input value={edTraits} onChange={(e) => setEdTraits(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditOpen(false)} className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-700 cursor-pointer">取消</button>
              <button type="submit" className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white cursor-pointer">保存修改</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ADD ATTRIBUTE TO CLASS */}
      {addAttrOpen && activeClass && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleAddAttribute} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-3.5 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">为「{activeClass.displayName[locale]}」新增属性</h3>
              <button type="button" onClick={() => setAddAttrOpen(false)} className="cursor-pointer"><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <label className="block">
              <span className="font-semibold text-slate-700">属性键名 (英文标识) *</span>
              <input required value={attrName} onChange={(e) => setAttrName(e.target.value)} placeholder="如：vip_address / rack_no / os_version" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-700">中文显示标签 *</span>
                <input required value={attrLabelZh} onChange={(e) => setAttrLabelZh(e.target.value)} placeholder="如：机柜编号" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">英文显示标签</span>
                <input value={attrLabelEn} onChange={(e) => setAttrLabelEn(e.target.value)} placeholder="Rack Number" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
            </div>
            <label className="block">
              <span className="font-semibold text-slate-700">字段类型</span>
              <select value={attrType} onChange={(e) => setAttrType(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2">
                {ATTR_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={attrRequired} onChange={(e) => setAttrRequired(e.target.checked)} />
              <span className="text-slate-700">设为必填属性 (REQUIRED)</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setAddAttrOpen(false)} className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-700 cursor-pointer">取消</button>
              <button type="submit" className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white cursor-pointer">添加并自动同步表单</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
