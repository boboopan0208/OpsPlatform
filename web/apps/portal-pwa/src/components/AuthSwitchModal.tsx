import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ExternalLink, KeyRound, ShieldCheck, UserCheck, X } from "lucide-react";
import { BilingualText, StatusBadge } from "@opsplatform/formless-ui";
import {
  fetchDemoAccounts,
  fetchOIDCProviders,
  loginWithCredentials,
  type DemoAccountItem,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

export function AuthSwitchModal() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, authModalOpen, setAuthSession, setAuthModalOpen } = useShellStore();

  const [tenantCode, setTenantCode] = useState("demo");
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("Admin@2026");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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

  const doLogin = async (tCode: string, user: string, pass: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await loginWithCredentials(tCode, user, pass);
      setAuthSession(res.data.accessToken, res.data.profile);
      void queryClient.invalidateQueries();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLogin = (acc: DemoAccountItem) => {
    void doLogin(acc.tenantCode, acc.username, acc.demoHint);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void doLogin(tenantCode, username, password);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-900/10">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">{t("authModal.title")}</h2>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">{t("authModal.subtitle")}</p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label={t("authModal.close")}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            {errorMsg}
          </div>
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
