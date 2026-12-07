import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  CheckSquare,
  Code2,
  Eye,
  Grid,
  Lock,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createOrgRole,
  fetchRoleModuleMatrix,
  runScopePreview,
  saveRoleModuleMatrix,
  type ModuleDescriptorDTO,
  type ModulePermDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

export function IamScopePanel() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { locale, accessToken, profile } = useShellStore();
  const isZh = locale === "zh-CN";

  const [subTab, setSubTab] = useState<"matrix" | "scope">("matrix");
  const [action, setAction] = useState<"read" | "write">("read");
  const [selectedRoleCode, setSelectedRoleCode] = useState<string>("IT_ENGINEER");
  const [draftPerms, setDraftPerms] = useState<Record<string, ModulePermDTO>>({});
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  // Create Custom Role Modal
  const [createRoleOpen, setCreateRoleOpen] = useState(false);
  const [newRoleCode, setNewRoleCode] = useState("");
  const [newRoleNameZh, setNewRoleNameZh] = useState("");
  const [newRoleDescZh, setNewRoleDescZh] = useState("");
  const [createPerms, setCreatePerms] = useState<Record<string, ModulePermDTO>>({
    incidents: { moduleKey: "incidents", canView: true, canCreate: false, canEdit: false },
    changes: { moduleKey: "changes", canView: true, canCreate: false, canEdit: false },
    cmdb: { moduleKey: "cmdb", canView: true, canCreate: false, canEdit: false },
  });

  const toggleCreateCell = (moduleKey: string, field: "canView" | "canCreate" | "canEdit") => {
    setCreatePerms((prev) => {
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

  const applyCreatePreset = (kind: "ALL_FULL" | "OPS_RW" | "ALL_VIEW" | "CLEAR") => {
    const next: Record<string, ModulePermDTO> = {};
    for (const m of modules) {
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
    setCreatePerms(next);
  };

  const matrixQuery = useQuery({
    queryKey: ["iam-module-matrix", accessToken],
    queryFn: () => fetchRoleModuleMatrix(accessToken!),
    enabled: Boolean(accessToken),
  });

  const previewQuery = useQuery({
    queryKey: ["iam-scope-preview", accessToken, action],
    queryFn: () => runScopePreview(accessToken!, action, 20),
    enabled: Boolean(accessToken) && subTab === "scope",
  });

  const matrixData = matrixQuery.data?.data.matrix;
  const modules = matrixData?.modules ?? [];
  const roles = matrixData?.roles ?? [];

  // Initialize selectedRoleCode & draftPerms when matrix loads or role switches
  useEffect(() => {
    if (!matrixData) return;
    if (!roles.some((r) => r.roleCode === selectedRoleCode) && roles.length > 0) {
      setSelectedRoleCode(roles[0].roleCode);
      return;
    }
    const roleRow = matrixData.matrix[selectedRoleCode] ?? {};
    const nextDraft: Record<string, ModulePermDTO> = {};
    for (const m of modules) {
      nextDraft[m.key] = roleRow[m.key]
        ? { ...roleRow[m.key] }
        : { moduleKey: m.key, canView: false, canCreate: false, canEdit: false };
    }
    setDraftPerms(nextDraft);
  }, [matrixData, selectedRoleCode, roles, modules]);

  // Group auto-discovered modules by Portal + Group
  const groupedModules = useMemo(() => {
    const groups: { id: string; portalLabel: string; groupLabel: string; items: ModuleDescriptorDTO[] }[] = [];
    const map = new Map<string, { id: string; portalLabel: string; groupLabel: string; items: ModuleDescriptorDTO[] }>();
    for (const m of modules) {
      const portalLabel =
        m.portal === "admin"
          ? isZh ? "系统管理员门户" : "System Admin"
          : m.portal === "end_user"
            ? isZh ? "最终用户门户" : "End-User"
            : isZh ? "运维人员工作台" : "Ops Workbench";
      const groupLabel = isZh ? m.groupZh : m.groupEn;
      const gid = `${m.portal}::${groupLabel}`;
      let grp = map.get(gid);
      if (!grp) {
        grp = { id: gid, portalLabel, groupLabel, items: [] };
        map.set(gid, grp);
        groups.push(grp);
      }
      grp.items.push(m);
    }
    return groups;
  }, [modules, isZh]);

  const toggleCell = (moduleKey: string, field: "canView" | "canCreate" | "canEdit") => {
    setDraftPerms((prev) => {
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

  const applyPreset = (kind: "ALL_FULL" | "ALL_VIEW" | "OPS_ONLY" | "CLEAR") => {
    setDraftPerms(() => {
      const next: Record<string, ModulePermDTO> = {};
      for (const m of modules) {
        if (kind === "ALL_FULL") {
          next[m.key] = { moduleKey: m.key, canView: true, canCreate: true, canEdit: true };
        } else if (kind === "ALL_VIEW") {
          next[m.key] = { moduleKey: m.key, canView: true, canCreate: false, canEdit: false };
        } else if (kind === "OPS_ONLY") {
          const isOps = m.portal === "ops";
          next[m.key] = { moduleKey: m.key, canView: isOps, canCreate: isOps, canEdit: isOps };
        } else {
          next[m.key] = { moduleKey: m.key, canView: false, canCreate: false, canEdit: false };
        }
      }
      return next;
    });
  };

  const toggleGroupAll = (items: ModuleDescriptorDTO[], checked: boolean) => {
    setDraftPerms((prev) => {
      const next = { ...prev };
      for (const m of items) {
        next[m.key] = { moduleKey: m.key, canView: checked, canCreate: checked, canEdit: checked };
      }
      return next;
    });
  };

  const handleSaveMatrix = async () => {
    if (!accessToken || !selectedRoleCode) return;
    setSaving(true);
    setBanner(null);
    try {
      const perms = modules.map(
        (m) => draftPerms[m.key] ?? { moduleKey: m.key, canView: false, canCreate: false, canEdit: false },
      );
      await saveRoleModuleMatrix(accessToken, selectedRoleCode, perms);
      void queryClient.invalidateQueries({ queryKey: ["iam-module-matrix"] });
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
      void queryClient.invalidateQueries({ queryKey: ["org-hierarchy"] });
      setBanner({
        ok: true,
        msg: isZh
          ? `✅ 已保存角色「${selectedRoleCode}」的 ${perms.length} 个模块级权限（查看/新增/修改），实时生效！`
          : `Saved module permissions for role ${selectedRoleCode}.`,
      });
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newRoleCode.trim() || !newRoleNameZh.trim()) return;
    try {
      const code = newRoleCode.trim().toUpperCase();
      const permsList: ModulePermDTO[] = modules.map(
        (m) => createPerms[m.key] ?? { moduleKey: m.key, canView: false, canCreate: false, canEdit: false },
      );
      const legacyTags: string[] = [];
      for (const p of permsList) {
        if (p.canView) legacyTags.push(`${p.moduleKey}:view`);
        if (p.canCreate) legacyTags.push(`${p.moduleKey}:create`);
        if (p.canEdit) legacyTags.push(`${p.moduleKey}:edit`);
      }
      await createOrgRole(accessToken, {
        roleCode: code,
        name: { "zh-CN": newRoleNameZh.trim(), "en-US": newRoleNameZh.trim() },
        description: { "zh-CN": newRoleDescZh.trim() || "自定义角色", "en-US": newRoleDescZh.trim() || "Custom Role" },
        permissions: legacyTags,
      });
      if (permsList.length > 0) {
        await saveRoleModuleMatrix(accessToken, code, permsList);
      }
      setCreateRoleOpen(false);
      setNewRoleCode("");
      setNewRoleNameZh("");
      setNewRoleDescZh("");
      setSelectedRoleCode(code);
      void queryClient.invalidateQueries({ queryKey: ["iam-module-matrix"] });
      void queryClient.invalidateQueries({ queryKey: ["org-hierarchy"] });
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
      setBanner({
        ok: true,
        msg: isZh
          ? `✅ 已新建角色「${code}」并同步保存模块级权限矩阵（查看/新增/修改）。`
          : `Role ${code} created with configured module permissions.`,
      });
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Create role failed" });
    }
  };

  const data = previewQuery.data?.data;
  const activeRole = roles.find((r) => r.roleCode === selectedRoleCode);

  return (
    <div className="space-y-5">
      {/* Top Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3.5 shadow-xs ring-1 ring-slate-900/[0.06]">
        <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setSubTab("matrix")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              subTab === "matrix" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Grid className="h-3.5 w-3.5" />
            <span>{isZh ? "角色模块权限矩阵 (查看/新增/修改)" : "Role Module RBAC Matrix"}</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab("scope")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              subTab === "scope" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{isZh ? "五层零信任行级隔离 (ScopeWeaver)" : "Zero-Trust Row Scope"}</span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 font-medium text-emerald-700 ring-1 ring-emerald-200">
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {isZh
                ? `自动纳管 ${modules.length} 个模块（含动态扩展包自动注册）`
                : `${modules.length} Modules Auto-Registered`}
            </span>
          </span>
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

      {/* TAB 1: MODULE-LEVEL ROLE PERMISSION MATRIX (VIEW / CREATE / EDIT) */}
      {subTab === "matrix" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {/* Left Role Selector Column */}
          <FormlessCard
            className="lg:col-span-3 p-4 space-y-3"
            title={isZh ? `系统角色 (${roles.length})` : `Roles (${roles.length})`}
            headerRight={
              <button
                type="button"
                onClick={() => setCreateRoleOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>{isZh ? "新建角色" : "New"}</span>
              </button>
            }
          >
            <div className="space-y-1.5 text-xs">
              {roles.map((r) => {
                const active = r.roleCode === selectedRoleCode;
                const rowPerms = matrixData?.matrix[r.roleCode] ?? {};
                const viewCnt = Object.values(rowPerms).filter((p) => p.canView).length;
                return (
                  <button
                    key={r.roleCode}
                    type="button"
                    onClick={() => setSelectedRoleCode(r.roleCode)}
                    className={`w-full rounded-xl p-3 text-left transition cursor-pointer ring-1 ${
                      active
                        ? "bg-indigo-50/80 text-indigo-900 ring-2 ring-indigo-600"
                        : "bg-slate-50/70 text-slate-700 ring-slate-200/70 hover:bg-white"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold truncate">
                        <BilingualText value={r.name} locale={locale} />
                      </span>
                      <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 ring-1 ring-slate-200">
                        {viewCnt}/{modules.length}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-500">{r.roleCode}</div>
                    {r.description && (
                      <div className="mt-1 text-[11px] text-slate-500 line-clamp-2">
                        <BilingualText value={r.description} locale={locale} />
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </FormlessCard>

          {/* Right Granular Module View / Create / Edit Matrix */}
          <FormlessCard
            className="lg:col-span-9 p-5 space-y-4"
            title={
              <div className="flex flex-wrap items-center gap-2">
                <CheckSquare className="h-4 w-4 text-indigo-600" />
                <span>
                  {isZh ? "模块级权限控制矩阵" : "Module Permission Matrix"} —{" "}
                  <code className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-indigo-700">
                    {selectedRoleCode}
                  </code>
                </span>
                {activeRole && (
                  <span className="text-xs font-normal text-slate-500">
                    (<BilingualText value={activeRole.name} locale={locale} />)
                  </span>
                )}
              </div>
            }
            subtitle={
              isZh
                ? "勾选每个模块的「查看 / 新增 / 修改」权限。勾选新增或修改将自动联动勾选查看；未来新接入的业务模块与扩展应用包将自动同步出现在此矩阵中。"
                : "Configure View / Create / Edit permissions per module. Future platform modules & Bundles appear here automatically."
            }
            headerRight={
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveMatrix()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{saving ? (isZh ? "保存中..." : "Saving...") : isZh ? "保存角色权限" : "Save Matrix"}</span>
              </button>
            }
          >
            {/* Quick Batch Actions */}
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="font-semibold text-slate-500">{isZh ? "快捷批量设置：" : "Quick Presets:"}</span>
              <button
                type="button"
                onClick={() => applyPreset("ALL_FULL")}
                className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
              >
                {isZh ? "全模块全权 (查看+新增+修改)" : "All Full Access"}
              </button>
              <button
                type="button"
                onClick={() => applyPreset("OPS_ONLY")}
                className="rounded-lg bg-teal-50 px-2.5 py-1 font-semibold text-teal-700 hover:bg-teal-100 cursor-pointer"
              >
                {isZh ? "仅运维工作台全权" : "Ops Workbench Only"}
              </button>
              <button
                type="button"
                onClick={() => applyPreset("ALL_VIEW")}
                className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                {isZh ? "全模块仅查看 (只读审计)" : "Read-Only All"}
              </button>
              <button
                type="button"
                onClick={() => applyPreset("CLEAR")}
                className="rounded-lg bg-rose-50 px-2.5 py-1 font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
              >
                {isZh ? "清空全部" : "Clear All"}
              </button>
            </div>

            {/* Grouped Matrix Table */}
            <div className="overflow-hidden rounded-2xl ring-1 ring-slate-200">
              <table className="w-full divide-y divide-slate-200 text-xs">
                <thead className="bg-slate-50 text-[11px] font-bold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 text-left">{isZh ? "功能模块 (自动注册)" : "Module"}</th>
                    <th className="w-24 px-3 py-2.5 text-center">{isZh ? "来源" : "Source"}</th>
                    <th className="w-24 px-3 py-2.5 text-center">{isZh ? "查看 (View)" : "View"}</th>
                    <th className="w-24 px-3 py-2.5 text-center">{isZh ? "新增 (Create)" : "Create"}</th>
                    <th className="w-24 px-3 py-2.5 text-center">{isZh ? "修改 (Edit)" : "Edit"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {groupedModules.map((grp) => {
                    const allFull = grp.items.every((m) => {
                      const p = draftPerms[m.key];
                      return p?.canView && p?.canCreate && p?.canEdit;
                    });
                    return (
                      <>
                        <tr key={grp.id} className="bg-slate-50/90">
                          <td colSpan={5} className="px-4 py-2">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-slate-700">
                                {grp.portalLabel} · {grp.groupLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => toggleGroupAll(grp.items, !allFull)}
                                className="text-[11px] font-semibold text-indigo-600 hover:underline cursor-pointer"
                              >
                                {allFull ? (isZh ? "取消本组全选" : "Uncheck Group") : isZh ? "本组全选" : "Check Group"}
                              </button>
                            </div>
                          </td>
                        </tr>
                        {grp.items.map((mod) => {
                          const p = draftPerms[mod.key] ?? {
                            moduleKey: mod.key,
                            canView: false,
                            canCreate: false,
                            canEdit: false,
                          };
                          return (
                            <tr key={mod.key} className="hover:bg-indigo-50/30 transition">
                              <td className="px-4 py-2.5">
                                <div className="font-semibold text-slate-900">
                                  {isZh ? mod.nameZh : mod.nameEn}
                                </div>
                                <div className="font-mono text-[10px] text-slate-400">{mod.key}</div>
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                    mod.source === "BUNDLE"
                                      ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200"
                                      : "bg-slate-100 text-slate-600"
                                  }`}
                                >
                                  {mod.source === "BUNDLE" ? "扩展包" : "内置"}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={p.canView}
                                  onChange={() => toggleCell(mod.key, "canView")}
                                  className="h-4 w-4 accent-indigo-600 cursor-pointer"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={p.canCreate}
                                  onChange={() => toggleCell(mod.key, "canCreate")}
                                  className="h-4 w-4 accent-emerald-600 cursor-pointer"
                                />
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                <input
                                  type="checkbox"
                                  checked={p.canEdit}
                                  onChange={() => toggleCell(mod.key, "canEdit")}
                                  className="h-4 w-4 accent-amber-600 cursor-pointer"
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </FormlessCard>
        </div>
      )}

      {/* TAB 2: ZERO-TRUST FIVE-LAYER ROW SCOPE PREVIEW (EXISTING SCOPEWEAVER) */}
      {subTab === "scope" && (
        <>
          <FormlessCard
            title={t("iam.bindingsTitle")}
            subtitle={t("iam.subtitle")}
            headerRight={
              <div className="inline-flex rounded-xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setAction("read")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                    action === "read" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                  }`}
                >
                  {t("iam.actionRead")}
                </button>
                <button
                  type="button"
                  onClick={() => setAction("write")}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                    action === "write" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                  }`}
                >
                  {t("iam.actionWrite")}
                </button>
              </div>
            }
          >
            <div className="flex flex-wrap gap-2">
              {(profile?.bindings ?? []).map((b) => (
                <div
                  key={b.id}
                  className="inline-flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs ring-1 ring-slate-200/70"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
                  <span className="font-mono text-[11px] text-slate-500">
                    {b.subjectType}#{b.subjectId}
                  </span>
                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-700">
                    {b.roleCode}
                  </span>
                  <span className="font-mono text-[11px] text-emerald-700">
                    {b.scopeType}({b.scopeValue})
                  </span>
                </div>
              ))}
            </div>
          </FormlessCard>

          {data && (
            <FormlessCard
              title={t("iam.recordsTitle")}
              subtitle={`${t("iam.latency")}: ${data.queryLatencyMs.toFixed(2)} ms · Tenant #${data.tenantId} · User: ${data.username}`}
              headerRight={
                <StatusBadge tone={data.allowed ? "ok" : "error"}>
                  {data.allowed ? t("iam.allowed") : t("iam.denied")}
                </StatusBadge>
              }
            >
              {!data.allowed ? (
                <div className="flex items-start gap-3 rounded-2xl bg-rose-50 p-4 text-xs text-rose-800 ring-1 ring-rose-200">
                  <ShieldAlert className="h-5 w-5 shrink-0 text-rose-600" />
                  <div>
                    <div className="font-semibold">{t("iam.denied")}</div>
                    <div className="mt-1 font-mono text-[11px]">{data.denyReason}</div>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-medium text-slate-500">{t("iam.branches")}:</span>
                    {data.activeScopeBranches.map((br, i) => (
                      <code
                        key={i}
                        className="rounded-lg bg-indigo-50 px-2 py-0.5 font-mono text-[11px] text-indigo-700"
                      >
                        {br}
                      </code>
                    ))}
                  </div>

                  {data.records.length === 0 ? (
                    <div className="rounded-xl bg-slate-50 p-4 text-xs text-slate-500">{t("iam.noRecords")}</div>
                  ) : (
                    <div className="space-y-2.5">
                      {data.records.map((rec) => (
                        <div
                          key={rec.id}
                          className="rounded-2xl bg-slate-50/90 p-3.5 ring-1 ring-slate-200/70 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <code className="rounded bg-white px-2 py-0.5 font-mono text-xs font-bold text-slate-900 ring-1 ring-slate-200">
                                {rec.recordNo}
                              </code>
                              <span className="text-sm font-semibold text-slate-900">
                                {locale === "zh-CN" ? rec.titleZhCn : rec.titleEnUs}
                              </span>
                            </div>
                            <StatusBadge tone={rec.state === "CLOSED" ? "neutral" : "info"}>
                              {rec.state}
                            </StatusBadge>
                          </div>

                          <div className="flex flex-wrap gap-2 text-[11px] font-mono text-slate-500">
                            <span>ORG: {rec.orgPath}</span>
                            <span>· REGION: {rec.siteRegion}</span>
                            <span>· SG: #{rec.supportGroupId}</span>
                            <span>· CMDB: {rec.cmdbClassPath}</span>
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 border-t border-slate-200/60 pt-2 text-xs">
                            <div className="flex items-center justify-between rounded-xl bg-white px-3 py-1.5 ring-1 ring-slate-200/60">
                              <span className="flex items-center gap-1.5 text-slate-500">
                                {rec.fieldPolicies?.owner_phone === "MASK" ? (
                                  <Lock className="h-3.5 w-3.5 text-amber-600" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5 text-emerald-600" />
                                )}
                                {t("iam.phone")}
                              </span>
                              <span className="font-mono font-semibold text-slate-900">
                                {rec.ownerPhone}{" "}
                                <span className="text-[10px] text-indigo-600">
                                  [{rec.fieldPolicies?.owner_phone}]
                                </span>
                              </span>
                            </div>
                            <div className="flex items-center justify-between rounded-xl bg-white px-3 py-1.5 ring-1 ring-slate-200/60">
                              <span className="flex items-center gap-1.5 text-slate-500">
                                {rec.fieldPolicies?.internal_cost === "MASK" ? (
                                  <Lock className="h-3.5 w-3.5 text-amber-600" />
                                ) : (
                                  <Eye className="h-3.5 w-3.5 text-emerald-600" />
                                )}
                                {t("iam.cost")}
                              </span>
                              <span className="font-mono font-semibold text-slate-900">
                                {rec.internalCost}{" "}
                                <span className="text-[10px] text-indigo-600">
                                  [{rec.fieldPolicies?.internal_cost}]
                                </span>
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <details className="rounded-xl bg-slate-900 p-3 text-slate-200">
                    <summary className="flex cursor-pointer items-center gap-2 text-xs font-medium text-sky-300">
                      <Code2 className="h-3.5 w-3.5" />
                      <span>{t("iam.cteSql")}</span>
                    </summary>
                    <pre className="mt-2 overflow-x-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-emerald-300">
                      {data.compiledCteSql}
                    </pre>
                  </details>
                </div>
              )}
            </FormlessCard>
          )}
        </>
      )}

      {/* CREATE ROLE MODAL WITH STRUCTURED MODULE & PERMISSION MATRIX */}
      {createRoleOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleCreateRole} className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{isZh ? "新建系统角色（按模块及权限配置）" : "Create Custom Role"}</h3>
              <button type="button" onClick={() => setCreateRoleOpen(false)} className="cursor-pointer">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "角色编码 *" : "Role Code *"}</span>
                <input
                  required
                  value={newRoleCode}
                  onChange={(e) => setNewRoleCode(e.target.value)}
                  placeholder="CHANGE_MANAGER"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono uppercase"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "角色名称 *" : "Role Name *"}</span>
                <input
                  required
                  value={newRoleNameZh}
                  onChange={(e) => setNewRoleNameZh(e.target.value)}
                  placeholder="变更经理"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "职责描述" : "Description"}</span>
              <input
                value={newRoleDescZh}
                onChange={(e) => setNewRoleDescZh(e.target.value)}
                placeholder="负责变更审核与发布窗口排期，仅查看 CMDB 资产..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2"
              />
            </label>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800">{isZh ? "勾选该角色的模块与操作权限" : "Configure Module Permissions"}</span>
                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <button type="button" onClick={() => applyCreatePreset("ALL_FULL")} className="rounded-lg bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer">全选</button>
                  <button type="button" onClick={() => applyCreatePreset("OPS_RW")} className="rounded-lg bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer">运维读写</button>
                  <button type="button" onClick={() => applyCreatePreset("ALL_VIEW")} className="rounded-lg bg-sky-50 px-2 py-0.5 font-semibold text-sky-700 hover:bg-sky-100 cursor-pointer">全部只读</button>
                  <button type="button" onClick={() => applyCreatePreset("CLEAR")} className="rounded-lg bg-slate-200 px-2 py-0.5 font-semibold text-slate-600 hover:bg-slate-300 cursor-pointer">清空</button>
                </div>
              </div>
              <div className="max-h-64 overflow-y-auto rounded-lg bg-white ring-1 ring-slate-200 divide-y divide-slate-100">
                <div className="sticky top-0 z-10 grid grid-cols-12 bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-600">
                  <span className="col-span-6">{isZh ? "功能模块" : "Module"}</span>
                  <span className="col-span-2 text-center">{isZh ? "查看" : "View"}</span>
                  <span className="col-span-2 text-center">{isZh ? "新增" : "Create"}</span>
                  <span className="col-span-2 text-center">{isZh ? "修改" : "Edit"}</span>
                </div>
                {groupedModules.map((grp) => (
                  <div key={grp.id}>
                    <div className="bg-slate-50 px-3 py-1 text-[10px] font-bold text-slate-500">
                      {grp.portalLabel} · {grp.groupLabel}
                    </div>
                    {grp.items.map((m) => {
                      const p = createPerms[m.key] ?? { moduleKey: m.key, canView: false, canCreate: false, canEdit: false };
                      return (
                        <div key={m.key} className="grid grid-cols-12 items-center px-3 py-1.5 hover:bg-indigo-50/30">
                          <span className="col-span-6 truncate pr-2 font-medium text-slate-800">
                            {isZh ? m.nameZh : m.nameEn}
                          </span>
                          <label className="col-span-2 flex justify-center cursor-pointer">
                            <input type="checkbox" checked={p.canView} onChange={() => toggleCreateCell(m.key, "canView")} className="h-4 w-4 accent-indigo-600 cursor-pointer" />
                          </label>
                          <label className="col-span-2 flex justify-center cursor-pointer">
                            <input type="checkbox" checked={p.canCreate} onChange={() => toggleCreateCell(m.key, "canCreate")} className="h-4 w-4 accent-emerald-600 cursor-pointer" />
                          </label>
                          <label className="col-span-2 flex justify-center cursor-pointer">
                            <input type="checkbox" checked={p.canEdit} onChange={() => toggleCreateCell(m.key, "canEdit")} className="h-4 w-4 accent-amber-600 cursor-pointer" />
                          </label>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateRoleOpen(false)}
                className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
              <button
                type="submit"
                className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                {isZh ? "创建角色并保存权限" : "Create & Save Permissions"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
