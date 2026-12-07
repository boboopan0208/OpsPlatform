import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Clock,
  Layers,
  Lock,
  LogOut,
  Mail,
  Shield,
  ShieldCheck,
  UserCircle2,
  X,
} from "lucide-react";
import { BilingualText, StatusBadge } from "@opsplatform/formless-ui";
import { changeMyPassword, logoutSession } from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

const MODULE_LABELS: Record<string, { zh: string; en: string }> = {
  portal: { zh: "最终用户自助门户", en: "End-User Portal" },
  requests: { zh: "服务请求", en: "Service Requests" },
  incidents: { zh: "事件管理", en: "Incidents" },
  changes: { zh: "变更管理", en: "Changes" },
  cmdb: { zh: "CMDB 资产管理", en: "CMDB & Topology" },
  reports: { zh: "统计报表", en: "Reports" },
  ai_rca: { zh: "AI 与拓扑 RCA", en: "AI & Topology RCA" },
  workflow: { zh: "流程引擎", en: "Workflow Engine" },
  catalog_admin: { zh: "目录配置", en: "Catalog Config" },
  cmdb_admin: { zh: "CMDB 管理后台", en: "CMDB Class Admin" },
  vibecoding: { zh: "Vibecoding 工厂", en: "Vibecoding Studio" },
  org: { zh: "组织与时区", en: "Org & Timezone" },
  calendar: { zh: "工作日历", en: "Work Calendars" },
  iam: { zh: "零信任权限", en: "Zero-Trust IAM" },
  superadmin: { zh: "超级管理员", en: "Super Admin" },
  ad_sync: { zh: "活动目录接入", en: "AD / AAD Sync" },
  notify_config: { zh: "通知引擎配置", en: "Notify Engine" },
  ai_models: { zh: "模型配置", en: "Model Config" },
  ai_usage: { zh: "模型用量统计", en: "Token Usage" },
  posture: { zh: "平台运行总览", en: "Platform Overview" },
};

