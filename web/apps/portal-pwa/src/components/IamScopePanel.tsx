import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Code2, Eye, Lock, ShieldAlert, ShieldCheck } from "lucide-react";
import { FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import { runScopePreview } from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

export function IamScopePanel() {
  const { t } = useTranslation();
  const { locale, accessToken, profile } = useShellStore();
  const [action, setAction] = useState<"read" | "write">("read");

  const previewQuery = useQuery({
    queryKey: ["iam-scope-preview", accessToken, action],
    queryFn: () => runScopePreview(accessToken!, action, 20),
    enabled: Boolean(accessToken),
  });

  const data = previewQuery.data?.data;

  return (
    <div className="space-y-5">
      {/* Current User Atomic (Subject, Role, DataScope) Role Bindings */}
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

      {/* ScopeWeaver Execution Result */}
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
              {/* Active L2/L3 Branches */}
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

              {/* Filtered & L4-Masked Records */}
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

              {/* Compiled ScopeWeaver CTE UNION SQL */}
              {data.compiledCteSql && (
                <div className="rounded-2xl bg-slate-900 p-4 text-slate-100">
                  <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-sky-300">
                    <Code2 className="h-4 w-4" />
                    <span>{t("iam.sqlTitle")}</span>
                  </div>
                  <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-200">
                    {data.compiledCteSql}
                  </pre>
                </div>
              )}
            </div>
          )}
        </FormlessCard>
      )}
    </div>
  );
}
