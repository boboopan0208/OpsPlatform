import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Building,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Globe2,
  MapPin,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createOrgCompany,
  createOrgRole,
  createOrgRoleBinding,
  createOrgSite,
  createOrgUnit,
  createOrgUser,
  createSupportGroup,
  deleteOrgCompany,
  deleteOrgRoleBinding,
  deleteOrgSite,
  deleteOrgUnit,
  deleteOrgUser,
  deleteSupportGroup,
  fetchOrgHierarchy,
  fetchRoleModuleMatrix,
  fetchWorkCalendars,
  saveRoleModuleMatrix,
  updateOrgUser,
  updateSupportGroup,
  updateUserPreferences,
  type EnterpriseUserDTO,
  type ModuleDescriptorDTO,
  type ModulePermDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { SearchableUserSelect } from "./SearchableUserSelect";

const TZ_PRESETS = [
  "",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "UTC",
];

type OrgSubTab = "companies" | "units" | "sites" | "groups" | "users" | "roles";

export function OrgTimezonePanel() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, setProfile } = useShellStore();
  const isZh = locale === "zh-CN";

  const [subTab, setSubTab] = useState<OrgSubTab>("companies");
  const [selectedTZ, setSelectedTZ] = useState(profile?.preferredTimezone ?? "");
  const [savingTZ, setSavingTZ] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  // Create Forms state
  const [compCode, setCompCode] = useState("");
  const [compNameZh, setCompNameZh] = useState("");
  const [compType, setCompType] = useState("SUBSIDIARY");
  const [compTz, setCompTz] = useState("Asia/Shanghai");

  const [siteCompId, setSiteCompId] = useState<number>(0);
  const [siteCode, setSiteCode] = useState("");
  const [siteNameZh, setSiteNameZh] = useState("");
  const [siteRegion, setSiteRegion] = useState("CN-SOUTH");
  const [siteGroup, setSiteGroup] = useState("Greater China");
  const [siteTz, setSiteTz] = useState("Asia/Shanghai");

  const [unitCompId, setUnitCompId] = useState<number>(0);
  const [unitParentId, setUnitParentId] = useState<number>(0);
  const [unitCode, setUnitCode] = useState("");
  const [unitNameZh, setUnitNameZh] = useState("");
  const [unitSiteId, setUnitSiteId] = useState<number>(0);

  const [sgOrgId, setSgOrgId] = useState<number>(0);
  const [sgCode, setSgCode] = useState("");
  const [sgNameZh, setSgNameZh] = useState("");
  const [sgSiteId, setSgSiteId] = useState<number>(0);
  const [sgSchedId, setSgSchedId] = useState<number>(0);

  const PASSWORD_MASK_SENTINEL = "__OPS_ENCRYPTED_SAVED__";
  const [uUsername, setUUsername] = useState("");
  const [uEmail, setUEmail] = useState("");
  const [uNameZh, setUNameZh] = useState("");
  const [uPassword, setUPassword] = useState("admin");
  const [uCompId, setUCompId] = useState<number>(0);
  const [uOrgId, setUOrgId] = useState<number>(0);
  const [uSiteId, setUSiteId] = useState<number>(0);
  const [uSgId, setUSgId] = useState<number>(0);
  const [uTitle, setUTitle] = useState("");
  const [uPhone, setUPhone] = useState("");
  const [uRoleCodes, setURoleCodes] = useState<string[]>(["OPS_ENGINEER"]);
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [userPage, setUserPage] = useState(1);
  const USERS_PER_PAGE = 5;

  const selectUserForEdit = (u: EnterpriseUserDTO) => {
    setEditingUserId(u.id);
    setUUsername(u.username);
    setUNameZh(u.displayName["zh-CN"] || u.displayName["en-US"] || u.username);
    setUEmail(u.email);
    setUPassword(u.hasPassword === false ? "" : PASSWORD_MASK_SENTINEL);
    setUCompId(u.companyId || org?.companies[0]?.id || 0);
    setUOrgId(u.orgUnitId || org?.orgUnits[0]?.id || 0);
    setUSiteId(u.siteId || org?.sites[0]?.id || 0);
    setUSgId(0);
    setUTitle(u.jobTitle || "");
    setUPhone(u.phone || "");
    const existingRoles = Array.from(new Set((u.roles ?? []).filter(Boolean)));
    setURoleCodes(existingRoles.length > 0 ? existingRoles : ["OPS_ENGINEER"]);
  };

  const resetUserFormToCreate = () => {
    setEditingUserId(null);
    setUUsername("");
    setUNameZh("");
    setUEmail("");
    setUPassword("admin");
    setUTitle("");
    setUPhone("");
    setUSgId(0);
    setURoleCodes(["OPS_ENGINEER"]);
  };

  const toggleUserRole = (code: string) => {
    setURoleCodes((prev) => {
      if (prev.includes(code)) {
        if (prev.length <= 1) return prev; // Keep at least 1 role assigned
        return prev.filter((r) => r !== code);
      }
      return [...prev, code];
    });
  };

  const [roleCode, setRoleCode] = useState("");
  const [roleNameZh, setRoleNameZh] = useState("");
  const [roleDescZh, setRoleDescZh] = useState("");
  const [newRolePerms, setNewRolePerms] = useState<Record<string, ModulePermDTO>>({
    incidents: { moduleKey: "incidents", canView: true, canCreate: false, canEdit: false },
    changes: { moduleKey: "changes", canView: true, canCreate: false, canEdit: false },
    cmdb: { moduleKey: "cmdb", canView: true, canCreate: false, canEdit: false },
  });

  const [bindUserId, setBindUserId] = useState<number>(0);
  const [bindRoleCode, setBindRoleCode] = useState("OPS_ENGINEER");
  const [bindScopeType, setBindScopeType] = useState("TENANT_ALL");
  const [bindScopeValue, setBindScopeValue] = useState("*");

  const orgQuery = useQuery({
    queryKey: ["org-hierarchy", accessToken],
    queryFn: () => fetchOrgHierarchy(accessToken!),
    enabled: Boolean(accessToken),
  });
  const calQuery = useQuery({
    queryKey: ["work-calendars", accessToken],
    queryFn: () => fetchWorkCalendars(accessToken!),
    enabled: Boolean(accessToken),
  });
  const matrixQuery = useQuery({
    queryKey: ["iam-module-matrix", accessToken],
    queryFn: () => fetchRoleModuleMatrix(accessToken!),
    enabled: Boolean(accessToken),
  });

  const org = orgQuery.data?.data;
  const schedules = calQuery.data?.data.schedules ?? [];
  const allModules: ModuleDescriptorDTO[] = matrixQuery.data?.data.matrix?.modules ?? [];

  const groupedNewRoleModules = useMemo(() => {
    const groups: { id: string; label: string; items: ModuleDescriptorDTO[] }[] = [];
    const map = new Map<string, { id: string; label: string; items: ModuleDescriptorDTO[] }>();
    for (const m of allModules) {
      const portalLabel =
        m.portal === "admin"
          ? isZh ? "系统管理" : "Admin"
          : m.portal === "end_user"
            ? isZh ? "最终用户门户" : "Portal"
            : isZh ? "运维工作台" : "Ops";
      const grpName = isZh ? m.groupZh : m.groupEn;
      const gid = `${m.portal}::${grpName}`;
      let g = map.get(gid);
      if (!g) {
        g = { id: gid, label: `${portalLabel} · ${grpName}`, items: [] };
        map.set(gid, g);
        groups.push(g);
      }
      g.items.push(m);
    }
    return groups;
  }, [allModules, isZh]);

  const toggleNewRoleCell = (moduleKey: string, field: "canView" | "canCreate" | "canEdit") => {
    setNewRolePerms((prev) => {
      const cur = prev[moduleKey] ?? { moduleKey, canView: false, canCreate: false, canEdit: false };
      const next = { ...cur, [field]: !cur[field] };
      if ((field === "canCreate" || field === "canEdit") && next[field]) {
        next.canView = true;
      }
      if (field === "canView" && !next.canView) {
        next.canCreate = false;
        next.canEdit = false;
      }
      return { ...prev, [moduleKey]: next };
    });
  };

  const applyNewRolePreset = (kind: "ALL_FULL" | "OPS_RW" | "ALL_VIEW" | "CLEAR") => {
    const next: Record<string, ModulePermDTO> = {};
    for (const m of allModules) {
      if (kind === "ALL_FULL") {
        next[m.key] = { moduleKey: m.key, canView: true, canCreate: true, canEdit: true };
      } else if (kind === "OPS_RW") {
        const isOps = m.portal === "ops" || m.portal === "end_user";
        next[m.key] = { moduleKey: m.key, canView: isOps, canCreate: isOps, canEdit: isOps };
      } else if (kind === "ALL_VIEW") {
        next[m.key] = { moduleKey: m.key, canView: true, canCreate: false, canEdit: false };
      } else {
        next[m.key] = { moduleKey: m.key, canView: false, canCreate: false, canEdit: false };
      }
    }
    setNewRolePerms(next);
  };

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["org-hierarchy"] });
    void queryClient.invalidateQueries({ queryKey: ["org-overview"] });
    void queryClient.invalidateQueries({ queryKey: ["work-calendars"] });
    void queryClient.invalidateQueries({ queryKey: ["incident-assignees"] });
    void queryClient.invalidateQueries({ queryKey: ["iam-module-matrix"] });
    void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
  };

  const handleSaveTZ = async (tzValue: string) => {
    if (!accessToken) return;
    setSavingTZ(true);
    try {
      const res = await updateUserPreferences(accessToken, tzValue, locale);
      setProfile(res.data.profile);
      setSelectedTZ(res.data.profile.preferredTimezone);
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
      setBanner({ ok: true, msg: isZh ? `个人时区偏好已更新为 ${tzValue || "自动回退站点/租户"}` : "Timezone updated" });
    } finally {
      setSavingTZ(false);
    }
  };

  const effectiveTZ = profile?.timezoneResolved.effectiveTimezone ?? "UTC";
  const nowDate = new Date();
  let formattedLocal = nowDate.toISOString();
  try {
    formattedLocal = new Intl.DateTimeFormat(locale, {
      timeZone: effectiveTZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZoneName: "short",
    }).format(nowDate);
  } catch {
    formattedLocal = nowDate.toISOString();
  }

  return (
    <div className="space-y-5">
      {/* Compact 3-Tier Timezone Fallback Bar */}
      <FormlessCard
        title={t("org.tzTesterTitle")}
        subtitle={
          isZh
            ? "企业级多层级基础架构（公司 → 组织 → 地点/时区 → 支持组/工作日历 → 人员 → 角色），横向赋能变更、事件、服务目录与 CMDB"
            : t("org.tzTesterSubtitle")
        }
        headerRight={
          <div className="flex items-center gap-2">
            {profile && (
              <StatusBadge tone="info">
                {effectiveTZ} ({profile.timezoneResolved.utcOffset})
              </StatusBadge>
            )}
            <button
              type="button"
              onClick={refreshAll}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>{isZh ? "刷新" : "Refresh"}</span>
            </button>
          </div>
        }
      >
        {profile && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-indigo-50/50 p-3.5 ring-1 ring-indigo-100 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-indigo-600" />
                <span className="text-slate-500">UTC:</span>
                <span className="font-mono font-semibold text-slate-900">{nowDate.toISOString().replace("T", " ").slice(0, 19)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Globe2 className="h-3.5 w-3.5 text-emerald-600" />
                <span className="text-slate-500">{isZh ? "当前展示:" : "Local:"}</span>
                <span className="font-mono font-semibold text-emerald-800">{formattedLocal}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedTZ}
                onChange={(e) => setSelectedTZ(e.target.value)}
                className="rounded-lg bg-white px-2.5 py-1.5 text-xs ring-1 ring-slate-200"
              >
                {TZ_PRESETS.map((tz) => (
                  <option key={tz || "empty"} value={tz}>
                    {tz === "" ? t("org.unsetPref") : tz}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={savingTZ}
                onClick={() => void handleSaveTZ(selectedTZ)}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-600 cursor-pointer disabled:opacity-50"
              >
                {t("org.savePref")}
              </button>
            </div>
          </div>
        )}
      </FormlessCard>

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

      {/* 6-Layer Enterprise Hierarchy Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-white p-2 shadow-xs ring-1 ring-slate-900/[0.06] text-xs font-semibold">
        {(
          [
            { key: "companies", label: isZh ? `公司 (${org?.companies.length ?? 0})` : "Companies", icon: <Building className="h-3.5 w-3.5" /> },
            { key: "units", label: isZh ? `组织架构 (${org?.orgUnits.length ?? 0})` : "Org Units", icon: <Building2 className="h-3.5 w-3.5" /> },
            { key: "sites", label: isZh ? `地点与时区 (${org?.sites.length ?? 0})` : "Sites & TZ", icon: <MapPin className="h-3.5 w-3.5" /> },
            { key: "groups", label: isZh ? `支持组 & 工作历 (${org?.supportGroups.length ?? 0})` : "Support Groups", icon: <Users className="h-3.5 w-3.5" /> },
            { key: "users", label: isZh ? `人员管理 (${org?.users.length ?? 0})` : "People", icon: <UserPlus className="h-3.5 w-3.5" /> },
            { key: "roles", label: isZh ? `角色与权限 (${org?.roles.length ?? 0})` : "Roles & Scope", icon: <Shield className="h-3.5 w-3.5" /> },
          ] as const
        ).map((tb) => (
          <button
            key={tb.key}
            type="button"
            onClick={() => setSubTab(tb.key)}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 transition cursor-pointer ${
              subTab === tb.key ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {tb.icon}
            <span>{tb.label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: COMPANIES */}
      {subTab === "companies" && org && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          <FormlessCard className="lg:col-span-7 p-5 space-y-2.5" title={isZh ? "企业公司列表（支撑变更/CMDB 归属公司）" : "Companies"}>
            {org.companies.map((c) => (
              <div key={c.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-xs ring-1 ring-slate-200/70">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900"><BilingualText value={c.name} locale={locale} /></span>
                    <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 ring-1 ring-slate-200">{c.code}</code>
                    <StatusBadge tone="info">{c.companyType}</StatusBadge>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">默认时区：{c.defaultTimezone} · 状态：{c.status}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteOrgCompany(accessToken!, c.id).then(refreshAll)}
                  className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </FormlessCard>

          <FormlessCard className="lg:col-span-5 p-5" title={isZh ? "新建公司" : "Create Company"}>
            <form
              className="space-y-3 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!accessToken || !compCode.trim() || !compNameZh.trim()) return;
                await createOrgCompany(accessToken, {
                  code: compCode.trim(),
                  name: { "zh-CN": compNameZh.trim(), "en-US": compNameZh.trim() },
                  companyType: compType,
                  defaultTimezone: compTz,
                });
                setCompCode("");
                setCompNameZh("");
                setBanner({ ok: true, msg: "✅ 公司创建成功，已同步至变更与 CMDB 公司选择器。" });
                refreshAll();
              }}
            >
              <label className="block">
                <span className="font-semibold text-slate-700">公司编码 *</span>
                <input required value={compCode} onChange={(e) => setCompCode(e.target.value)} placeholder="如：SUB_SZ" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">公司名称 *</span>
                <input required value={compNameZh} onChange={(e) => setCompNameZh(e.target.value)} placeholder="如：深圳云原生运维子公司" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">类型</span>
                  <select value={compType} onChange={(e) => setCompType(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2">
                    <option value="GROUP">集团总部 (GROUP)</option>
                    <option value="SUBSIDIARY">子公司 (SUBSIDIARY)</option>
                    <option value="CUSTOMER">客户公司 (CUSTOMER)</option>
                    <option value="VENDOR">供应商 (VENDOR)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">默认时区</span>
                  <select value={compTz} onChange={(e) => setCompTz(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2">
                    {TZ_PRESETS.filter(Boolean).map((tz) => (
                      <option key={tz} value={tz}>{tz}</option>
                    ))}
                  </select>
                </label>
              </div>
              <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                <Plus className="h-3.5 w-3.5" />
                <span>新建公司</span>
              </button>
            </form>
          </FormlessCard>
        </div>
      )}

      {/* TAB 2: ORG UNITS TREE */}
      {subTab === "units" && org && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          <FormlessCard className="lg:col-span-7 p-5 space-y-2" title={isZh ? "多层级组织架构树" : "Org Units Hierarchy"}>
            {org.orgUnits.map((o) => {
              const depth = Math.max(0, o.orgPath.split("/").filter(Boolean).length - 1);
              const comp = org.companies.find((c) => c.id === o.companyId);
              const site = org.sites.find((s) => s.id === o.siteId);
              return (
                <div
                  key={o.id}
                  style={{ marginLeft: `${Math.min(depth, 4) * 18}px` }}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs ring-1 ring-slate-200/70"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Building2 className="h-3.5 w-3.5 text-sky-600" />
                      <BilingualText value={o.name} locale={locale} className="font-bold text-slate-900" />
                      <span className="text-[11px] text-slate-400">({o.code})</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      {comp ? comp.name[locale] : "集团"} · {site ? `${site.name[locale]} (${site.timezone})` : "默认站点"} · <code className="font-mono">{o.orgPath}</code>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteOrgUnit(accessToken!, o.id).then(refreshAll)}
                    className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </FormlessCard>

          <FormlessCard className="lg:col-span-5 p-5" title={isZh ? "新建组织部门" : "Create Org Unit"}>
            <form
              className="space-y-3 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!accessToken || !unitCode.trim() || !unitNameZh.trim()) return;
                await createOrgUnit(accessToken, {
                  companyId: unitCompId || org.companies[0]?.id || 0,
                  parentId: unitParentId,
                  code: unitCode.trim(),
                  name: { "zh-CN": unitNameZh.trim(), "en-US": unitNameZh.trim() },
                  siteId: unitSiteId || org.sites[0]?.id || 0,
                });
                setUnitCode("");
                setUnitNameZh("");
                setBanner({ ok: true, msg: "✅ 组织部门创建成功。" });
                refreshAll();
              }}
            >
              <label className="block">
                <span className="font-semibold text-slate-700">所属公司</span>
                <select value={unitCompId} onChange={(e) => setUnitCompId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                  <option value={0}>— 默认集团总部 —</option>
                  {org.companies.map((c) => <option key={c.id} value={c.id}>{c.name[locale]}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">上级组织</span>
                <select value={unitParentId} onChange={(e) => setUnitParentId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                  <option value={0}>— 顶级根部门 —</option>
                  {org.orgUnits.map((o) => <option key={o.id} value={o.id}>{o.name[locale]} ({o.code})</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">组织编码 *</span>
                  <input required value={unitCode} onChange={(e) => setUnitCode(e.target.value)} placeholder="ORG_SRE" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">默认站点</span>
                  <select value={unitSiteId} onChange={(e) => setUnitSiteId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2">
                    <option value={0}>选择站点...</option>
                    {org.sites.map((s) => <option key={s.id} value={s.id}>{s.name[locale]}</option>)}
                  </select>
                </label>
              </div>
              <label className="block">
                <span className="font-semibold text-slate-700">组织名称 *</span>
                <input required value={unitNameZh} onChange={(e) => setUnitNameZh(e.target.value)} placeholder="如：华南 SRE 稳定性保障部" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                <Plus className="h-3.5 w-3.5" />
                <span>新建组织</span>
              </button>
            </form>
          </FormlessCard>
        </div>
      )}

      {/* TAB 3: SITES & TIMEZONES (FEEDS CHANGE LOCATION & CMDB!) */}
      {subTab === "sites" && org && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          <FormlessCard className="lg:col-span-7 p-5 space-y-2.5" title={isZh ? "地点与时区列表（变更申请单「变更地点」实时引用）" : "Sites & Timezones"}>
            {org.sites.map((s) => (
              <div key={s.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-xs ring-1 ring-slate-200/70">
                <div className="flex items-center gap-2.5">
                  <MapPin className="h-4 w-4 text-indigo-600" />
                  <div>
                    <div className="font-bold text-slate-900"><BilingualText value={s.name} locale={locale} /></div>
                    <div className="text-[11px] text-slate-500">
                      {s.code} · 区域 {s.regionCode}{s.siteGroup ? ` · 站点组 ${s.siteGroup}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <code className="rounded-lg bg-white px-2 py-0.5 font-mono text-[11px] text-indigo-700 ring-1 ring-slate-200">{s.timezone}</code>
                  <button
                    type="button"
                    onClick={() => void deleteOrgSite(accessToken!, s.id).then(refreshAll)}
                    className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </FormlessCard>

          <FormlessCard className="lg:col-span-5 p-5" title={isZh ? "新建地点 / 站点" : "Create Site"}>
            <form
              className="space-y-3 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!accessToken || !siteCode.trim() || !siteNameZh.trim()) return;
                await createOrgSite(accessToken, {
                  companyId: siteCompId || org.companies[0]?.id || 0,
                  code: siteCode.trim(),
                  name: { "zh-CN": siteNameZh.trim(), "en-US": siteNameZh.trim() },
                  regionCode: siteRegion.trim() || "CN-EAST",
                  siteGroup: siteGroup.trim(),
                  timezone: siteTz,
                });
                setSiteCode("");
                setSiteNameZh("");
                setBanner({ ok: true, msg: "✅ 站点创建成功，变更申请单「变更地点」下拉列表已实时生效！" });
                refreshAll();
              }}
            >
              <label className="block">
                <span className="font-semibold text-slate-700">所属公司</span>
                <select value={siteCompId} onChange={(e) => setSiteCompId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                  <option value={0}>— 默认集团总部 —</option>
                  {org.companies.map((c) => <option key={c.id} value={c.id}>{c.name[locale]}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">站点编码 *</span>
                  <input required value={siteCode} onChange={(e) => setSiteCode(e.target.value)} placeholder="SZ-DC01" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">区域代码 *</span>
                  <input required value={siteRegion} onChange={(e) => setSiteRegion(e.target.value)} placeholder="CN-SOUTH" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
              </div>
              <label className="block">
                <span className="font-semibold text-slate-700">站点名称 *</span>
                <input required value={siteNameZh} onChange={(e) => setSiteNameZh(e.target.value)} placeholder="如：深圳南山核心机房" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">站点组 (Site Group)</span>
                  <input value={siteGroup} onChange={(e) => setSiteGroup(e.target.value)} placeholder="Greater China" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">IANA 时区 *</span>
                  <select value={siteTz} onChange={(e) => setSiteTz(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2">
                    {TZ_PRESETS.filter(Boolean).map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                  </select>
                </label>
              </div>
              <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                <Plus className="h-3.5 w-3.5" />
                <span>新建地点</span>
              </button>
            </form>
          </FormlessCard>
        </div>
      )}

      {/* TAB 4: SUPPORT GROUPS WITH WORK CALENDAR BINDING (REQ 8!) */}
      {subTab === "groups" && org && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          <FormlessCard className="lg:col-span-7 p-5 space-y-3" title={isZh ? "支持组列表（可直接选择切换关联工作日历）" : "Support Groups & Work Calendars"}>
            {org.supportGroups.map((sg) => {
              const site = org.sites.find((s) => s.id === sg.siteId);
              const unit = org.orgUnits.find((o) => o.id === sg.orgUnitId);
              return (
                <div key={sg.id} className="rounded-xl bg-slate-50 p-3.5 text-xs ring-1 ring-slate-200/70 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-emerald-600" />
                      <span className="font-bold text-slate-900"><BilingualText value={sg.name} locale={locale} /></span>
                      <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">{sg.code}</code>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteSupportGroup(accessToken!, sg.id).then(refreshAll)}
                      className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      组织：{unit ? unit.name[locale] : `#${sg.orgUnitId}`} · 地点：{site ? site.name[locale] : `#${sg.siteId}`} · 成员 {sg.memberCount} 人
                    </span>
                    <label className="inline-flex items-center gap-1.5 font-semibold text-indigo-700">
                      <CalendarDays className="h-3.5 w-3.5" />
                      <span>关联工作日历:</span>
                      <select
                        value={sg.scheduleId}
                        onChange={async (e) => {
                          const nextSched = Number(e.target.value);
                          await updateSupportGroup(accessToken!, sg.id, { scheduleId: nextSched });
                          setBanner({ ok: true, msg: `✅ 支持组「${sg.name[locale]}」关联工作日历已更新！` });
                          refreshAll();
                        }}
                        className="rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[11px] text-slate-800 cursor-pointer"
                      >
                        {schedules.map((sc) => (
                          <option key={sc.id} value={sc.id}>
                            {sc.name[locale]} ({sc.timezone})
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              );
            })}
          </FormlessCard>

          <FormlessCard className="lg:col-span-5 p-5" title={isZh ? "新建支持组（绑定工作日历）" : "Create Support Group"}>
            <form
              className="space-y-3 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!accessToken || !sgCode.trim() || !sgNameZh.trim()) return;
                await createSupportGroup(accessToken, {
                  orgUnitId: sgOrgId || org.orgUnits[0]?.id || 1200,
                  code: sgCode.trim(),
                  name: { "zh-CN": sgNameZh.trim(), "en-US": sgNameZh.trim() },
                  siteId: sgSiteId || org.sites[0]?.id || 1101,
                  scheduleId: sgSchedId || schedules[0]?.id || 1301,
                });
                setSgCode("");
                setSgNameZh("");
                setBanner({ ok: true, msg: "✅ 支持组创建成功，并已绑定所选工作日历！" });
                refreshAll();
              }}
            >
              <label className="block">
                <span className="font-semibold text-slate-700">支持组编码 *</span>
                <input required value={sgCode} onChange={(e) => setSgCode(e.target.value)} placeholder="SG_DBA_24X7" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">支持组名称 *</span>
                <input required value={sgNameZh} onChange={(e) => setSgNameZh(e.target.value)} placeholder="如：核心数据库 7x24 值守组" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">归属组织</span>
                <select value={sgOrgId} onChange={(e) => setSgOrgId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                  {org.orgUnits.map((o) => <option key={o.id} value={o.id}>{o.name[locale]}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">所属地点</span>
                <select value={sgSiteId} onChange={(e) => setSgSiteId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                  {org.sites.map((s) => <option key={s.id} value={s.id}>{s.name[locale]} ({s.timezone})</option>)}
                </select>
              </label>
              <label className="block">
                <span className="font-semibold text-indigo-700">关联工作日历 (Work Calendar) *</span>
                <select value={sgSchedId} onChange={(e) => setSgSchedId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-indigo-200 bg-indigo-50/40 px-3 py-2 font-medium">
                  {schedules.map((sc) => (
                    <option key={sc.id} value={sc.id}>{sc.name[locale]} ({sc.code} · {sc.timezone})</option>
                  ))}
                </select>
              </label>
              <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                <Plus className="h-3.5 w-3.5" />
                <span>新建支持组</span>
              </button>
            </form>
          </FormlessCard>
        </div>
      )}

      {/* TAB 5: PEOPLE / USERS (SELECTABLE FOR EDIT + PAGINATED 5 PER PAGE!) */}
      {subTab === "users" && org && (() => {
        const q = userSearch.trim().toLowerCase();
        const filteredUsers = org.users.filter((u) => {
          if (!q) return true;
          return `${u.username} ${u.displayName["zh-CN"]} ${u.displayName["en-US"]} ${u.email} ${u.jobTitle} ${(u.roles ?? []).join(" ")}`.toLowerCase().includes(q);
        });
        const totalPages = Math.max(1, Math.ceil(filteredUsers.length / USERS_PER_PAGE));
        const safePage = Math.min(userPage, totalPages);
        const pageUsers = filteredUsers.slice((safePage - 1) * USERS_PER_PAGE, safePage * USERS_PER_PAGE);

        return (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          <FormlessCard
            className="lg:col-span-7 p-5 space-y-3"
            title={isZh ? `企业人员列表（共 ${filteredUsers.length} 人 · 点击选中编辑）` : `Users (${filteredUsers.length})`}
            headerRight={
              <div className="relative w-52">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={userSearch}
                  onChange={(e) => {
                    setUserSearch(e.target.value);
                    setUserPage(1);
                  }}
                  placeholder={isZh ? "搜索姓名/账号/邮箱..." : "Search users..."}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            }
          >
            <div className="space-y-2">
              {pageUsers.map((u) => {
                const site = org.sites.find((s) => s.id === u.siteId);
                const unit = org.orgUnits.find((o) => o.id === u.orgUnitId);
                const isSelected = editingUserId === u.id;
                return (
                  <div
                    key={u.id}
                    onClick={() => selectUserForEdit(u)}
                    className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-3 text-xs transition cursor-pointer ring-1 ${
                      isSelected
                        ? "bg-indigo-50/80 ring-2 ring-indigo-500 shadow-xs"
                        : "bg-slate-50 ring-slate-200/70 hover:bg-indigo-50/40 hover:ring-indigo-300"
                    }`}
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900"><BilingualText value={u.displayName} locale={locale} /></span>
                        <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 ring-1 ring-slate-200">@{u.username}</code>
                        {(u.roles ?? []).map((r) => (
                          <StatusBadge key={r} tone="info">{r}</StatusBadge>
                        ))}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {u.email} {u.jobTitle ? `· ${u.jobTitle}` : ""} {u.phone ? `· ${u.phone}` : ""} · {unit ? unit.name[locale] : ""} · {site ? site.name[locale] : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          selectUserForEdit(u);
                        }}
                        className="rounded p-1.5 text-indigo-600 hover:bg-indigo-100 cursor-pointer"
                        title={isZh ? "编辑此人员" : "Edit user"}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      {u.id !== profile?.userId && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (editingUserId === u.id) resetUserFormToCreate();
                            void deleteOrgUser(accessToken!, u.id).then(refreshAll);
                          }}
                          className="rounded p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                          title={isZh ? "删除人员" : "Delete user"}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {pageUsers.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-400">未找到匹配人员。</div>
              )}
            </div>

            {/* Clean Pagination Bar */}
            <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
              <span>
                {isZh
                  ? `第 ${safePage} / ${totalPages} 页 · 每页 ${USERS_PER_PAGE} 人 · 共 ${filteredUsers.length} 人`
                  : `Page ${safePage} of ${totalPages} (${filteredUsers.length} users)`}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 px-2.5 py-1 font-medium hover:bg-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span>{isZh ? "上一页" : "Prev"}</span>
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pg) => (
                  <button
                    key={pg}
                    type="button"
                    onClick={() => setUserPage(pg)}
                    className={`rounded-lg px-2.5 py-1 font-mono font-semibold cursor-pointer ${
                      pg === safePage ? "bg-indigo-600 text-white" : "bg-slate-50 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {pg}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setUserPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 px-2.5 py-1 font-medium hover:bg-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  <span>{isZh ? "下一页" : "Next"}</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </FormlessCard>

          <FormlessCard
            className="lg:col-span-5 p-5"
            title={
              editingUserId
                ? isZh ? `编辑企业人员 (@${uUsername})` : `Edit User (@${uUsername})`
                : isZh ? "新建企业人员" : "Create User"
            }
            headerRight={
              editingUserId ? (
                <button
                  type="button"
                  onClick={resetUserFormToCreate}
                  className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  {isZh ? "+ 切换为新建" : "+ New User"}
                </button>
              ) : undefined
            }
          >
            <form
              className="space-y-2.5 text-xs"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!accessToken || !uNameZh.trim()) return;
                if (editingUserId) {
                  const rawPwd = uPassword.trim();
                  const nextPwd = rawPwd && rawPwd !== PASSWORD_MASK_SENTINEL ? rawPwd : undefined;
                  await updateOrgUser(accessToken, editingUserId, {
                    companyId: uCompId || undefined,
                    email: uEmail.trim() || undefined,
                    displayName: { "zh-CN": uNameZh.trim(), "en-US": uNameZh.trim() },
                    password: nextPwd,
                    orgUnitId: uOrgId || undefined,
                    siteId: uSiteId || undefined,
                    supportGroupId: uSgId || undefined,
                    jobTitle: uTitle,
                    phone: uPhone,
                    roleCode: uRoleCodes[0] || undefined,
                    roleCodes: uRoleCodes,
                  });
                  setUPassword(PASSWORD_MASK_SENTINEL);
                  setBanner({ ok: true, msg: `✅ 已保存人员「${uNameZh.trim()} (@${uUsername})」的最新信息与 ${uRoleCodes.length} 个角色配置！` });
                  refreshAll();
                } else {
                  if (!uUsername.trim()) return;
                  const initPwd = uPassword.trim() && uPassword !== PASSWORD_MASK_SENTINEL ? uPassword.trim() : "admin";
                  await createOrgUser(accessToken, {
                    companyId: uCompId || org.companies[0]?.id || 0,
                    username: uUsername.trim(),
                    email: uEmail.trim() || `${uUsername.trim()}@opsplatform.local`,
                    displayName: { "zh-CN": uNameZh.trim(), "en-US": uNameZh.trim() },
                    password: initPwd,
                    orgUnitId: uOrgId || org.orgUnits[0]?.id || 1200,
                    siteId: uSiteId || org.sites[0]?.id || 1101,
                    supportGroupId: uSgId,
                    jobTitle: uTitle,
                    phone: uPhone,
                    roleCode: uRoleCodes[0] || "OPS_ENGINEER",
                    roleCodes: uRoleCodes,
                    scopeType: "TENANT_ALL",
                    scopeValue: "*",
                  });
                  resetUserFormToCreate();
                  setBanner({ ok: true, msg: "✅ 人员创建成功（默认初始密码 admin，已加密存储）并已分配多角色与支持组！" });
                  refreshAll();
                }
              }}
            >
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">登录用户名 *</span>
                  <input
                    required
                    disabled={Boolean(editingUserId)}
                    value={uUsername}
                    onChange={(e) => setUUsername(e.target.value)}
                    placeholder="zhang_sre"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 disabled:bg-slate-100 disabled:text-slate-500"
                  />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">姓名 *</span>
                  <input required value={uNameZh} onChange={(e) => setUNameZh(e.target.value)} placeholder="张伟（SRE）" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5" />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">邮箱 *</span>
                  <input required type="email" value={uEmail} onChange={(e) => setUEmail(e.target.value)} placeholder="wei.zhang@apexglobal.cn" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5" />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">{isZh ? "登录密码" : "Password"}</span>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={uPassword}
                    onFocus={() => {
                      if (uPassword === PASSWORD_MASK_SENTINEL) setUPassword("");
                    }}
                    onBlur={() => {
                      if (editingUserId && !uPassword.trim()) setUPassword(PASSWORD_MASK_SENTINEL);
                    }}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">所属公司</span>
                  <select value={uCompId} onChange={(e) => setUCompId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5">
                    {org.companies.map((c) => <option key={c.id} value={c.id}>{c.name[locale]}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">所属组织</span>
                  <select value={uOrgId} onChange={(e) => setUOrgId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5">
                    {org.orgUnits.map((o) => <option key={o.id} value={o.id}>{o.name[locale]}</option>)}
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">所属站点</span>
                  <select value={uSiteId} onChange={(e) => setUSiteId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5">
                    {org.sites.map((s) => <option key={s.id} value={s.id}>{s.name[locale]}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">加入支持组</span>
                  <select value={uSgId} onChange={(e) => setUSgId(Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5">
                    <option value={0}>— 保持原样 / 可选 —</option>
                    {org.supportGroups.map((g) => <option key={g.id} value={g.id}>{g.name[locale]}</option>)}
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">岗位头衔</span>
                  <input value={uTitle} onChange={(e) => setUTitle(e.target.value)} placeholder="高级 SRE" className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">联系电话</span>
                  <input value={uPhone} onChange={(e) => setUPhone(e.target.value)} placeholder="138xxxx" className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5" />
                </label>
              </div>
              {/* Multi-Role Assignment (Add & Remove Multiple Roles) */}
              <div className="space-y-2 rounded-xl bg-slate-50/80 p-3 ring-1 ring-slate-200/80">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-indigo-600" />
                    <span>{isZh ? `已分配角色（支持多选，当前 ${uRoleCodes.length} 个）` : `Assigned Roles (${uRoleCodes.length})`}</span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {isZh ? "账号自动合并全部角色权限" : "Permissions merge automatically"}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {uRoleCodes.map((rc) => {
                    const roleObj = org.roles.find((r) => r.roleCode === rc);
                    return (
                      <span
                        key={rc}
                        className="inline-flex items-center gap-1 rounded-full bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-2xs"
                      >
                        <span>{roleObj ? roleObj.name[locale] : rc}</span>
                        {uRoleCodes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => toggleUserRole(rc)}
                            className="rounded-full p-0.5 hover:bg-indigo-500 cursor-pointer"
                            title={isZh ? "移除此角色" : "Remove role"}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
                <div className="pt-1 border-t border-slate-200/70">
                  <div className="mb-1.5 text-[10px] font-medium text-slate-500">
                    {isZh ? "点击勾选以添加或移除角色：" : "Click to toggle roles:"}
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {org.roles.map((r) => {
                      const active = uRoleCodes.includes(r.roleCode);
                      return (
                        <button
                          key={r.roleCode}
                          type="button"
                          onClick={() => toggleUserRole(r.roleCode)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium transition cursor-pointer ring-1 ${
                            active
                              ? "bg-indigo-50 text-indigo-800 ring-indigo-300"
                              : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          <span>{active ? "✓" : "+"}</span>
                          <span>{r.name[locale]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                  {editingUserId ? <Save className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                  <span>{editingUserId ? "保存人员修改" : "新建人员"}</span>
                </button>
                {editingUserId && (
                  <button
                    type="button"
                    onClick={resetUserFormToCreate}
                    className="rounded-xl bg-slate-100 px-3 py-2 font-semibold text-slate-600 hover:bg-slate-200 cursor-pointer"
                  >
                    取消编辑
                  </button>
                )}
              </div>
            </form>
          </FormlessCard>
        </div>
        );
      })()}

      {/* TAB 6: ROLES & ATOMIC ROLE-SCOPE BINDINGS */}
      {subTab === "roles" && org && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 space-y-4">
            <FormlessCard className="p-5 space-y-2.5" title={isZh ? "企业角色定义 (Roles)" : "Enterprise Roles"}>
              {org.roles.map((r) => (
                <div key={r.id} className="rounded-xl bg-slate-50 p-3.5 text-xs ring-1 ring-slate-200/70 space-y-1">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Shield className="h-3.5 w-3.5 text-indigo-600" />
                      <span className="font-bold text-slate-900"><BilingualText value={r.name} locale={locale} /></span>
                      <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 ring-1 ring-slate-200">{r.roleCode}</code>
                    </div>
                    {r.isSystem && <StatusBadge tone="neutral">SYSTEM</StatusBadge>}
                  </div>
                  <div className="text-[11px] text-slate-500"><BilingualText value={r.description} locale={locale} /></div>
                  <div className="flex flex-wrap gap-1 pt-1">
                    {(r.permissions ?? []).map((p) => (
                      <code key={p} className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700">{p}</code>
                    ))}
                  </div>
                </div>
              ))}
            </FormlessCard>

            <FormlessCard className="p-5 space-y-2" title={isZh ? "人员角色原子绑定 (Subject + Role + DataScope)" : "Role Bindings"}>
              {org.roleBindings.map((rb) => {
                const usr = org.users.find((u) => u.id === rb.subjectId);
                return (
                  <div key={rb.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2 text-xs ring-1 ring-slate-200/70">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{usr ? `${usr.displayName[locale]} (@${usr.username})` : `${rb.subjectType} #${rb.subjectId}`}</span>
                      <StatusBadge tone="info">{rb.roleCode}</StatusBadge>
                      <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">
                        {rb.scopeType}: {rb.scopeValue}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => void deleteOrgRoleBinding(accessToken!, rb.id).then(refreshAll)}
                      className="text-rose-500 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </FormlessCard>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <FormlessCard className="p-5" title={isZh ? "新建自定义角色（按模块与权限配置）" : "Create Custom Role"}>
              <form
                className="space-y-3 text-xs"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!accessToken || !roleCode.trim() || !roleNameZh.trim()) return;
                  const code = roleCode.trim().toUpperCase();
                  const permsList: ModulePermDTO[] = allModules.map(
                    (m) => newRolePerms[m.key] ?? { moduleKey: m.key, canView: false, canCreate: false, canEdit: false },
                  );
                  const legacyPermTags: string[] = [];
                  for (const p of permsList) {
                    if (p.canView) legacyPermTags.push(`${p.moduleKey}:view`);
                    if (p.canCreate) legacyPermTags.push(`${p.moduleKey}:create`);
                    if (p.canEdit) legacyPermTags.push(`${p.moduleKey}:edit`);
                  }
                  await createOrgRole(accessToken, {
                    roleCode: code,
                    name: { "zh-CN": roleNameZh.trim(), "en-US": roleNameZh.trim() },
                    description: { "zh-CN": roleDescZh.trim() || "自定义角色", "en-US": roleDescZh.trim() || "Custom Role" },
                    permissions: legacyPermTags,
                  });
                  if (permsList.length > 0) {
                    await saveRoleModuleMatrix(accessToken, code, permsList);
                  }
                  setRoleCode("");
                  setRoleNameZh("");
                  setRoleDescZh("");
                  setBanner({ ok: true, msg: `✅ 自定义角色「${roleNameZh.trim()} (${code})」创建成功并已保存模块级权限！` });
                  refreshAll();
                }}
              >
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="font-semibold text-slate-700">角色编码 *</span>
                    <input required value={roleCode} onChange={(e) => setRoleCode(e.target.value)} placeholder="SECURITY_AUDITOR" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5 font-mono uppercase" />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">角色名称 *</span>
                    <input required value={roleNameZh} onChange={(e) => setRoleNameZh(e.target.value)} placeholder="安全合规审计员" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5" />
                  </label>
                </div>
                <label className="block">
                  <span className="font-semibold text-slate-700">职责说明</span>
                  <input value={roleDescZh} onChange={(e) => setRoleDescZh(e.target.value)} placeholder="如：负责查看事件、变更及 CMDB 资产，具备只读审计权限" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-1.5" />
                </label>

                {/* Structured Module & Permission Matrix Picker */}
                <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold text-slate-800">
                      {isZh ? "按模块配置权限（查看 / 新增 / 修改）" : "Module Permissions"}
                    </span>
                    <div className="flex flex-wrap gap-1 text-[10px]">
                      <button type="button" onClick={() => applyNewRolePreset("ALL_FULL")} className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer">全选</button>
                      <button type="button" onClick={() => applyNewRolePreset("OPS_RW")} className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer">运维读写</button>
                      <button type="button" onClick={() => applyNewRolePreset("ALL_VIEW")} className="rounded bg-sky-50 px-1.5 py-0.5 font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer">全只读</button>
                      <button type="button" onClick={() => applyNewRolePreset("CLEAR")} className="rounded bg-slate-200 px-1.5 py-0.5 font-semibold text-slate-600 hover:bg-slate-300 cursor-pointer">清空</button>
                    </div>
                  </div>
                  <div className="max-h-60 overflow-y-auto rounded-lg bg-white ring-1 ring-slate-200/80 divide-y divide-slate-100">
                    <div className="sticky top-0 z-10 grid grid-cols-12 bg-slate-100 px-2.5 py-1.5 text-[10px] font-bold text-slate-600">
                      <span className="col-span-6">功能模块</span>
                      <span className="col-span-2 text-center">查看</span>
                      <span className="col-span-2 text-center">新增</span>
                      <span className="col-span-2 text-center">修改</span>
                    </div>
                    {groupedNewRoleModules.map((grp) => (
                      <div key={grp.id}>
                        <div className="bg-slate-50/90 px-2.5 py-1 text-[10px] font-bold text-slate-500">
                          {grp.label}
                        </div>
                        {grp.items.map((m) => {
                          const p = newRolePerms[m.key] ?? { moduleKey: m.key, canView: false, canCreate: false, canEdit: false };
                          return (
                            <div key={m.key} className="grid grid-cols-12 items-center px-2.5 py-1.5 hover:bg-indigo-50/30">
                              <span className="col-span-6 truncate pr-2 text-[11px] font-medium text-slate-800" title={isZh ? m.nameZh : m.nameEn}>
                                {isZh ? m.nameZh : m.nameEn}
                              </span>
                              <label className="col-span-2 flex justify-center cursor-pointer">
                                <input type="checkbox" checked={p.canView} onChange={() => toggleNewRoleCell(m.key, "canView")} className="h-3.5 w-3.5 accent-indigo-600 cursor-pointer" />
                              </label>
                              <label className="col-span-2 flex justify-center cursor-pointer">
                                <input type="checkbox" checked={p.canCreate} onChange={() => toggleNewRoleCell(m.key, "canCreate")} className="h-3.5 w-3.5 accent-emerald-600 cursor-pointer" />
                              </label>
                              <label className="col-span-2 flex justify-center cursor-pointer">
                                <input type="checkbox" checked={p.canEdit} onChange={() => toggleNewRoleCell(m.key, "canEdit")} className="h-3.5 w-3.5 accent-amber-600 cursor-pointer" />
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>

                <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">
                  <Plus className="h-3.5 w-3.5" />
                  <span>新建角色并保存权限</span>
                </button>
              </form>
            </FormlessCard>

            <FormlessCard className="p-5" title={isZh ? "为人员新增角色与数据范围绑定" : "Bind Role to User"}>
              <form
                className="space-y-2.5 text-xs"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const uid = bindUserId || org.users[0]?.id;
                  if (!accessToken || !uid) return;
                  await createOrgRoleBinding(accessToken, {
                    subjectType: "USER",
                    subjectId: uid,
                    roleCode: bindRoleCode,
                    scopeType: bindScopeType,
                    scopeValue: bindScopeValue,
                  });
                  setBanner({ ok: true, msg: "✅ 角色与数据范围原子绑定已生效。" });
                  refreshAll();
                }}
              >
                <div className="block space-y-1">
                  <span className="font-semibold text-slate-700">选择人员（支持搜索）</span>
                  <SearchableUserSelect
                    users={org.users.map((u) => ({
                      id: u.id,
                      name: u.displayName[locale] || u.username,
                      username: u.username,
                      email: u.email,
                      phone: u.phone,
                      subtitle: u.jobTitle,
                    }))}
                    selectedId={bindUserId || org.users[0]?.id || 0}
                    onSelectUser={(opt) => setBindUserId(opt ? opt.id : 0)}
                    placeholder={isZh ? "搜索姓名 / 账号 / 邮箱..." : "Search user..."}
                  />
                </div>
                <label className="block">
                  <span className="font-semibold text-slate-700">选择角色</span>
                  <select value={bindRoleCode} onChange={(e) => setBindRoleCode(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5">
                    {org.roles.map((r) => <option key={r.roleCode} value={r.roleCode}>{r.name[locale]} ({r.roleCode})</option>)}
                  </select>
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="font-semibold text-slate-700">数据范围类型</span>
                    <select value={bindScopeType} onChange={(e) => setBindScopeType(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5">
                      <option value="TENANT_ALL">全租户 (TENANT_ALL)</option>
                      <option value="ORG_SUBTREE">组织子树 (ORG_SUBTREE)</option>
                      <option value="SITE_REGION">站点区域 (SITE_REGION)</option>
                      <option value="SUPPORT_GROUP">支持组 (SUPPORT_GROUP)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">范围值</span>
                    <input value={bindScopeValue} onChange={(e) => setBindScopeValue(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono" />
                  </label>
                </div>
                <button type="submit" className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-indigo-600 cursor-pointer">
                  <Plus className="h-3.5 w-3.5" />
                  <span>绑定角色权限</span>
                </button>
              </form>
            </FormlessCard>
          </div>
        </div>
      )}
    </div>
  );
}
