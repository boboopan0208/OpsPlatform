import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CheckCircle2, ExternalLink, KeyRound, Lock, LogOut, ShieldCheck, UserCheck, X } from "lucide-react";
import { BilingualText, StatusBadge } from "@opsplatform/formless-ui";
import {
  changeMyPassword,
  fetchDemoAccounts,
  fetchOIDCProviders,
  loginWithCredentials,
  logoutSession,
  type DemoAccountItem,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

export function AuthSwitchModal() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, authModalOpen, setAuthSession, clearAuthSession, setAuthModalOpen } =
    useShellStore();
  const isZh = locale === "zh-CN";

  const [tenantCode, setTenantCode] = useState("demo");
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  // Change own password state
  const [pwdTabOpen, setPwdTabOpen] = useState(false);
  const [curPwd, setCurPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [changingPwd, setChangingPwd] = useState(false);

  const demoAccountsQuery = useQuery({
    queryKey: ["demo-accounts"],
    queryFn: () => fetchDemoAccounts(),
    enabled: authModalOpen,
  });

  const oidcQuery = useQuery({
    queryKey: ["oidc-providers", accessToken],
    queryFn: () => fetchOIDCProviders(accessToken!),
    enabled: authModalOpen && Boolean(accessToken),
  });

  if (!authModalOpen) return null;

  const doLogin = async (tCode: string, user: string, pass: string, fromQuick = false) => {
    setLoading(true);
    setErrorMsg(null);
    setOkMsg(null);
    try {
      const res = await loginWithCredentials(tCode, user, pass);
      queryClient.clear();
      setAuthSession(res.data.accessToken, res.data.profile);
    } catch (err) {
      if (fromQuick) {
        setTenantCode(tCode);
        setUsername(user);
        setPassword("");
        setErrorMsg(
          isZh
            ? `账号 ${user}@${tCode} 的密码已不是默认初始密码 admin，请在下方输入该账号当前密码登录。`
            : `Password for ${user}@${tCode} was changed from 'admin'. Enter its current password below.`,
        );
      } else {
        setErrorMsg(
          isZh
            ? "账号或密码验证失败，请核对租户代码、用户名与密码（默认初始密码为 admin）。"
            : err instanceof Error
              ? err.message
              : "Login failed",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLogin = (acc: DemoAccountItem) => {
    void doLogin(acc.tenantCode, acc.username, acc.demoHint || "admin", true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void doLogin(tenantCode, username, password, false);
  };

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
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-900/10">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">{t("authModal.title")}</h2>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">{t("authModal.subtitle")}</p>
          </div>
          <div className="flex items-center gap-1.5">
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
                  <span>{isZh ? "退出登录" : "Logout"}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setAuthModalOpen(false)}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              aria-label={t("authModal.close")}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
            {errorMsg}
          </div>
        )}
        {okMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>{okMsg}</span>
          </div>
        )}

        {pwdTabOpen && accessToken && (
          <form onSubmit={handleChangePassword} className="mt-4 rounded-2xl bg-indigo-50/50 p-4 ring-1 ring-indigo-200/80 space-y-3 text-xs">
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

        {/* 1-Click M1 Demo Personas */}
        <div className="mt-5">
          <div className="mb-2.5 flex items-center gap-2 text-xs font-semibold text-slate-700">
            <UserCheck className="h-4 w-4 text-indigo-600" />
            <span>{t("authModal.quickPersonas")}</span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {(demoAccountsQuery.data?.data.accounts ?? []).map((acc) => {
              const isCurrent =
                profile?.tenantCode === acc.tenantCode && profile?.username === acc.username;
              return (
                <button
                  key={`${acc.tenantCode}-${acc.username}`}
                  type="button"
                  disabled={loading}
                  onClick={() => handleQuickLogin(acc)}
                  className={`flex flex-col items-start rounded-2xl p-3.5 text-left transition cursor-pointer ring-1 ${
                    isCurrent
                      ? "bg-indigo-50/70 ring-indigo-500/40"
                      : "bg-slate-50/80 ring-slate-200/70 hover:bg-indigo-50/40 hover:ring-indigo-300"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {acc.username}{" "}
                      <span className="font-mono text-[11px] font-normal text-slate-500">
                        @{acc.tenantCode} (#{acc.tenantId})
                      </span>
                    </span>
                    {isCurrent && <StatusBadge tone="ok">{t("authModal.current")}</StatusBadge>}
                  </div>
                  <BilingualText
                    value={acc.roleSummary}
                    locale={locale}
                    className="mt-1 text-xs text-slate-700"
                  />
                  <code className="mt-2 rounded bg-white px-1.5 py-0.5 text-[10px] font-mono text-indigo-700 ring-1 ring-slate-200/70">
                    {acc.scopeHint}
                  </code>
                </button>
              );
            })}
          </div>
        </div>

        {/* Manual Credential Login */}
        <form onSubmit={handleSubmit} className="mt-6 rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/70">
          <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-slate-700">
            <KeyRound className="h-4 w-4 text-slate-600" />
            <span>{t("authModal.manualLogin")}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-xs">
              <span className="text-slate-500">{t("authModal.tenantCode")}</span>
              <input
                value={tenantCode}
                onChange={(e) => setTenantCode(e.target.value)}
                className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-500">{t("authModal.username")}</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-500">{t("authModal.password")}</span>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-xl bg-white px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              disabled={loading}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
            >
              {loading ? t("authModal.loggingIn") : t("authModal.loginBtn")}
            </button>
          </div>
        </form>

        {/* Tenant OIDC Providers */}
        {(oidcQuery.data?.data.providers.length ?? 0) > 0 && (
          <div className="mt-5 rounded-2xl bg-indigo-50/40 p-4 ring-1 ring-indigo-200/60">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-indigo-900">
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              <span>{t("authModal.oidcTitle")}</span>
            </div>
            <div className="space-y-2">
              {oidcQuery.data?.data.providers.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 text-xs ring-1 ring-indigo-100"
                >
                  <div>
                    <BilingualText value={p.displayName} locale={locale} className="font-semibold text-slate-900" />
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {p.issuerUrl} · client_id={p.clientId}
                    </div>
                  </div>
                  <a
                    href={p.authorizationUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
                  >
                    <span>{t("authModal.oidcOpenUrl")}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
