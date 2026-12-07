import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  ExternalLink,
  GitBranch,
  Megaphone,
  Palette,
  Plus,
  Save,
  Search,
  Settings2,
  Trash2,
} from "lucide-react";
import { BilingualText, FormlessCard } from "@opsplatform/formless-ui";
import {
  createAdminCatalogItem,
  deleteAdminCatalogItem,
  fetchAdminCatalogItems,
  fetchWorkflowDefinitions,
  updateAdminCatalogItem,
  type CatalogItemDTO,
  type CatalogQuestionSpecDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { CATALOG_ICON_OPTIONS, CatalogIcon } from "./catalogIcons";
import { PortalAppearanceAdminTab } from "./PortalAppearanceAdminTab";
import { PortalAnnouncementsAdminTab } from "./PortalAnnouncementsAdminTab";

const ALL_ROLE_CODES = ["REQUESTER", "OPS_ENGINEER", "SITE_AUDITOR", "TENANT_ADMIN", "SUPER_ADMIN"] as const;

export function CatalogAdminPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, setActiveSection } = useShellStore();
  const isZh = locale === "zh-CN";

  const isAdmin = Boolean(
    profile?.bindings?.some((b) => b.roleCode === "TENANT_ADMIN" || b.roleCode === "SUPER_ADMIN"),
  );
  const [adminTab, setAdminTab] = useState<"catalog" | "portal_style" | "announcements">("catalog");
  const [catalogSearch, setCatalogSearch] = useState("");

  const itemsQuery = useQuery({
    queryKey: ["admin-catalog-items", accessToken],
    queryFn: () => fetchAdminCatalogItems(accessToken!),
    enabled: Boolean(accessToken) && isAdmin,
  });

  const wfDefsQuery = useQuery({
    queryKey: ["workflow-definitions", accessToken],
    queryFn: () => fetchWorkflowDefinitions(accessToken!),
    enabled: Boolean(accessToken) && isAdmin,
    refetchOnMount: "always",
  });

  const items = itemsQuery.data?.data.items ?? [];
  const filteredItems = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return items;
    return items.filter((it) => {
      const statusText = it.enabled ? "启用 enabled active" : "停用 disabled";
      return `${it.name["zh-CN"]} ${it.name["en-US"]} ${it.description["zh-CN"]} ${it.description["en-US"]} ${it.category} ${it.sectionGroup} ${it.workflowKey} ${statusText}`
        .toLowerCase()
        .includes(q);
    });
  }, [items, catalogSearch]);
  const wfKeys = Array.from(new Set((wfDefsQuery.data?.data.definitions ?? []).map((d) => d.defKey)));

  const [editingId, setEditingId] = useState<string | "NEW" | null>(null);
  const [nameZh, setNameZh] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [descZh, setDescZh] = useState("");
  const [descEn, setDescEn] = useState("");
  const [category, setCategory] = useState("IT_SUPPORT");
  const [sectionGroup, setSectionGroup] = useState<"QUICK_ACTION" | "FAVORITE" | "TRENDING" | "ASSET" | "INFRA">("FAVORITE");
  const [iconKey, setIconKey] = useState("laptop");
  const [workflowKey, setWorkflowKey] = useState("itsm.access_provisioning");
  const [triggerTargetType, setTriggerTargetType] = useState<"WORKFLOW_ONLY" | "WORKFLOW_AND_INCIDENT" | "SUB_WORKFLOW">("WORKFLOW_ONLY");
  const [defaultPriority, setDefaultPriority] = useState<"P1" | "P2" | "P3" | "P4">("P3");
  const [slaPolicyCode, setSlaPolicyCode] = useState("SLA_STANDARD");
  const [visibilityScope, setVisibilityScope] = useState<"ALL_USERS" | "END_USERS_ONLY" | "IT_ONLY" | "SPECIFIC_ROLES">("ALL_USERS");
  const [visibleRoles, setVisibleRoles] = useState<string[]>(["REQUESTER", "OPS_ENGINEER", "TENANT_ADMIN", "SUPER_ADMIN"]);
  const [enabled, setEnabled] = useState(true);
  const [questions, setQuestions] = useState<CatalogQuestionSpecDTO[]>([]);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const loadIntoEditor = (it: CatalogItemDTO) => {
    setEditingId(it.id);
    setNameZh(it.name["zh-CN"]);
    setNameEn(it.name["en-US"]);
    setDescZh(it.description["zh-CN"]);
    setDescEn(it.description["en-US"]);
    setCategory(it.category);
    setSectionGroup(it.sectionGroup);
    setIconKey(it.iconKey);
    setWorkflowKey(it.workflowKey || "itsm.access_provisioning");
    setTriggerTargetType(it.triggerTargetType);
    setDefaultPriority(it.defaultPriority);
    setSlaPolicyCode(it.slaPolicyCode || "SLA_STANDARD");
    setVisibilityScope(it.visibilityScope);
    setVisibleRoles(it.visibleRoles?.length ? it.visibleRoles : ["REQUESTER", "TENANT_ADMIN"]);
    setEnabled(it.enabled);
    setQuestions(it.questions ?? []);
    setBanner(null);
  };

  useEffect(() => {
    if (editingId === null && items.length > 0) {
      loadIntoEditor(items[0]);
    }
  }, [items, editingId]);

  const startNewItem = () => {
    setEditingId("NEW");
    setNameZh("");
    setNameEn("");
    setDescZh("");
    setDescEn("");
    setCategory("SOFTWARE");
    setSectionGroup("FAVORITE");
    setIconKey("package");
    setWorkflowKey(wfKeys[0] || "itsm.access_provisioning");
    setTriggerTargetType("WORKFLOW_ONLY");
    setDefaultPriority("P3");
    setSlaPolicyCode("SLA_STANDARD");
    setVisibilityScope("ALL_USERS");
    setVisibleRoles(["REQUESTER", "OPS_ENGINEER", "TENANT_ADMIN", "SUPER_ADMIN"]);
    setEnabled(true);
    setQuestions([
      {
        key: "summary",
        type: "text",
        label: { "zh-CN": "申请摘要", "en-US": "Request Summary" },
        required: true,
      },
      {
        key: "business_notes",
        type: "richtext",
        label: { "zh-CN": "详细需求说明（富文本）", "en-US": "Detailed Notes (Rich Text)" },
        required: false,
      },
    ]);
    setBanner(null);
  };

  const addQuestion = (type: CatalogQuestionSpecDTO["type"]) => {
    const idx = questions.length + 1;
    const base: CatalogQuestionSpecDTO = {
      key: `field_${idx}`,
      type,
      label: {
        "zh-CN": type === "richtext" ? `富文本详情 ${idx}` : `自定义字段 ${idx}`,
        "en-US": type === "richtext" ? `Rich Text Field ${idx}` : `Custom Field ${idx}`,
      },
      required: false,
      options:
        type === "select"
          ? [
              { value: "OPT_A", label: { "zh-CN": "选项 A", "en-US": "Option A" } },
              { value: "OPT_B", label: { "zh-CN": "选项 B", "en-US": "Option B" } },
            ]
          : undefined,
    };
    setQuestions((prev) => [...prev, base]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !nameZh.trim()) return;
    setSaving(true);
    setBanner(null);
    const payload = {
      name: { "zh-CN": nameZh.trim(), "en-US": nameEn.trim() || nameZh.trim() },
      description: { "zh-CN": descZh.trim() || nameZh.trim(), "en-US": descEn.trim() || descZh.trim() || nameZh.trim() },
      category,
      sectionGroup,
      iconKey,
      workflowKey,
      triggerTargetType,
      defaultPriority,
      slaPolicyCode,
      visibilityScope,
      visibleRoles,
      spawnIncident: triggerTargetType === "WORKFLOW_AND_INCIDENT",
      enabled,
      questions,
    };
    try {
      if (editingId === "NEW") {
        const res = await createAdminCatalogItem(accessToken, payload);
        setEditingId(res.data.item.id);
        setBanner(isZh ? "已成功创建新的服务目录项并立即同步至最终用户门户！" : "Catalog item created and published!");
      } else if (editingId) {
        await updateAdminCatalogItem(accessToken, editingId, payload);
        setBanner(isZh ? "服务目录配置已保存生效（最终用户门户可见性与字段已同步更新）！" : "Catalog item saved!");
      }
      void queryClient.invalidateQueries({ queryKey: ["admin-catalog-items"] });
      void queryClient.invalidateQueries({ queryKey: ["dwp-catalog-items"] });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!accessToken || !editingId || editingId === "NEW") return;
    await deleteAdminCatalogItem(accessToken, editingId);
    setEditingId(null);
    setBanner(isZh ? "已删除选定服务目录项。" : "Catalog item deleted.");
    void queryClient.invalidateQueries({ queryKey: ["admin-catalog-items"] });
    void queryClient.invalidateQueries({ queryKey: ["dwp-catalog-items"] });
  };

  if (!isAdmin) {
    return (
      <FormlessCard className="p-8 text-center text-xs text-slate-600 space-y-2">
        <Settings2 className="mx-auto h-8 w-8 text-slate-400" />
        <div className="text-sm font-bold text-slate-900">
          {isZh ? "服务目录后台配置仅限系统管理员访问" : "Catalog Administration requires Admin Role"}
        </div>
        <p>{isZh ? "请切换至 admin 或 superadmin 账号配置服务目录、字段、工作流与用户可见性。" : "Switch to admin or superadmin to manage catalog items."}</p>
      </FormlessCard>
    );
  }

  return (
    <div className="space-y-4">
      {/* 3-Tab Admin Configuration Bar: Service Catalog | Portal Style & Banners | Scheduled Announcements */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3 shadow-xs ring-1 ring-slate-900/[0.06]">
        <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 text-xs font-semibold gap-1">
          <button
            type="button"
            onClick={() => setAdminTab("catalog")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              adminTab === "catalog" ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>{isZh ? "服务目录项配置" : "Catalog Items"}</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminTab("portal_style")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              adminTab === "portal_style" ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Palette className="h-3.5 w-3.5" />
            <span>{isZh ? "门户风格与横幅定制" : "Portal Style & Banners"}</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminTab("announcements")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              adminTab === "announcements" ? "bg-amber-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Megaphone className="h-3.5 w-3.5" />
            <span>{isZh ? "门户公告与日期排期" : "Scheduled Announcements"}</span>
          </button>
        </div>

        <a
          href="#/portal"
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0c233c] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{isZh ? "预览最终用户门户" : "Preview End-User Portal"}</span>
        </a>
      </div>

      {adminTab === "portal_style" && <PortalAppearanceAdminTab />}
      {adminTab === "announcements" && <PortalAnnouncementsAdminTab />}

      {adminTab === "catalog" && (
        <div className="space-y-4">
          {banner && (
            <div className="flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>{banner}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {/* Left 4 cols: Catalog Items List */}
        <FormlessCard
          className="lg:col-span-4 p-4 space-y-3"
          title={isZh ? `服务目录列表 (${filteredItems.length}/${items.length})` : `Catalog Items (${filteredItems.length}/${items.length})`}
          headerRight={
            <button
              type="button"
              onClick={startNewItem}
              className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? "新建目录" : "New Item"}</span>
            </button>
          }
        >
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder={isZh ? "搜索目录名称、分类、状态或工作流..." : "Search catalog name, category, status..."}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div className="space-y-2 max-h-[640px] overflow-y-auto pr-1">
            {filteredItems.map((it) => {
              const active = editingId === it.id;
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => loadIntoEditor(it)}
                  className={`flex w-full items-center gap-3 rounded-xl p-3 text-left transition ring-1 cursor-pointer ${
                    active ? "bg-indigo-50/80 ring-indigo-500" : "bg-slate-50/70 ring-slate-200/70 hover:bg-white"
                  }`}
                >
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-indigo-700 ring-1 ring-slate-200">
                    <CatalogIcon iconKey={it.iconKey} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="truncate text-xs font-bold text-slate-900">
                        <BilingualText value={it.name} locale={locale} />
                      </span>
                      {it.enabled ? (
                        <Eye className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                      <span className="rounded bg-white px-1.5 py-0.5 font-mono text-slate-600 ring-1 ring-slate-200">
                        {it.sectionGroup}
                      </span>
                      <span className="rounded bg-indigo-100/70 px-1.5 py-0.5 font-mono text-indigo-700">
                        {it.visibilityScope}
                      </span>
                      <span className="text-slate-400">{it.questions.length} 字段</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </FormlessCard>

        {/* Right 8 cols: Full Visual Configurator */}
        <form onSubmit={handleSave} className="lg:col-span-8 rounded-2xl bg-white p-5 shadow-xs ring-1 ring-slate-900/[0.06] space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {editingId === "NEW"
                  ? isZh ? "新建服务目录项配置" : "Create New Service Catalog Item"
                  : isZh ? "服务目录项配置（名称 / 分类 / 图标 / 可见性 / 工作流 / 富文本字段）" : "Configure Service Catalog Item"}
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {isZh ? "保存后立即同步至「最终用户自助服务门户」与「IT 工程师服务请求工作台」" : "Changes publish immediately to the End-User DWP Portal"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {editingId && editingId !== "NEW" && (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{isZh ? "删除" : "Delete"}</span>
                </button>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? (isZh ? "保存中..." : "Saving...") : (isZh ? "保存并生效" : "Save Changes")}</span>
              </button>
            </div>
          </div>

          {/* 1. Basic Bilingual Name & Description */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="font-semibold text-slate-700">{isZh ? "目录中文名称 *" : "Name (zh-CN) *"}</span>
              <input
                required
                value={nameZh}
                onChange={(e) => setNameZh(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">{isZh ? "目录英文名称" : "Name (en-US)"}</span>
              <input
                value={nameEn}
                onChange={(e) => setNameEn(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="font-semibold text-slate-700">{isZh ? "服务描述说明" : "Description (zh-CN)"}</span>
              <input
                value={descZh}
                onChange={(e) => setDescZh(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
          </div>

          {/* 2. Category, Shelf Section, Icon Picker */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="font-semibold text-slate-700">{isZh ? "服务分类" : "Category"}</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <option value="IT_SUPPORT">{isZh ? "IT 综合支持 (IT_SUPPORT)" : "IT Support"}</option>
                <option value="ACCESS">{isZh ? "账号与权限 (ACCESS)" : "Access & IAM"}</option>
                <option value="SOFTWARE">{isZh ? "软件安装授权 (SOFTWARE)" : "Software"}</option>
                <option value="ASSET">{isZh ? "IT 资产借用申领 (ASSET)" : "IT Asset"}</option>
                <option value="DATABASE">{isZh ? "数据库服务 (DATABASE)" : "Database"}</option>
                <option value="NETWORK">{isZh ? "网络与安全 (NETWORK)" : "Network"}</option>
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">{isZh ? "最终用户门户展示区块" : "DWP Portal Shelf"}</span>
              <select
                value={sectionGroup}
                onChange={(e) => setSectionGroup(e.target.value as typeof sectionGroup)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <option value="QUICK_ACTION">{isZh ? "顶部深蓝快捷入口 (QUICK_ACTION)" : "Hero Quick Action"}</option>
                <option value="FAVORITE">{isZh ? "常用 IT 服务请求 (FAVORITE)" : "Favorite IT Requests"}</option>
                <option value="TRENDING">{isZh ? "热门趋势服务 (TRENDING)" : "Top Trending IT Requests"}</option>
                <option value="ASSET">{isZh ? "IT 资产借用与申领 (ASSET)" : "Loan / Order IT Asset"}</option>
                <option value="INFRA">{isZh ? "更多服务 (INFRA)" : "More Services"}</option>
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">{isZh ? "默认优先级 & SLA" : "Default Priority"}</span>
              <select
                value={defaultPriority}
                onChange={(e) => setDefaultPriority(e.target.value as typeof defaultPriority)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <option value="P1">P1 (2h SLA)</option>
                <option value="P2">P2 (4h SLA)</option>
                <option value="P3">P3 (8h SLA)</option>
                <option value="P4">P4 (Standard)</option>
              </select>
            </label>
          </div>

          {/* Visual 12-Icon Picker */}
          <div>
            <div className="mb-1.5 font-semibold text-slate-700">{isZh ? "显示图标选择" : "Display Icon"}</div>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {CATALOG_ICON_OPTIONS.map((ic) => (
                <button
                  key={ic.key}
                  type="button"
                  onClick={() => setIconKey(ic.key)}
                  className={`flex flex-col items-center gap-1 rounded-xl p-2 text-[10px] ring-1 transition cursor-pointer ${
                    iconKey === ic.key
                      ? "bg-indigo-600 text-white ring-indigo-600 shadow-xs"
                      : "bg-slate-50 text-slate-700 ring-slate-200 hover:bg-indigo-50"
                  }`}
                >
                  <CatalogIcon iconKey={ic.key} className="h-4 w-4" />
                  <span className="truncate max-w-full">{isZh ? ic.labelZh : ic.labelEn}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 3. Workflow Binding & Trigger Mode + Visibility */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">{isZh ? "绑定工作流与联动触发" : "Workflow & Trigger Binding"}</span>
                <button
                  type="button"
                  onClick={() => setActiveSection("workflow")}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                >
                  <GitBranch className="h-3 w-3" />
                  <span>{isZh ? "设计节点流程" : "Open Designer"}</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </div>
              <select
                value={workflowKey}
                onChange={(e) => setWorkflowKey(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono"
              >
                {wfKeys.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <select
                value={triggerTargetType}
                onChange={(e) => setTriggerTargetType(e.target.value as typeof triggerTargetType)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="WORKFLOW_ONLY">{isZh ? "仅驱动主审批/履约流程 (WORKFLOW_ONLY)" : "Main Workflow Only"}</option>
                <option value="WORKFLOW_AND_INCIDENT">{isZh ? "同时触发生成 IT 关联事件单 (WORKFLOW_AND_INCIDENT)" : "Trigger Workflow + Linked Incident"}</option>
                <option value="SUB_WORKFLOW">{isZh ? "支持节点级联触发子流程 (SUB_WORKFLOW)" : "Cascade Trigger Sub-Workflow"}</option>
              </select>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-800">{isZh ? "对用户可见性控制" : "User Visibility Control"}</span>
                <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                  <span>{enabled ? (isZh ? "已上架启用" : "Enabled") : (isZh ? "已下架隐藏" : "Disabled")}</span>
                </label>
              </div>
              <select
                value={visibilityScope}
                onChange={(e) => setVisibilityScope(e.target.value as typeof visibilityScope)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
              >
                <option value="ALL_USERS">{isZh ? "所有用户可见（含最终用户门户）" : "Visible to All Users"}</option>
                <option value="END_USERS_ONLY">{isZh ? "仅最终用户可见 (END_USERS_ONLY)" : "End Users Only"}</option>
                <option value="IT_ONLY">{isZh ? "仅 IT 运维工程师内部可见（最终用户隐藏）" : "IT Staff Only (Hidden from End Users)"}</option>
                <option value="SPECIFIC_ROLES">{isZh ? "按角色精细勾选可见性" : "Specific Roles Only"}</option>
              </select>
              {visibilityScope === "SPECIFIC_ROLES" && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {ALL_ROLE_CODES.map((rc) => (
                    <label key={rc} className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[10px] ring-1 ring-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={visibleRoles.includes(rc)}
                        onChange={(e) =>
                          setVisibleRoles((prev) =>
                            e.target.checked ? [...prev, rc] : prev.filter((x) => x !== rc),
                          )
                        }
                      />
                      <span className="font-mono">{rc}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 4. Visual Dynamic Field Builder (including Rich Text!) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-900">
                {isZh ? `自定义表单字段配置 (${questions.length} 项 — 支持富文本)` : `Dynamic Questionnaire Fields (${questions.length})`}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["text", isZh ? "+ 单行文本" : "+ Text"],
                    ["richtext", isZh ? "+ 富文本字段" : "+ Rich Text"],
                    ["select", isZh ? "+ 下拉选择" : "+ Select"],
                    ["number", isZh ? "+ 数字" : "+ Number"],
                    ["ci_picker", isZh ? "+ CMDB CI" : "+ CMDB CI"],
                  ] as [CatalogQuestionSpecDTO["type"], string][]
                ).map(([ft, lbl]) => (
                  <button
                    key={ft}
                    type="button"
                    onClick={() => addQuestion(ft)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                      ft === "richtext"
                        ? "bg-indigo-600 text-white hover:bg-indigo-700"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              {questions.map((q, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-xl bg-slate-50/90 p-3 ring-1 ring-slate-200/80 sm:grid-cols-12 items-center"
                >
                  <input
                    value={q.key}
                    onChange={(e) =>
                      setQuestions((prev) => prev.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)))
                    }
                    className="sm:col-span-2 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px]"
                    placeholder="field_key"
                  />
                  <input
                    value={q.label["zh-CN"]}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((x, i) => (i === idx ? { ...x, label: { ...x.label, "zh-CN": e.target.value } } : x)),
                      )
                    }
                    className="sm:col-span-4 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                    placeholder="字段显示名"
                  />
                  <select
                    value={q.type}
                    onChange={(e) =>
                      setQuestions((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, type: e.target.value as CatalogQuestionSpecDTO["type"] } : x,
                        ),
                      )
                    }
                    className="sm:col-span-3 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium"
                  >
                    <option value="text">{isZh ? "单行文本 (text)" : "Text"}</option>
                    <option value="textarea">{isZh ? "多行文本 (textarea)" : "Textarea"}</option>
                    <option value="richtext">{isZh ? "富文本编辑器 (richtext)" : "Rich Text Editor"}</option>
                    <option value="select">{isZh ? "下拉单选 (select)" : "Select"}</option>
                    <option value="number">{isZh ? "数值 (number)" : "Number"}</option>
                    <option value="boolean">{isZh ? "勾选开关 (boolean)" : "Boolean"}</option>
                    <option value="ci_picker">{isZh ? "CMDB 配置项 (ci_picker)" : "CMDB CI Picker"}</option>
                  </select>
                  <label className="sm:col-span-2 inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={q.required}
                      onChange={(e) =>
                        setQuestions((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)),
                        )
                      }
                    />
                    <span>{isZh ? "必填" : "Req"}</span>
                  </label>
                  <div className="sm:col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </form>
      </div>
        </div>
      )}
    </div>
  );
}
