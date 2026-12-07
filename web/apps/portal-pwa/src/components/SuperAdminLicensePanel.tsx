import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Copy,
  Crown,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  activateAdminLicense,
  fetchAdminLicenses,
  generateAdminLicense,
  loginWithCredentials,
  revokeAdminLicense,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

export function SuperAdminLicensePanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, setAuthSession } = useShellStore();
  const isZh = locale === "zh-CN";

  const isSuperAdmin = Boolean(
    profile?.bindings?.some((b) => b.roleCode === "SUPER_ADMIN"),
  );

  // Generator form state
  const [customerOrg, setCustomerOrg] = useState("微创金融科技集团（生产授权）");
  const [edition, setEdition] = useState<"ENTERPRISE" | "XINCHUANG" | "STANDARD">("ENTERPRISE");
  const [maxEngineers, setMaxEngineers] = useState<number>(50);
  const [expiryMode, setExpiryMode] = useState<"days" | "date">("days");
  const [validDays, setValidDays] = useState<number>(365);
  const [expiresDate, setExpiresDate] = useState<string>(() => {
    const d = new Date(Date.now() + 365 * 24 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [salesContact, setSalesContact] = useState("销售代表：陈经理 | 电话：400-880-2027 | 邮箱：sales@opsplatform.cn");
  const [notes, setNotes] = useState("");
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Import key state
  const [importKeyText, setImportKeyText] = useState("");

  // Quick superadmin login state
  const [switching, setSwitching] = useState(false);
  const [switchErr, setSwitchErr] = useState<string | null>(null);

  const adminQuery = useQuery({
    queryKey: ["admin-licenses", accessToken],
    queryFn: () => fetchAdminLicenses(accessToken!),
    enabled: Boolean(accessToken) && isSuperAdmin,
  });

  const handleSwitchSuperAdmin = async () => {
    setSwitching(true);
    setSwitchErr(null);
    try {
      const res = await loginWithCredentials("demo", "superadmin", "SuperAdmin@2026");
      setAuthSession(res.data.accessToken, res.data.profile);
      void queryClient.invalidateQueries();
    } catch (err) {
      setSwitchErr(err instanceof Error ? err.message : "Switch failed");
    } finally {
      setSwitching(false);
    }
  };

  const refreshLicenseQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-licenses"] });
    void queryClient.invalidateQueries({ queryKey: ["system-license-status"] });
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSubmitting(true);
    setActionBanner(null);
    try {
      const res = await generateAdminLicense(accessToken, {
        customerOrg: customerOrg.trim() || "企业授权客户",
        edition,
        maxEngineers,
        validDays: expiryMode === "days" ? validDays : undefined,
        expiresAtUtc: expiryMode === "date" ? expiresDate : undefined,
        salesContact: salesContact.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      setGeneratedKey(res.data.license.licenseKey);
      setActionBanner({
        tone: "ok",
        text: isZh
          ? `已签发并激活应用许可（运维工程师上限 ${res.data.license.maxEngineers} 人，到期日 ${res.data.license.expiresAtUtc.slice(0, 10)}）。`
          : `Issued and activated signed license (${res.data.license.maxEngineers} engineers, expires ${res.data.license.expiresAtUtc.slice(0, 10)}).`,
      });
      refreshLicenseQueries();
    } catch (err) {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "License generation failed",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickExpiredDemo = async () => {
    if (!accessToken) return;
    setSubmitting(true);
    setActionBanner(null);
    try {
      const res = await generateAdminLicense(accessToken, {
        customerOrg: customerOrg.trim() || "微创金融科技集团（到期演练）",
        edition,
        maxEngineers,
        validDays: -1,
        salesContact: salesContact.trim() || undefined,
        notes: "超级管理员一键生成已过期许可，用于验证全站到期弹窗提醒",
      });
      setGeneratedKey(res.data.license.licenseKey);
      setActionBanner({
        tone: "ok",
        text: isZh
          ? "已生成一份「已到期」的应用许可并立即生效，系统将自动弹出联系销售代表续期提醒！"
          : "Generated an expired license — global sales renewal popup will trigger immediately.",
      });
      refreshLicenseQueries();
    } catch (err) {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Failed",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateImported = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !importKeyText.trim()) return;
    setSubmitting(true);
    setActionBanner(null);
    try {
      const res = await activateAdminLicense(accessToken, importKeyText.trim());
      setImportKeyText("");
      setActionBanner({
        tone: "ok",
        text: isZh
          ? `HMAC-SHA256 验签通过并已激活！客户：${res.data.license.customerOrg}，席位：${res.data.license.maxEngineers} 名工程师。`
          : `Signature verified & license activated for ${res.data.license.customerOrg} (${res.data.license.maxEngineers} seats).`,
      });
      refreshLicenseQueries();
    } catch (err) {
      setActionBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Signature verification failed",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (id: string) => {
    if (!accessToken) return;
    await revokeAdminLicense(accessToken, id);
    setActionBanner({
      tone: "ok",
      text: isZh ? "已吊销选定许可记录。" : "License record revoked.",
    });
    refreshLicenseQueries();
  };

  const handleCopy = (val: string) => {
    void navigator.clipboard?.writeText(val);
    setCopiedKey(val);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // RBAC Gate for non-SuperAdmin users
  if (!isSuperAdmin) {
    return (
      <FormlessCard className="mx-auto max-w-2xl p-8 text-center space-y-5">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 ring-1 ring-amber-200">
          <Crown className="h-7 w-7" />
        </div>
        <div className="space-y-2">
          <h2 className="text-xl font-bold text-slate-900">
            {isZh ? "平台超级管理员入口（应用许可治理中心）" : "Platform Super Admin Portal (License Governance)"}
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed max-w-lg mx-auto">
            {isZh
              ? "应用许可签发、运维工程师席位配额与有效期管理受零信任 RBAC 严格保护，仅限具备 SUPER_ADMIN 角色的超级管理员账号访问。"
              : "Application license issuance, engineer seat quotas, and validity governance require SUPER_ADMIN privileges."}
          </p>
        </div>

        {switchErr && (
          <div className="rounded-xl bg-rose-50 px-4 py-2.5 text-xs text-rose-700 ring-1 ring-rose-200">
            {switchErr}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={switching}
            onClick={() => void handleSwitchSuperAdmin()}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 cursor-pointer"
          >
            <Crown className="h-4 w-4 text-amber-400" />
            <span>
              {switching
                ? isZh ? "正在切换超级管理员..." : "Switching..."
                : isZh ? "一键切换为超级管理员 (superadmin)" : "1-Click Sign In as Super Admin"}
            </span>
          </button>
        </div>
        <div className="text-[11px] font-mono text-slate-400">
          Demo Super Admin: superadmin@demo / SuperAdmin@2026 (SUPER_ADMIN)
        </div>
      </FormlessCard>
    );
  }

  const st = adminQuery.data?.data.status;
  const licenses = adminQuery.data?.data.licenses ?? [];
  const seatPct =
    st && st.maxEngineers > 0 ? Math.min(100, Math.round((st.usedEngineers * 100) / st.maxEngineers)) : 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-6 py-4 text-white shadow-md">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40">
            <Crown className="h-6 w-6" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold">
                {isZh ? "超级管理员中心 · 应用许可签发与授权治理" : "Super Admin Center · Application License Governance"}
              </h2>
              <span className="rounded-md bg-amber-400/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                SUPER_ADMIN
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-300">
              {isZh
                ? "基于 HMAC-SHA256 签名签发离线防篡改应用许可，精细管控运维工程师席位数与许可有效期。"
                : "Issue HMAC-SHA256 tamper-proof offline licenses controlling engineer seat limits and validity windows."}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={refreshLicenseQueries}
          className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${adminQuery.isFetching ? "animate-spin" : ""}`} />
          <span>{isZh ? "刷新状态" : "Refresh"}</span>
        </button>
      </div>

      {actionBanner && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-medium ring-1 ${
            actionBanner.tone === "ok"
              ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
              : "bg-rose-50 text-rose-800 ring-rose-200"
          }`}
        >
          {actionBanner.text}
        </div>
      )}

      {/* Top 4 Live License KPI Cards */}
      {st && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <FormlessCard className="p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{isZh ? "当前许可状态" : "License Status"}</span>
              {st.expired ? (
                <ShieldAlert className="h-4 w-4 text-rose-600" />
              ) : (
                <ShieldCheck className="h-4 w-4 text-emerald-600" />
              )}
            </div>
            <div className="flex items-center gap-2 pt-1">
              <StatusBadge
                tone={
                  st.status === "VALID"
                    ? "ok"
                    : st.status === "EXPIRED" || st.status === "UNLICENSED"
                      ? "error"
                      : "warn"
                }
              >
                {st.status}
              </StatusBadge>
              <span className="text-xs font-semibold text-slate-800">{st.edition || "—"}</span>
            </div>
            <div className="text-[11px] text-slate-500 truncate">{st.customerOrg || "—"}</div>
          </FormlessCard>

          <FormlessCard className="p-4 space-y-2">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{isZh ? "运维工程师席位配额" : "Engineer Seats"}</span>
              <Users className="h-4 w-4 text-indigo-600" />
            </div>
            <div className="text-lg font-bold text-slate-900">
              {st.usedEngineers} <span className="text-xs font-normal text-slate-400">/ {st.maxEngineers} {isZh ? "名" : "seats"}</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${st.seatExceeded ? "bg-rose-600" : "bg-indigo-600"}`}
                style={{ width: `${seatPct}%` }}
              />
            </div>
          </FormlessCard>

          <FormlessCard className="p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{isZh ? "许可有效期倒计时" : "Validity Countdown"}</span>
              <CalendarClock className="h-4 w-4 text-amber-600" />
            </div>
            <div className={`text-lg font-bold ${st.expired ? "text-rose-700" : "text-slate-900"}`}>
              {st.expired
                ? isZh ? `已到期 ${Math.abs(st.daysRemaining)} 天` : `Expired ${Math.abs(st.daysRemaining)}d ago`
                : isZh ? `剩余 ${st.daysRemaining} 天` : `${st.daysRemaining} days left`}
            </div>
            <div className="font-mono text-[11px] text-slate-500">
              {st.expiresAtUtc ? st.expiresAtUtc.slice(0, 10) + " UTC" : "—"}
            </div>
          </FormlessCard>

          <FormlessCard className="p-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>{isZh ? "到期提醒与销售代表" : "Sales Representative"}</span>
              <AlertTriangle className="h-4 w-4 text-sky-600" />
            </div>
            <div className="text-xs font-medium text-slate-800 leading-relaxed line-clamp-2">
              {st.salesContact}
            </div>
            <div className="text-[11px] text-slate-400">
              <BilingualText value={st.alertTitle} locale={locale} />
            </div>
          </FormlessCard>
        </div>
      )}

      {/* Main 2-Column Workspace: Generator + Import/Verify */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* Left: License Generator */}
        <FormlessCard
          className="lg:col-span-7 p-5"
          title={isZh ? "生成新的应用许可（HMAC-SHA256 签名）" : "Generate New Application License"}
          subtitle={
            isZh
              ? "配置授权客户、运维工程师数量上限与有效期，签发后立即激活并生成防篡改密钥"
              : "Configure customer org, engineer seat quota, and expiry window"
          }
        >
          <form onSubmit={handleGenerate} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-medium text-slate-700">{isZh ? "被授权企业 / 客户名称 *" : "Customer Organization *"}</span>
                <input
                  required
                  value={customerOrg}
                  onChange={(e) => setCustomerOrg(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>

              <label className="block">
                <span className="font-medium text-slate-700">{isZh ? "许可版本 Edition" : "License Edition"}</span>
                <select
                  value={edition}
                  onChange={(e) => setEdition(e.target.value as "ENTERPRISE" | "XINCHUANG" | "STANDARD")}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs cursor-pointer"
                >
                  <option value="ENTERPRISE">{isZh ? "企业旗舰版 (ENTERPRISE)" : "Enterprise Edition"}</option>
                  <option value="XINCHUANG">{isZh ? "信创全栈版 (XINCHUANG)" : "Xinchuang Edition"}</option>
                  <option value="STANDARD">{isZh ? "标准基础版 (STANDARD)" : "Standard Edition"}</option>
                </select>
              </label>
            </div>

            {/* Engineer Seat Count */}
            <div>
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-700">
                  {isZh ? "许可运维工程师数量（席位上限）*" : "Licensed Operations Engineers Quota *"}
                </span>
                <div className="flex gap-1">
                  {[5, 20, 50, 100, 500].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMaxEngineers(n)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-semibold cursor-pointer ${
                        maxEngineers === n
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {n}{isZh ? "人" : ""}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="number"
                min={1}
                max={100000}
                required
                value={maxEngineers}
                onChange={(e) => setMaxEngineers(Math.max(1, Number(e.target.value)))}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Validity Period */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-700">{isZh ? "许可有效期配置 *" : "License Validity Period *"}</span>
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setExpiryMode("days")}
                    className={`rounded-md px-2.5 py-0.5 font-medium cursor-pointer ${
                      expiryMode === "days" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
                    }`}
                  >
                    {isZh ? "按有效天数" : "By Days"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpiryMode("date")}
                    className={`rounded-md px-2.5 py-0.5 font-medium cursor-pointer ${
                      expiryMode === "date" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"
                    }`}
                  >
                    {isZh ? "指定截止日期" : "Specific Date"}
                  </button>
                </div>
              </div>

              {expiryMode === "days" ? (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      [30, isZh ? "30 天 (试用)" : "30d Trial"],
                      [90, isZh ? "90 天 (季度)" : "90d"],
                      [365, isZh ? "1 年 (365天)" : "1 Year"],
                      [1095, isZh ? "3 年 (长期)" : "3 Years"],
                    ].map(([d, lbl]) => (
                      <button
                        key={String(d)}
                        type="button"
                        onClick={() => setValidDays(Number(d))}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                          validDays === d
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <input
                    type="number"
                    value={validDays}
                    onChange={(e) => setValidDays(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              ) : (
                <input
                  type="date"
                  value={expiresDate}
                  onChange={(e) => setExpiresDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>

            <label className="block">
              <span className="font-medium text-slate-700">
                {isZh ? "销售代表联系方式（许可到期弹窗展示）" : "Sales Representative Contact (Shown on Expiry Popup)"}
              </span>
              <input
                value={salesContact}
                onChange={(e) => setSalesContact(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>

            <label className="block">
              <span className="font-medium text-slate-700">{isZh ? "签发备注" : "Issuance Notes"}</span>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={isZh ? "例如：合同编号 HT-2026-088 正式续期" : "Optional contract or audit note"}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleQuickExpiredDemo()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{isZh ? "一键模拟许可到期（测试弹窗）" : "Simulate Expired License (Test Popup)"}</span>
              </button>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>{isZh ? "生成并激活应用许可" : "Generate & Activate License"}</span>
              </button>
            </div>
          </form>

          {generatedKey && (
            <div className="mt-4 rounded-xl bg-slate-900 p-3.5 text-xs text-emerald-300 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">
                  {isZh ? "最新签发的应用许可密钥（OPS-LIC-V1）" : "Signed License Key (OPS-LIC-V1)"}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(generatedKey)}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-white hover:bg-white/20 cursor-pointer"
                >
                  {copiedKey === generatedKey ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedKey === generatedKey ? (isZh ? "已复制" : "Copied") : (isZh ? "复制密钥" : "Copy Key")}</span>
                </button>
              </div>
              <code className="block break-all font-mono text-[11px] leading-relaxed select-all">
                {generatedKey}
              </code>
            </div>
          )}
        </FormlessCard>

        {/* Right: Import & Verify Offline Key */}
        <FormlessCard
          className="lg:col-span-5 p-5"
          title={isZh ? "导入并验签应用许可密钥" : "Import & Verify Signed License Key"}
          subtitle={
            isZh
              ? "适用于离线部署环境：粘贴销售或总部签发的 OPS-LIC-V1 密钥，自动完成防篡改验签"
              : "Paste an OPS-LIC-V1 key issued offline to verify HMAC-SHA256 signature and activate"
          }
        >
          <form onSubmit={handleActivateImported} className="space-y-3 text-xs">
            <textarea
              rows={5}
              value={importKeyText}
              onChange={(e) => setImportKeyText(e.target.value)}
              placeholder="OPS-LIC-V1.eyJsaWQiOi..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={submitting || !importKeyText.trim()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>{isZh ? "校验签名并激活许可" : "Verify Signature & Activate"}</span>
            </button>
          </form>
        </FormlessCard>
      </div>

      {/* License Issuance Audit History Table */}
      <FormlessCard
        className="p-5"
        title={isZh ? `应用许可签发审计记录 (${licenses.length})` : `License Issuance Audit Log (${licenses.length})`}
      >
        <div className="overflow-hidden">
          <table className="w-full table-fixed divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500">
              <tr>
                <th className="px-3 py-2">{isZh ? "状态" : "Status"}</th>
                <th className="px-3 py-2">{isZh ? "授权企业" : "Customer Org"}</th>
                <th className="px-3 py-2">{isZh ? "版本" : "Edition"}</th>
                <th className="px-3 py-2">{isZh ? "运维工程师席位" : "Seats"}</th>
                <th className="px-3 py-2">{isZh ? "有效期截止 (UTC)" : "Expires (UTC)"}</th>
                <th className="px-3 py-2">{isZh ? "签发人" : "Issued By"}</th>
                <th className="px-3 py-2 text-right">{isZh ? "操作" : "Actions"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {licenses.map((lic) => {
                const isExpiredRow = new Date(lic.expiresAtUtc).getTime() <= Date.now();
                return (
                  <tr key={lic.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5">
                      <StatusBadge
                        tone={
                          lic.status === "ACTIVE"
                            ? isExpiredRow
                              ? "error"
                              : "ok"
                            : lic.status === "REVOKED"
                              ? "error"
                              : "neutral"
                        }
                      >
                        {lic.status === "ACTIVE" && isExpiredRow ? "EXPIRED" : lic.status}
                      </StatusBadge>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900">{lic.customerOrg}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-indigo-700">{lic.edition}</td>
                    <td className="px-3 py-2.5 font-mono font-bold text-slate-800">{lic.maxEngineers}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                      {lic.expiresAtUtc.slice(0, 10)}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{lic.issuedBy}</td>
                    <td className="px-3 py-2.5 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleCopy(lic.licenseKey)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-200 cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{copiedKey === lic.licenseKey ? (isZh ? "已复制" : "Copied") : (isZh ? "复制" : "Copy")}</span>
                      </button>
                      {lic.status === "ACTIVE" && (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(lic.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>{isZh ? "吊销" : "Revoke"}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </FormlessCard>
    </div>
  );
}
