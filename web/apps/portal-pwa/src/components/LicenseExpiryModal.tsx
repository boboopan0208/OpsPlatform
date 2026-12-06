import { useEffect, useState } from "react";
import { AlertTriangle, Crown, PhoneCall, ShieldAlert, X } from "lucide-react";
import { BilingualText } from "@opsplatform/formless-ui";
import type { LicenseStatusDTO } from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

export function LicenseExpiryAlert({ status }: { status?: LicenseStatusDTO }) {
  const { locale, setActiveSection } = useShellStore();
  const isZh = locale === "zh-CN";
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  const alertKey = status ? `${status.status}:${status.activeLicense?.id ?? "none"}:${status.expiresAtUtc ?? ""}` : "";

  useEffect(() => {
    // Re-open popup whenever license transitions into EXPIRED/UNLICENSED with a new license record
    if (status && (status.expired || status.status === "EXPIRED" || status.status === "UNLICENSED")) {
      if (dismissedKey && dismissedKey !== alertKey) {
        setDismissedKey(null);
      }
    }
  }, [status, alertKey, dismissedKey]);

  if (!status) return null;

  const isExpired = status.expired || status.status === "EXPIRED" || status.status === "UNLICENSED";
  const isWarning = !isExpired && (status.seatExceeded || status.status === "EXPIRING_SOON");
  const showModal = isExpired && dismissedKey !== alertKey;

  return (
    <>
      {/* Persistent Top License Warning Banner when Expired / Expiring Soon / Seat Exceeded */}
      {(isExpired || isWarning) && (
        <div
          className={`border-b px-4 py-2 text-xs ${
            isExpired
              ? "bg-rose-600 text-white border-rose-700"
              : "bg-amber-50 text-amber-900 border-amber-200"
          }`}
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className={`h-4 w-4 shrink-0 ${isExpired ? "text-amber-200" : "text-amber-600"}`} />
              <span>
                <BilingualText value={status.alertTitle} locale={locale} /> — {status.salesContact}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveSection("superadmin")}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                isExpired
                  ? "bg-white text-rose-700 hover:bg-rose-50"
                  : "bg-amber-600 text-white hover:bg-amber-700"
              }`}
            >
              <Crown className="h-3.5 w-3.5" />
              <span>{isZh ? "超级管理员更新许可" : "Renew in Super Admin"}</span>
            </button>
          </div>
        </div>
      )}

      {/* Prominent Global Expiration Popup Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl ring-2 ring-rose-500/40 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-600">
                  <ShieldAlert className="h-6 w-6" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {isZh ? "系统应用许可已到期，请尽快联系销售代表" : "Application License Expired — Contact Sales"}
                  </h3>
                  <p className="text-xs text-rose-600 font-medium mt-0.5">
                    {status.customerOrg || (isZh ? "未激活正式授权" : "Unlicensed Instance")} ·{" "}
                    {status.expiresAtUtc ? `${isZh ? "到期日" : "Expired"}: ${status.expiresAtUtc.slice(0, 10)}` : ""}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDismissedKey(alertKey)}
                className="rounded-xl p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-2xl bg-rose-50/80 p-4 text-xs text-rose-900 leading-relaxed ring-1 ring-rose-200 space-y-2">
              <p className="font-semibold">
                <BilingualText value={status.alertMessage} locale={locale} />
              </p>
              <p className="text-[11px] text-rose-700">
                {isZh
                  ? `当前活跃运维工程师：${status.usedEngineers} 名 ｜ 许可授权席位：${status.maxEngineers} 名`
                  : `Active Operations Engineers: ${status.usedEngineers} | Licensed Quota: ${status.maxEngineers}`}
              </p>
            </div>

            <div className="rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 flex items-start gap-3 text-xs">
              <PhoneCall className="h-5 w-5 shrink-0 text-indigo-600 mt-0.5" />
              <div>
                <div className="font-bold text-slate-900">
                  {isZh ? "请尽快联系您的专属销售代表办理续期" : "Contact Your Sales Representative to Renew"}
                </div>
                <div className="mt-1 font-medium text-indigo-700">{status.salesContact}</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDismissedKey(alertKey)}
                className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                {isZh ? "我知道了，稍后处理" : "Remind Me Later"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDismissedKey(alertKey);
                  setActiveSection("superadmin");
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-700 cursor-pointer"
              >
                <Crown className="h-4 w-4" />
                <span>{isZh ? "前往超级管理员更新许可" : "Go to Super Admin Licensing"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
