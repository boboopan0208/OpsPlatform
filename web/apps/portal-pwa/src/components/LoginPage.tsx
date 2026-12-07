import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserCheck } from "lucide-react";
import { BilingualText } from "@opsplatform/formless-ui";
import {
  fetchDemoAccounts,
  loginWithCredentials,
  type DemoAccountItem,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

export function LoginPage() {
  const queryClient = useQueryClient();
  const { locale, setLocale, setAuthSession } = useShellStore();
  const isZh = locale === "zh-CN";

  const [tenantCode, setTenantCode] = useState("demo");
  const [username, setUsername] = useState("admin");
  const [password, setPassword] = useState("admin");
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [showQuick, setShowQuick] = useState(false);

  const demoAccountsQuery = useQuery({
    queryKey: ["demo-accounts-login"],
    queryFn: () => fetchDemoAccounts(),
  });

  const doLogin = async (tCode: string, user: string, pass: string) => {
    setErrMsg(null);
    if (!tCode.trim() || !user.trim() || !pass) {
      setErrMsg(isZh ? "请输入租户代码、用户名与密码。" : "Tenant code, username and password are required.");
      return;
    }
    setLoading(true);
    try {
      const res = await loginWithCredentials(tCode.trim(), user.trim(), pass);
      queryClient.clear();
      setAuthSession(res.data.accessToken, res.data.profile);
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      if (raw.includes("401") || raw.includes("invalid tenant")) {
        setErrMsg(
          isZh
            ? "账号或密码验证失败，请核对租户代码、用户名及密码（系统默认初始密码为 admin）。"
            : "Invalid tenant code, username, or password (default initial password: admin).",
        );
      } else {
        setErrMsg(raw || (isZh ? "登录失败，请检查服务是否已启动。" : "Login failed."));
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void doLogin(tenantCode, username, password);
  };

  const handleQuickFill = (acc: DemoAccountItem) => {
    setTenantCode(acc.tenantCode);
    setUsername(acc.username);
    setPassword(acc.demoHint || "admin");
    setErrMsg(null);
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-4">
      <div className="w-full max-w-4xl grid grid-cols-1 overflow-hidden rounded-3xl bg-white shadow-2xl ring-1 ring-white/15 lg:grid-cols-12">
        {/* Left Brand Showcase */}
        <div className="lg:col-span-5 bg-gradient-to-br from-indigo-600 via-indigo-700 to-slate-900 p-8 text-white flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold backdrop-blur-xs">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
              <span>OpsPlatform Enterprise AIOps</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight leading-snug">
              {isZh ? "轻量级企业智能运维服务管理平台" : "Enterprise AIOps Service Platform"}
            </h1>
            <p className="text-xs text-indigo-100/90 leading-relaxed">
              {isZh
                ? "三门户角色隔离架构（最终用户门户 · 运维工作台 · 系统管理控制台），统一身份认证与五层零信任数据隔离。"
                : "Role-separated 3-portal architecture with unified authentication and five-layer zero-trust data isolation."}
            </p>
          </div>

          <div className="space-y-2.5 text-[11px] text-indigo-100/90">
            <div className="rounded-2xl bg-white/10 p-3.5 space-y-1.5">
              <div className="font-bold text-white flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-sky-300" />
                <span>{isZh ? "初始账号安全提示" : "Default Account Note"}</span>
              </div>
              <p className="leading-relaxed">
                {isZh
                  ? "系统现有人员默认密码已统一初始化为 admin，登录后可在右上角「修改密码」随时更新个人密码。"
                  : "All initial demo accounts default to password 'admin'. You can change your password anytime after sign-in."}
              </p>
            </div>
            <div className="flex items-center justify-between pt-2 text-[10px] text-indigo-200/75">
              <span>Zero-Trust JWT · AD/AAD · OIDC</span>
              <button
                type="button"
                onClick={() => setLocale(isZh ? "en-US" : "zh-CN")}
                className="rounded-lg bg-white/10 px-2 py-1 font-semibold text-white hover:bg-white/20 cursor-pointer"
              >
                {isZh ? "EN" : "中文"}
              </button>
            </div>
          </div>
        </div>

        {/* Right Login Form */}
        <div className="lg:col-span-7 p-7 sm:p-9 space-y-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isZh ? "欢迎登录 OpsPlatform" : "Sign in to OpsPlatform"}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {isZh ? "请输入您的租户代码与企业账号密码，登录后自动合并展示您全部角色对应的模块与数据" : "Enter your tenant code and credentials — all authorized modules across your roles load automatically"}
            </p>
          </div>

          {errMsg && (
            <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
              {errMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "租户代码 (Tenant)" : "Tenant Code"}</span>
                <input
                  required
                  value={tenantCode}
                  onChange={(e) => setTenantCode(e.target.value)}
                  placeholder="demo"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "用户名 (Username)" : "Username"}</span>
                <input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="font-semibold text-slate-700">{isZh ? "登录密码 (Password)" : "Password"}</span>
              <div className="relative">
                <input
                  required
                  type={showPwd ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-3.5 pr-10 py-2.5 font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Toggle password visibility"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              disabled={loading}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition cursor-pointer"
            >
              <KeyRound className="h-4 w-4" />
              <span>{loading ? (isZh ? "正在验证身份..." : "Signing in...") : isZh ? "安全登录" : "Sign In"}</span>
            </button>
          </form>

          {/* Quick Demo Account Selector (fills credentials; click Login or double-click) */}
          <div className="border-t border-slate-100 pt-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setShowQuick((v) => !v)}
                className="inline-flex items-center gap-1.5 font-semibold text-slate-600 hover:text-indigo-700 cursor-pointer"
              >
                <UserCheck className="h-3.5 w-3.5 text-indigo-600" />
                <span>{isZh ? "测试账号快速填入（默认密码 admin，点击展开）" : "Quick-fill test accounts (default password: admin)"}</span>
              </button>
            </div>

            {showQuick && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {(demoAccountsQuery.data?.data.accounts ?? []).map((acc) => {
                  const selected = username === acc.username && tenantCode === acc.tenantCode;
                  return (
                    <button
                      key={`${acc.tenantCode}-${acc.username}`}
                      type="button"
                      onClick={() => handleQuickFill(acc)}
                      className={`rounded-xl p-2 text-left text-[11px] transition cursor-pointer ring-1 ${
                        selected
                          ? "bg-indigo-50 ring-indigo-500 text-indigo-900"
                          : "bg-slate-50/80 ring-slate-200/80 hover:bg-white text-slate-700"
                      }`}
                    >
                      <div className="font-mono font-bold truncate">
                        {acc.username}
                        <span className="font-normal text-slate-400">@{acc.tenantCode}</span>
                      </div>
                      <BilingualText value={acc.roleSummary} locale={locale} className="mt-0.5 block truncate text-[10px] text-slate-500" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
