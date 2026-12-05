import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CalendarDays, Play, Sparkles } from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  fetchWorkCalendars,
  simulateWorkCalendar,
  type CalendarSimulationResponse,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

export function WorkCalendarPanel() {
  const { t } = useTranslation();
  const { locale, accessToken, profile } = useShellStore();

  const [startUtc, setStartUtc] = useState("2026-09-30T08:00:00Z");
  const [workHours, setWorkHours] = useState(18);
  const [simResult, setSimResult] = useState<CalendarSimulationResponse["result"] | null>(null);
  const [simLoading, setSimLoading] = useState(false);

  const calQuery = useQuery({
    queryKey: ["work-calendars", accessToken],
    queryFn: () => fetchWorkCalendars(accessToken!),
    enabled: Boolean(accessToken),
  });

  const schedules = calQuery.data?.data.schedules ?? [];
  const primarySchedule = schedules[0];

  const runSimulation = async (overrideHours?: number) => {
    if (!accessToken || !primarySchedule) return;
    const hrs = overrideHours ?? workHours;
    setSimLoading(true);
    try {
      const res = await simulateWorkCalendar(accessToken, {
        scheduleId: primarySchedule.id,
        startUtc,
        workMinutes: Math.round(hrs * 60),
        displayTimezone: profile?.timezoneResolved.effectiveTimezone,
      });
      setSimResult(res.data.result);
    } finally {
      setSimLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Schedule Overview + China Holiday & Makeup Workday Overrides */}
      {schedules.map((sc) => (
        <FormlessCard
          key={sc.id}
          title={
            <div className="flex flex-wrap items-center gap-2">
              <CalendarDays className="h-4 w-4 text-indigo-600" />
              <BilingualText value={sc.name} locale={locale} />
              <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono text-slate-600">
                {sc.code}
              </code>
            </div>
          }
          subtitle={`${t("calendar.subtitle")} · IANA TZ: ${sc.timezone}`}
          headerRight={<StatusBadge tone="info">{sc.timezone}</StatusBadge>}
        >
          <div className="space-y-4">
            <div>
              <div className="mb-2 text-xs font-semibold text-slate-700">{t("calendar.shiftsTitle")}</div>
              <div className="flex flex-wrap gap-2">
                {(sc.weeklyShifts["1"] ?? []).map((seg, i) => (
                  <span
                    key={i}
                    className="rounded-xl bg-slate-50 px-3 py-1.5 font-mono text-xs font-medium text-slate-800 ring-1 ring-slate-200/70"
                  >
                    {seg.start} – {seg.end}
                  </span>
                ))}
              </div>
            </div>

            {sc.overrides.length > 0 && (
              <div>
                <div className="mb-2 text-xs font-semibold text-slate-700">{t("calendar.overridesTitle")}</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {sc.overrides.map((ov) => {
                    const isMakeup = ov.overrideType === "MAKEUP_WORKDAY";
                    const isHoliday = ov.overrideType === "HOLIDAY";
                    return (
                      <div
                        key={ov.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-slate-50/90 px-3 py-2 text-xs ring-1 ring-slate-200/60"
                      >
                        <div>
                          <div className="font-mono font-semibold text-slate-900">{ov.overrideDate}</div>
                          <BilingualText value={ov.reason} locale={locale} className="text-[11px] text-slate-500" />
                        </div>
                        <StatusBadge tone={isMakeup ? "ok" : isHoliday ? "warn" : "info"}>
                          {isMakeup
                            ? t("calendar.makeupTag")
                            : isHoliday
                              ? t("calendar.holidayTag")
                              : t("calendar.customTag")}
                        </StatusBadge>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </FormlessCard>
      ))}

      {/* Interactive Working-Time Forward Simulator */}
      {primarySchedule && (
        <FormlessCard
          title={t("calendar.simTitle")}
          subtitle={t("calendar.simSubtitle")}
          headerRight={
            <button
              type="button"
              onClick={() => {
                setStartUtc("2026-09-30T08:00:00Z");
                setWorkHours(18);
                void runSimulation(18);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t("calendar.presetBtn")}</span>
            </button>
          }
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-end">
            <label className="block text-xs">
              <span className="text-slate-500">{t("calendar.startUtc")}</span>
              <input
                value={startUtc}
                onChange={(e) => setStartUtc(e.target.value)}
                className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-500">{t("calendar.workHours")}</span>
              <input
                type="number"
                min={1}
                max={200}
                value={workHours}
                onChange={(e) => setWorkHours(Number(e.target.value))}
                className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 font-mono text-xs text-slate-900 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
            <button
              type="button"
              disabled={simLoading}
              onClick={() => void runSimulation()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{simLoading ? t("calendar.simulating") : t("calendar.runSim")}</span>
            </button>
          </div>

          {simResult && (
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-2xl bg-emerald-50/70 p-4 ring-1 ring-emerald-200/70">
                <div>
                  <div className="text-[11px] font-medium text-emerald-700">{t("calendar.targetUtc")}</div>
                  <div className="mt-1 font-mono text-sm font-bold text-slate-900">{simResult.targetUtc}</div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-emerald-700">
                    {t("calendar.targetLocal")} ({simResult.displayTimezone})
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold text-emerald-900">
                    {simResult.targetLocalDisplay}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-2 text-xs font-semibold text-slate-700">{t("calendar.dayTrace")}</div>
                <div className="flex flex-wrap gap-2">
                  {simResult.dayTraces.map((tr) => (
                    <div
                      key={tr.dateLocal}
                      className={`rounded-xl px-2.5 py-1.5 text-[11px] ring-1 ${
                        tr.kind === "MAKEUP_WORKDAY"
                          ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
                          : tr.kind === "HOLIDAY"
                            ? "bg-amber-50 text-amber-800 ring-amber-200"
                            : tr.kind === "WEEKEND"
                              ? "bg-slate-100 text-slate-500 ring-slate-200"
                              : "bg-white text-slate-800 ring-slate-200"
                      }`}
                    >
                      <div className="font-mono font-semibold">{tr.dateLocal}</div>
                      <div>
                        {tr.kind} · {t("calendar.minutesUsed", { min: tr.workMinutesUsed })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </FormlessCard>
      )}
    </div>
  );
}
