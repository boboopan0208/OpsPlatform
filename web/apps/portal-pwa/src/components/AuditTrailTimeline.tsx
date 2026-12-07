import { useQuery } from "@tanstack/react-query";
import { ArrowRight, History, ShieldCheck } from "lucide-react";
import { fetchAuditLogs, type AuditLogDTO } from "@opsplatform/api-client";

const ACTION_BADGE: Record<string, { zh: string; en: string; cls: string }> = {
  CREATE: { zh: "创建", en: "Create", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  UPDATE: { zh: "字段变更", en: "Edit", cls: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  STATE_CHANGE: { zh: "状态流转", en: "State", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  TASK: { zh: "任务变更", en: "Task", cls: "bg-sky-50 text-sky-700 ring-sky-200" },
  LINK: { zh: "关联变更", en: "Link", cls: "bg-violet-50 text-violet-700 ring-violet-200" },
  DELETE: { zh: "删除", en: "Delete", cls: "bg-rose-50 text-rose-700 ring-rose-200" },
};

function formatAuditTime(utcIso: string, locale: string, tz?: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      timeZone: tz || "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(utcIso));
  } catch {
    return utcIso;
  }
}

/**
 * Global Field-Level Audit Log Timeline component.
 * Embeds into the right-hand Activity rail across Incidents, Changes, Service Requests,
 * CMDB CIs, and any future module to show exact before -> after diffs (who, when, old -> new).
 */
export function AuditTrailTimeline({
  token,
  moduleKey,
  recordId,
  locale = "zh-CN",
  timezone = "Asia/Shanghai",
  compact = false,
}: {
  token: string;
  moduleKey: string;
  recordId: string;
  locale?: "zh-CN" | "en-US";
  timezone?: string;
  compact?: boolean;
}) {
  const isZh = locale === "zh-CN";
  const auditQuery = useQuery({
    queryKey: ["global-audit-logs", moduleKey, recordId, token],
    queryFn: () => fetchAuditLogs(token, moduleKey, recordId, 80),
    enabled: Boolean(token) && Boolean(recordId),
  });

  const logs: AuditLogDTO[] = auditQuery.data?.data.logs ?? [];

  if (auditQuery.isLoading) {
    return (
      <div className="rounded-xl bg-slate-50 px-3 py-4 text-center text-[11px] text-slate-400">
        {isZh ? "正在加载全局审计日志..." : "Loading audit trail..."}
      </div>
    );
  }

  if (logs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-3 py-5 text-center text-[11px] text-slate-400 space-y-1">
        <History className="mx-auto h-4 w-4 opacity-60" />
        <div>
          {isZh
            ? "暂无字段变更审计记录。编辑字段、流转状态或操作关联任务后将自动记录原值→新值。"
            : "No field audit logs yet. Field edits, transitions & task updates are tracked automatically."}
        </div>
      </div>
    );
  }

  return (
    <div className={compact ? "space-y-2" : "space-y-2.5"}>
      <div className="flex items-center justify-between text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
          <ShieldCheck className="h-3.5 w-3.5 text-indigo-600" />
          <span>{isZh ? `字段级审计轨迹 (${logs.length})` : `Field Audit Trail (${logs.length})`}</span>
        </span>
      </div>

      {logs.map((log) => {
        const badge = ACTION_BADGE[log.actionType] ?? ACTION_BADGE.UPDATE;
        const showDiff = Boolean(log.oldValue || log.newValue) && log.actionType !== "CREATE" && log.actionType !== "DELETE";
        return (
          <div
            key={log.id}
            className="rounded-xl bg-white p-2.5 text-[11px] ring-1 ring-slate-200/80 shadow-2xs space-y-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ring-1 ${badge.cls}`}>
                  {isZh ? badge.zh : badge.en}
                </span>
                <span className="font-bold text-slate-800">{log.actorName}</span>
              </div>
              <span className="font-mono text-[10px] text-slate-400">
                {formatAuditTime(log.createdAtUtc, locale, timezone)}
              </span>
            </div>

            {showDiff ? (
              <div className="space-y-1">
                <div className="font-semibold text-slate-700">{log.fieldLabel || log.fieldKey}</div>
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1.5">
                  <span className="rounded bg-rose-50 px-1.5 py-0.5 text-rose-700 line-through break-all">
                    {log.oldValue || (isZh ? "（空）" : "(empty)")}
                  </span>
                  <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-800 break-all">
                    {log.newValue || (isZh ? "（空）" : "(empty)")}
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-slate-700 leading-relaxed break-words">{log.summary}</div>
            )}
          </div>
        );
      })}
    </div>
  );
}