export function AuthSwitchModal() {
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, authModalOpen, clearAuthSession, setAuthModalOpen } =
    useShellStore();
  const isZh = locale === "zh-CN";

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  // Change own password state
  const [pwdTabOpen, setPwdTabOpen] = useState(false);
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [changingPwd, setChangingPwd] = useState(false);

  const authorizedModules = useMemo(() => {
    const perms = profile?.modulePermissions ?? {};
    return Object.values(perms).filter((p) => p.canView || p.canCreate || p.canEdit);
  }, [profile?.modulePermissions]);

  const distinctRoles = useMemo(() => {
    const map = new Map<string, { roleCode: string; scopes: string[] }>();
    for (const b of profile?.bindings ?? []) {
      const existing = map.get(b.roleCode);
      const scopeText = `${b.scopeType}(${b.scopeValue})`;
      if (existing) {
        if (!existing.scopes.includes(scopeText)) existing.scopes.push(scopeText);
      } else {
        map.set(b.roleCode, { roleCode: b.roleCode, scopes: [scopeText] });
      }
    }
    return Array.from(map.values());
  }, [profile?.bindings]);

  if (!authModalOpen) return null;

  const handleLogout = async () => {
    if (accessToken) {
      await logoutSession(accessToken).catch(() => {});
    }
    queryClient.clear();
    clearAuthSession();
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setOkMsg(null);
    if (!accessToken) return;
    if (newPwd.trim().length < 4) {
      setErrorMsg(isZh ? "新密码长度不能少于 4 位。" : "New password must be at least 4 characters.");
      return;
    }
    if (newPwd !== confirmPwd) {
      setErrorMsg(isZh ? "两次输入的新密码不一致。" : "Passwords do not match.");
      return;
    }
    setChangingPwd(true);
    try {
      await changeMyPassword(accessToken, curPwd, newPwd);
      setCurPwd("");
      setNewPwd("");
      setConfirmPwd("");
      setPwdTabOpen(false);
      setOkMsg(isZh ? "密码修改成功！下次登录请使用新密码。" : "Password updated successfully.");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : isZh ? "修改密码失败" : "Change password failed");
    } finally {
      setChangingPwd(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-900/10 space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200/80">
              <UserCircle2 className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight text-slate-900">
                {isZh ? "当前账号与授权总览" : "Account & Effective Permissions"}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {isZh
                  ? "账号无需选择或切换角色，系统已自动合并您所具备的全部角色权限并展示全部授权模块与数据"
                  : "No role switching needed — all roles and authorized modules are merged automatically."}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {accessToken && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPwdTabOpen((v) => !v);
                    setErrorMsg(null);
                    setOkMsg(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5 text-indigo-600" />
                  <span>{isZh ? "修改密码" : "Password"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>{isZh ? "退出登录" : "Sign Out"}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setAuthModalOpen(false)}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
            {errorMsg}
          </div>
        )}
        {okMsg && (
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{okMsg}</span>
          </div>
        )}

        {/* Change Password Drawer */}
        {pwdTabOpen && accessToken && (
          <form onSubmit={handleChangePassword} className="rounded-2xl bg-indigo-50/50 p-4 ring-1 ring-indigo-200/80 space-y-3 text-xs">
            <div className="font-bold text-indigo-900 flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5" />
              <span>{isZh ? `修改当前账号密码 (${profile?.username ?? ""})` : "Change My Password"}</span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <label className="block">
                <span className="text-slate-600">{isZh ? "当前密码 *" : "Current Password *"}</span>
                <input
                  required
                  type="password"
                  value={curPwd}
                  onChange={(e) => setCurPwd(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-mono ring-1 ring-slate-200"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">{isZh ? "新密码 *" : "New Password *"}</span>
                <input
                  required
                  type="password"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-mono ring-1 ring-slate-200"
                />
              </label>
              <label className="block">
                <span className="text-slate-600">{isZh ? "确认新密码 *" : "Confirm Password *"}</span>
                <input
                  required
                  type="password"
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="mt-1 w-full rounded-xl bg-white px-3 py-2 font-mono ring-1 ring-slate-200"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPwdTabOpen(false)}
                className="rounded-lg bg-white px-3 py-1.5 text-slate-600 ring-1 ring-slate-200 cursor-pointer"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={changingPwd}
                className="rounded-lg bg-indigo-600 px-3.5 py-1.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                {changingPwd ? (isZh ? "保存中..." : "Saving...") : isZh ? "确认修改密码" : "Update Password"}
              </button>
            </div>
          </form>
        )}

        {/* Current Identity Card */}
        {profile && (
          <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200/80 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-900">
                  <BilingualText value={profile.displayName} locale={locale} />
                </span>
                <code className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700 ring-1 ring-slate-200">
                  @{profile.username}
                </code>
                <StatusBadge tone="ok">{isZh ? `租户 ${profile.tenantCode} (#${profile.tenantId})` : `Tenant ${profile.tenantCode}`}</StatusBadge>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
              {profile.email && (
                <span className="inline-flex items-center gap-1">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  <span>{profile.email}</span>
                </span>
              )}
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                <span>
                  {isZh ? "当前时区：" : "Timezone: "}
                  {profile.timezoneResolved.effectiveTimezone} ({profile.timezoneResolved.utcOffset})
                </span>
              </span>
            </div>
          </div>
        )}

        {/* All Assigned Roles & Data Scopes (Union) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-800">
            <span className="inline-flex items-center gap-1.5">
              <Shield className="h-4 w-4 text-indigo-600" />
              <span>{isZh ? `当前账号拥有的全部角色（共 ${distinctRoles.length} 个）` : `Assigned Roles (${distinctRoles.length})`}</span>
            </span>
            <span className="text-[11px] font-normal text-slate-400">
              {isZh ? "多角色权限自动取并集生效" : "Auto-merged union"}
            </span>
          </div>
          {distinctRoles.length === 0 ? (
            <div className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500">
              {isZh ? "暂无显式角色绑定" : "No roles assigned"}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {distinctRoles.map((r) => (
                <div
                  key={r.roleCode}
                  className="flex items-center justify-between gap-2 rounded-xl bg-indigo-50/60 px-3.5 py-2.5 text-xs ring-1 ring-indigo-200/70"
                >
                  <div className="flex items-center gap-1.5 font-bold text-indigo-900">
                    <ShieldCheck className="h-4 w-4 text-indigo-600 shrink-0" />
                    <span className="font-mono">{r.roleCode}</span>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1">
                    {r.scopes.map((sc) => (
                      <code key={sc} className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">
                        {sc}
                      </code>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* All Authorized Modules & Permissions (Merged Union) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold text-slate-800">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-4 w-4 text-emerald-600" />
              <span>{isZh ? `已授权的功能模块与操作权限（共 ${authorizedModules.length} 个模块）` : `Authorized Modules (${authorizedModules.length})`}</span>
            </span>
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 max-h-56 overflow-y-auto rounded-2xl bg-slate-50/70 p-2.5 ring-1 ring-slate-200/70">
            {authorizedModules.map((p) => {
              const meta = MODULE_LABELS[p.moduleKey];
              const label = meta ? (isZh ? meta.zh : meta.en) : p.moduleKey;
              return (
                <div
                  key={p.moduleKey}
                  className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-slate-200/70"
                >
                  <span className="font-semibold text-slate-800 truncate">{label}</span>
                  <div className="flex items-center gap-1 shrink-0 text-[10px] font-semibold">
                    {p.canView && <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-700">{isZh ? "查看" : "View"}</span>}
                    {p.canCreate && <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">{isZh ? "新增" : "Create"}</span>}
                    {p.canEdit && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-700">{isZh ? "修改" : "Edit"}</span>}
                  </div>
                </div>
              );
            })}
            {authorizedModules.length === 0 && (
              <div className="col-span-2 py-4 text-center text-xs text-slate-400">
                {isZh ? "当前角色暂无模块权限，请联系系统管理员配置。" : "No module permissions configured."}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
