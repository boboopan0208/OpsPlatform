import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { CalendarDays, Clock, Edit3, Play, Plus, Save, Sparkles, Trash2, X } from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createScheduleOverride,
  createWorkSchedule,
  deleteScheduleOverride,
  deleteWorkSchedule,
  fetchWorkCalendars,
  simulateWorkCalendar,
  updateWorkSchedule,
  type CalendarScheduleDTO,
  type CalendarSimulationResponse,
  type ShiftSegmentDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

const TZ_LIST = [
  "Asia/Shanghai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "America/New_York",
  "Europe/London",
  "UTC",
];

const WEEKDAYS = [
  { key: "1", zh: "周一", en: "Mon" },
  { key: "2", zh: "周二", en: "Tue" },
  { key: "3", zh: "周三", en: "Wed" },
  { key: "4", zh: "周四", en: "Thu" },
  { key: "5", zh: "周五", en: "Fri" },
  { key: "6", zh: "周六", en: "Sat" },
  { key: "0", zh: "周日", en: "Sun" },
];

export function WorkCalendarPanel() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { locale, accessToken, profile } = useShellStore();
  const isZh = locale === "zh-CN";

  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);

  // Create New Work Calendar Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newNameZh, setNewNameZh] = useState("");
  const [newTz, setNewTz] = useState("Asia/Shanghai");
  const [presetMode, setPresetMode] = useState<"CN_5X8" | "7X24" | "CUSTOM">("CN_5X8");
  const [activeDays, setActiveDays] = useState<string[]>(["1", "2", "3", "4", "5"]);
  const [shiftStart1, setShiftStart1] = useState("09:00");
  const [shiftEnd1, setShiftEnd1] = useState("12:00");
  const [shiftStart2, setShiftStart2] = useState("13:30");
  const [shiftEnd2, setShiftEnd2] = useState("18:00");

  // Edit Work Hours Modal state (Item 7: Editable Working Hours!)
  const [editingSched, setEditingSched] = useState<CalendarScheduleDTO | null>(null);
  const [editNameZh, setEditNameZh] = useState("");
  const [editTz, setEditTz] = useState("Asia/Shanghai");
  const [editShifts, setEditShifts] = useState<Record<string, ShiftSegmentDTO[]>>({});
  const [savingHours, setSavingHours] = useState(false);

  // Add Holiday / Makeup Override Modal
  const [overrideSchedId, setOverrideSchedId] = useState<number | null>(null);
  const [ovDate, setOvDate] = useState("2026-10-08");
  const [ovType, setOvType] = useState<"HOLIDAY" | "MAKEUP_WORKDAY" | "CUSTOM_SHIFT">("HOLIDAY");
  const [ovReason, setOvReason] = useState("");

  // Forward Simulator state
  const [simScheduleId, setSimScheduleId] = useState<number>(0);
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
  const activeSimSchedule = schedules.find((s) => s.id === simScheduleId) ?? schedules[0];

  const refreshCalendars = () => {
    void queryClient.invalidateQueries({ queryKey: ["work-calendars"] });
    void queryClient.invalidateQueries({ queryKey: ["org-hierarchy"] });
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newCode.trim() || !newNameZh.trim()) return;
    const weeklyShifts: Record<string, ShiftSegmentDTO[]> = {};
    if (presetMode === "7X24") {
      for (const d of ["0", "1", "2", "3", "4", "5", "6"]) {
        weeklyShifts[d] = [{ start: "00:00", end: "23:59" }];
      }
    } else if (presetMode === "CN_5X8") {
      for (const d of ["1", "2", "3", "4", "5"]) {
        weeklyShifts[d] = [
          { start: "09:00", end: "12:00" },
          { start: "13:30", end: "18:00" },
        ];
      }
    } else {
      const segs: ShiftSegmentDTO[] = [];
      if (shiftStart1 && shiftEnd1) segs.push({ start: shiftStart1, end: shiftEnd1 });
      if (shiftStart2 && shiftEnd2) segs.push({ start: shiftStart2, end: shiftEnd2 });
      for (const d of activeDays) {
        weeklyShifts[d] = segs;
      }
    }
    try {
      await createWorkSchedule(accessToken, {
        code: newCode.trim(),
        name: { "zh-CN": newNameZh.trim(), "en-US": newNameZh.trim() },
        timezone: newTz,
        weeklyShifts,
      });
      setCreateOpen(false);
      setNewCode("");
      setNewNameZh("");
      setBanner({
        ok: true,
        msg: isZh
          ? "✅ 工作日历新增成功！现在可前往「组织与时区 → 支持组」将其关联到任意支持组。"
          : "Work calendar created! You can now bind it to Support Groups.",
      });
      refreshCalendars();
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Create failed" });
    }
  };

  const openEditWorkHours = (sc: CalendarScheduleDTO) => {
    setEditingSched(sc);
    setEditNameZh(sc.name["zh-CN"] || sc.name["en-US"] || sc.code);
    setEditTz(sc.timezone || "Asia/Shanghai");
    const cloned: Record<string, ShiftSegmentDTO[]> = {};
    for (const wd of WEEKDAYS) {
      cloned[wd.key] = (sc.weeklyShifts[wd.key] ?? []).map((seg) => ({ ...seg }));
    }
    setEditShifts(cloned);
  };

  const applyEditPreset = (kind: "CN_5X8" | "CONT_5X9" | "7X24" | "BIG_SMALL") => {
    const next: Record<string, ShiftSegmentDTO[]> = { "0": [], "1": [], "2": [], "3": [], "4": [], "5": [], "6": [] };
    if (kind === "CN_5X8") {
      for (const d of ["1", "2", "3", "4", "5"]) {
        next[d] = [{ start: "09:00", end: "12:00" }, { start: "13:30", end: "18:00" }];
      }
    } else if (kind === "CONT_5X9") {
      for (const d of ["1", "2", "3", "4", "5"]) {
        next[d] = [{ start: "09:00", end: "18:00" }];
      }
    } else if (kind === "7X24") {
      for (const d of ["0", "1", "2", "3", "4", "5", "6"]) {
        next[d] = [{ start: "00:00", end: "23:59" }];
      }
    } else {
      for (const d of ["1", "2", "3", "4", "5"]) {
        next[d] = [{ start: "09:00", end: "12:00" }, { start: "13:30", end: "18:00" }];
      }
      next["6"] = [{ start: "09:00", end: "12:00" }];
    }
    setEditShifts(next);
  };

  const handleSaveWorkHours = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !editingSched) return;
    setSavingHours(true);
    try {
      const cleaned: Record<string, ShiftSegmentDTO[]> = {};
      for (const wd of WEEKDAYS) {
        const list = (editShifts[wd.key] ?? []).filter((s) => s.start && s.end && s.start < s.end);
        if (list.length > 0) {
          cleaned[wd.key] = list;
        }
      }
      await updateWorkSchedule(accessToken, editingSched.id, {
        name: { "zh-CN": editNameZh.trim() || editingSched.name["zh-CN"], "en-US": editNameZh.trim() || editingSched.name["en-US"] },
        timezone: editTz,
        weeklyShifts: cleaned,
      });
      setEditingSched(null);
      setBanner({
        ok: true,
        msg: isZh
          ? `✅ 已更新工作日历「${editNameZh || editingSched.code}」的每周工作时间，SLA 计费与推演已同步生效！`
          : "Work schedule hours updated!",
      });
      refreshCalendars();
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Update failed" });
    } finally {
      setSavingHours(false);
    }
  };

  const handleCreateOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !overrideSchedId || !ovDate.trim()) return;
    await createScheduleOverride(accessToken, overrideSchedId, {
      overrideDate: ovDate.trim(),
      overrideType: ovType,
      reason: { "zh-CN": ovReason.trim() || ovType, "en-US": ovReason.trim() || ovType },
    });
    setOverrideSchedId(null);
    setOvReason("");
    setBanner({ ok: true, msg: isZh ? "✅ 已新增节假日 / 调休例外规则。" : "Calendar override added." });
    refreshCalendars();
  };

  const runSimulation = async (overrideHours?: number) => {
    if (!accessToken || !activeSimSchedule) return;
    const hrs = overrideHours ?? workHours;
    setSimLoading(true);
    try {
      const res = await simulateWorkCalendar(accessToken, {
        scheduleId: activeSimSchedule.id,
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
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3.5 shadow-xs ring-1 ring-slate-900/[0.06]">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            {isZh ? `工作日历管理（共 ${schedules.length} 套日历）` : `Work Calendars (${schedules.length})`}
          </h2>
          <p className="text-xs text-slate-500">
            {isZh
              ? "支持新增 5×8 / 7×24 / 自定义班次工作日历、配置中国法定节假日与调休补班，并由支持组直接关联生效于 SLA 计费"
              : "Create and customize work schedules with holidays & makeup workdays; bind directly to Support Groups."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{isZh ? "新增工作日历" : "New Work Calendar"}</span>
        </button>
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
          headerRight={
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone="info">{sc.timezone}</StatusBadge>
              <button
                type="button"
                onClick={() => openEditWorkHours(sc)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100 cursor-pointer"
              >
                <Edit3 className="h-3 w-3" />
                <span>{isZh ? "编辑工作时间" : "Edit Hours"}</span>
              </button>
              <button
                type="button"
                onClick={() => setOverrideSchedId(sc.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
              >
                <Plus className="h-3 w-3" />
                <span>{isZh ? "新增节假日 / 调休" : "Add Override"}</span>
              </button>
              {schedules.length > 1 && (
                <button
                  type="button"
                  onClick={() => void deleteWorkSchedule(accessToken!, sc.id).then(refreshCalendars)}
                  className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50 cursor-pointer"
                  title={isZh ? "删除工作日历" : "Delete Calendar"}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          }
        >
          <div className="space-y-4">
            <div>
              <div className="mb-2 text-xs font-semibold text-slate-700">{t("calendar.shiftsTitle")}</div>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((wd) => {
                  const segs = sc.weeklyShifts[wd.key] ?? [];
                  return (
                    <div
                      key={wd.key}
                      className={`rounded-xl px-2.5 py-1.5 text-[11px] ring-1 ${
                        segs.length > 0 ? "bg-slate-50 text-slate-800 ring-slate-200/80" : "bg-slate-100/60 text-slate-400 ring-slate-200/50"
                      }`}
                    >
                      <span className="font-bold mr-1.5">{isZh ? wd.zh : wd.en}</span>
                      <span className="font-mono">
                        {segs.length > 0 ? segs.map((s) => `${s.start}-${s.end}`).join(", ") : isZh ? "休" : "Off"}
                      </span>
                    </div>
                  );
                })}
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
                        <div className="flex items-center gap-1.5">
                          <StatusBadge tone={isMakeup ? "ok" : isHoliday ? "warn" : "info"}>
                            {isMakeup
                              ? t("calendar.makeupTag")
                              : isHoliday
                                ? t("calendar.holidayTag")
                                : t("calendar.customTag")}
                          </StatusBadge>
                          <button
                            type="button"
                            onClick={() => void deleteScheduleOverride(accessToken!, ov.id).then(refreshCalendars)}
                            className="text-rose-500 hover:text-rose-700 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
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
      {activeSimSchedule && (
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 items-end">
            <label className="block text-xs">
              <span className="text-slate-500">{isZh ? "推演所用工作日历" : "Schedule"}</span>
              <select
                value={activeSimSchedule.id}
                onChange={(e) => setSimScheduleId(Number(e.target.value))}
                className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200"
              >
                {schedules.map((sc) => (
                  <option key={sc.id} value={sc.id}>{sc.name[locale]}</option>
                ))}
              </select>
            </label>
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

      {/* EDIT WORK HOURS MODAL (Per-Day Multi-Shift Editor!) */}
      {editingSched && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveWorkHours}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  {isZh ? `编辑工作时间 — ${editingSched.code}` : `Edit Work Hours — ${editingSched.code}`}
                </h3>
              </div>
              <button type="button" onClick={() => setEditingSched(null)} className="cursor-pointer">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "工作日历名称" : "Calendar Name"}</span>
                  <input
                    required
                    value={editNameZh}
                    onChange={(e) => setEditNameZh(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "基准 IANA 时区" : "IANA Timezone"}</span>
                  <select
                    value={editTz}
                    onChange={(e) => setEditTz(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono"
                  >
                    {TZ_LIST.map((z) => (
                      <option key={z} value={z}>{z}</option>
                    ))}
                  </select>
                </label>
              </div>

              {/* Quick Shift Presets */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-50 p-2.5 ring-1 ring-slate-200/70 text-[11px]">
                <span className="font-semibold text-slate-500 mr-1">{isZh ? "一键套用班次：" : "Presets:"}</span>
                <button type="button" onClick={() => applyEditPreset("CN_5X8")} className="rounded-lg bg-white px-2.5 py-1 font-medium text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 cursor-pointer">
                  标准 5×8 含午休
                </button>
                <button type="button" onClick={() => applyEditPreset("CONT_5X9")} className="rounded-lg bg-white px-2.5 py-1 font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer">
                  连续班 09:00-18:00
                </button>
                <button type="button" onClick={() => applyEditPreset("7X24")} className="rounded-lg bg-white px-2.5 py-1 font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50 cursor-pointer">
                  7×24 全天候
                </button>
                <button type="button" onClick={() => applyEditPreset("BIG_SMALL")} className="rounded-lg bg-white px-2.5 py-1 font-medium text-amber-700 ring-1 ring-amber-200 hover:bg-amber-50 cursor-pointer">
                  周六上午值班
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const mon = (editShifts["1"] ?? []).map((s) => ({ ...s }));
                    setEditShifts((prev) => ({
                      ...prev,
                      "2": mon.map((s) => ({ ...s })),
                      "3": mon.map((s) => ({ ...s })),
                      "4": mon.map((s) => ({ ...s })),
                      "5": mon.map((s) => ({ ...s })),
                    }));
                  }}
                  className="ml-auto rounded-lg bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                >
                  同步周一到周一~周五
                </button>
              </div>

              {/* Per-Weekday Shift Rows */}
              <div className="space-y-2">
                {WEEKDAYS.map((wd) => {
                  const segs = editShifts[wd.key] ?? [];
                  const isWorkday = segs.length > 0;
                  return (
                    <div
                      key={wd.key}
                      className={`flex flex-wrap items-start gap-3 rounded-xl p-3 ring-1 ${
                        isWorkday ? "bg-white ring-slate-200" : "bg-slate-50/80 ring-slate-200/60"
                      }`}
                    >
                      <div className="flex w-28 shrink-0 items-center gap-2 pt-1">
                        <input
                          type="checkbox"
                          checked={isWorkday}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setEditShifts((prev) => ({
                                ...prev,
                                [wd.key]: [{ start: "09:00", end: "12:00" }, { start: "13:30", end: "18:00" }],
                              }));
                            } else {
                              setEditShifts((prev) => ({ ...prev, [wd.key]: [] }));
                            }
                          }}
                          className="h-4 w-4 accent-indigo-600 cursor-pointer"
                        />
                        <span className="font-bold text-slate-800">{isZh ? wd.zh : wd.en}</span>
                        <span className={`text-[10px] font-semibold ${isWorkday ? "text-emerald-600" : "text-slate-400"}`}>
                          {isWorkday ? (isZh ? "工作" : "Work") : isZh ? "休" : "Off"}
                        </span>
                      </div>

                      <div className="flex-1 space-y-1.5">
                        {segs.length === 0 ? (
                          <div className="pt-1 text-slate-400">{isZh ? "休息日（不计入 SLA 工作时长）" : "Rest Day"}</div>
                        ) : (
                          segs.map((seg, idx) => (
                            <div key={idx} className="flex flex-wrap items-center gap-2">
                              <input
                                type="time"
                                value={seg.start}
                                onChange={(e) =>
                                  setEditShifts((prev) => ({
                                    ...prev,
                                    [wd.key]: (prev[wd.key] ?? []).map((item, i) =>
                                      i === idx ? { ...item, start: e.target.value } : item,
                                    ),
                                  }))
                                }
                                className="rounded-lg border border-slate-200 px-2.5 py-1 font-mono"
                              />
                              <span className="text-slate-400">~</span>
                              <input
                                type="time"
                                value={seg.end}
                                onChange={(e) =>
                                  setEditShifts((prev) => ({
                                    ...prev,
                                    [wd.key]: (prev[wd.key] ?? []).map((item, i) =>
                                      i === idx ? { ...item, end: e.target.value } : item,
                                    ),
                                  }))
                                }
                                className="rounded-lg border border-slate-200 px-2.5 py-1 font-mono"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setEditShifts((prev) => ({
                                    ...prev,
                                    [wd.key]: (prev[wd.key] ?? []).filter((_, i) => i !== idx),
                                  }))
                                }
                                className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                                title={isZh ? "删除时段" : "Remove Segment"}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setEditShifts((prev) => ({
                            ...prev,
                            [wd.key]: [...(prev[wd.key] ?? []), { start: "19:00", end: "21:00" }],
                          }))
                        }
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        <span>{isZh ? "加时段" : "Add"}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50 px-6 py-3.5">
              <button
                type="button"
                onClick={() => setEditingSched(null)}
                className="rounded-xl bg-white px-4 py-2 font-semibold text-slate-700 ring-1 ring-slate-200 cursor-pointer"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={savingHours}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingHours ? (isZh ? "保存中..." : "Saving...") : isZh ? "保存工作时间" : "Save Work Hours"}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CREATE NEW WORK CALENDAR MODAL */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleCreateSchedule} className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{isZh ? "新增工作日历" : "Create Work Calendar"}</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="cursor-pointer"><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="font-semibold text-slate-700">日历编码 *</span>
                <input required value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="CAL_7X24_SRE" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
              </label>
              <label className="block">
                <span className="font-semibold text-slate-700">IANA 时区 *</span>
                <select value={newTz} onChange={(e) => setNewTz(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2">
                  {TZ_LIST.map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="font-semibold text-slate-700">日历名称 *</span>
              <input required value={newNameZh} onChange={(e) => setNewNameZh(e.target.value)} placeholder="如：核心生产 7×24 全天候值守日历" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <div className="space-y-2">
              <span className="font-semibold text-slate-700">班次预设模板</span>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    ["CN_5X8", "5×8 标准工作日"],
                    ["7X24", "7×24 全天候值守"],
                    ["CUSTOM", "自定义星期与班次"],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setPresetMode(k)}
                    className={`rounded-lg py-2 font-semibold cursor-pointer ring-1 ${
                      presetMode === k ? "bg-indigo-600 text-white ring-indigo-600" : "bg-slate-50 text-slate-700 ring-slate-200"
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
            {presetMode === "CUSTOM" && (
              <div className="space-y-3 rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
                <div className="flex flex-wrap gap-1.5">
                  {WEEKDAYS.map((wd) => {
                    const checked = activeDays.includes(wd.key);
                    return (
                      <button
                        key={wd.key}
                        type="button"
                        onClick={() =>
                          setActiveDays((prev) => (prev.includes(wd.key) ? prev.filter((x) => x !== wd.key) : [...prev, wd.key]))
                        }
                        className={`rounded-lg px-2.5 py-1 font-semibold cursor-pointer ${
                          checked ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"
                        }`}
                      >
                        {wd.zh}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center gap-1">
                    <input value={shiftStart1} onChange={(e) => setShiftStart1(e.target.value)} className="w-20 rounded border border-slate-200 bg-white px-2 py-1 font-mono" />
                    <span>-</span>
                    <input value={shiftEnd1} onChange={(e) => setShiftEnd1(e.target.value)} className="w-20 rounded border border-slate-200 bg-white px-2 py-1 font-mono" />
                  </div>
                  <div className="flex items-center gap-1">
                    <input value={shiftStart2} onChange={(e) => setShiftStart2(e.target.value)} className="w-20 rounded border border-slate-200 bg-white px-2 py-1 font-mono" />
                    <span>-</span>
                    <input value={shiftEnd2} onChange={(e) => setShiftEnd2(e.target.value)} className="w-20 rounded border border-slate-200 bg-white px-2 py-1 font-mono" />
                  </div>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-700 cursor-pointer">取消</button>
              <button type="submit" className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">保存工作日历</button>
            </div>
          </form>
        </div>
      )}

      {/* ADD HOLIDAY / MAKEUP OVERRIDE MODAL */}
      {overrideSchedId !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
          <form onSubmit={handleCreateOverride} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">新增节假日 / 调休补班例外</h3>
              <button type="button" onClick={() => setOverrideSchedId(null)} className="cursor-pointer"><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <label className="block">
              <span className="font-semibold text-slate-700">日期 (YYYY-MM-DD) *</span>
              <input required type="date" value={ovDate} onChange={(e) => setOvDate(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono" />
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">例外类型 *</span>
              <select value={ovType} onChange={(e) => setOvType(e.target.value as "HOLIDAY" | "MAKEUP_WORKDAY" | "CUSTOM_SHIFT")} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2">
                <option value="HOLIDAY">法定节假日 (HOLIDAY - 不计 SLA)</option>
                <option value="MAKEUP_WORKDAY">周末调休补班 (MAKEUP_WORKDAY - 正常计 SLA)</option>
                <option value="CUSTOM_SHIFT">自定义班次 (CUSTOM_SHIFT)</option>
              </select>
            </label>
            <label className="block">
              <span className="font-semibold text-slate-700">说明 *</span>
              <input required value={ovReason} onChange={(e) => setOvReason(e.target.value)} placeholder="如：春节法定休假 / 调休补班" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2" />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setOverrideSchedId(null)} className="rounded-xl bg-slate-100 px-4 py-2 font-semibold text-slate-700 cursor-pointer">取消</button>
              <button type="submit" className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">保存规则</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
