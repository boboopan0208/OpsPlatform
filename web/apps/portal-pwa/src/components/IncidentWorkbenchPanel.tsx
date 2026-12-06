import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  Check,
  Clock,
  Edit3,
  Flame,
  MessageSquare,
  Network,
  PauseCircle,
  PlayCircle,
  Plus,
  Save,
  Send,
  Timer,
  X,
  Zap,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  addIncidentActivity,
  createIncident,
  dispatchSLATriggers,
  fetchCmdbTopology,
  fetchIncidentDetail,
  fetchIncidents,
  transitionIncidentState,
  updateIncidentInline,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { CmdbClassIcon } from "./cmdbIcons";

const LIFECYCLE_STEPS = ["NEW", "ASSIGNED", "IN_PROGRESS", "PENDING", "RESOLVED", "CLOSED"] as const;
const PRIORITIES = ["P1", "P2", "P3", "P4"] as const;
const OFFLINE_DRAFT_KEY = "opsplatform_m3_incident_offline_draft";

export function IncidentWorkbenchPanel({ isMobile = false }: { isMobile?: boolean }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, setActiveSection } = useShellStore();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [rightTab, setRightTab] = useState<"activity" | "sla">("activity");

  // Inline edit state
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState("");
  const [editingDesc, setEditingDesc] = useState(false);
  const [draftDesc, setDraftDesc] = useState("");

  // Activity composer state
  const [commentVis, setCommentVis] = useState<"PUBLIC" | "INTERNAL">("PUBLIC");
  const [commentText, setCommentText] = useState("");
  const [dispatchBanner, setDispatchBanner] = useState<string | null>(null);

  // Create modal + PWA Offline Draft state
  const [createOpen, setCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newPrio, setNewPrio] = useState<"P1" | "P2" | "P3" | "P4">("P2");
  const [newCiId, setNewCiId] = useState<number>(3206);
  const [hasSavedDraft, setHasSavedDraft] = useState<boolean>(
    () => typeof window !== "undefined" && Boolean(localStorage.getItem(OFFLINE_DRAFT_KEY)),
  );
  const [draftNotice, setDraftNotice] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ["incidents-list", accessToken],
    queryFn: () => fetchIncidents(accessToken!),
    enabled: Boolean(accessToken),
  });

  const items = listQuery.data?.data.items ?? [];

  useEffect(() => {
    if (items.length > 0 && (selectedId === null || !items.some((it) => it.id === selectedId))) {
      setSelectedId(items[0].id);
    }
  }, [items, selectedId]);

  const detailQuery = useQuery({
    queryKey: ["incident-detail", accessToken, selectedId],
    queryFn: () => fetchIncidentDetail(accessToken!, selectedId!),
    enabled: Boolean(accessToken) && selectedId !== null,
  });

  const topoQuery = useQuery({
    queryKey: ["cmdb-topology", accessToken],
    queryFn: () => fetchCmdbTopology(accessToken!),
    enabled: Boolean(accessToken) && createOpen,
  });

  const detail = detailQuery.data?.data.detail;
  const inc = detail?.incident;
  const effectiveTZ = profile?.timezoneResolved.effectiveTimezone ?? "Asia/Shanghai";

  const formatLocal = (utcStr?: string) => {
    if (!utcStr) return "—";
    try {
      return new Intl.DateTimeFormat(locale, {
        timeZone: effectiveTZ,
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(new Date(utcStr));
    } catch {
      return utcStr;
    }
  };

  const formatDuration = (secs: number) => {
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    return `${h}h ${m}m`;
  };

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["incidents-list"] });
    void queryClient.invalidateQueries({ queryKey: ["incident-detail"] });
  };

  const handleTransition = async (id: number, targetState: string) => {
    if (!accessToken) return;
    await transitionIncidentState(accessToken, id, targetState);
    refreshAll();
  };

  const handleSaveInline = async (patch: { title?: string; description?: string; priority?: string }) => {
    if (!accessToken || !inc) return;
    await updateIncidentInline(accessToken, inc.id, patch);
    setEditingTitle(false);
    setEditingDesc(false);
    refreshAll();
  };

  const handlePostActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !inc || !commentText.trim()) return;
    await addIncidentActivity(accessToken, inc.id, commentVis, commentText.trim());
    setCommentText("");
    refreshAll();
  };

  const handleDispatchTriggers = async () => {
    if (!accessToken) return;
    const res = await dispatchSLATriggers(accessToken, 10000);
    const s = res.data.summary;
    setDispatchBanner(
      t("incident.dispatchResult", {
        scanned: s.scannedCount,
        fired: s.firedCount,
        obsolete: s.obsoleteCount,
      }) + ` · ${s.sqlStrategy}`,
    );
    refreshAll();
  };

  const handleSaveOfflineDraft = () => {
    const payload = JSON.stringify({ title: newTitle, description: newDesc, priority: newPrio, primaryCiId: newCiId });
    localStorage.setItem(OFFLINE_DRAFT_KEY, payload);
    setHasSavedDraft(true);
    setDraftNotice(t("incident.draftSaved"));
  };

  const handleRestoreOfflineDraft = () => {
    const raw = localStorage.getItem(OFFLINE_DRAFT_KEY);
    if (!raw) return;
    try {
      const d = JSON.parse(raw) as { title?: string; description?: string; priority?: "P1" | "P2" | "P3" | "P4"; primaryCiId?: number };
      setNewTitle(d.title ?? "");
      setNewDesc(d.description ?? "");
      if (d.priority) setNewPrio(d.priority);
      if (d.primaryCiId) setNewCiId(d.primaryCiId);
    } catch {
      // ignore corrupted draft
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !newTitle.trim()) return;
    const res = await createIncident(accessToken, {
      title: newTitle.trim(),
      description: newDesc.trim(),
      priority: newPrio,
      primaryCiId: newCiId,
      customFields: { symptom_source: "Portal PWA Workbench" },
    });
    localStorage.removeItem(OFFLINE_DRAFT_KEY);
    setHasSavedDraft(false);
    setNewTitle("");
    setNewDesc("");
    setDraftNotice(null);
    setCreateOpen(false);
    setSelectedId(res.data.detail.incident.id);
    refreshAll();
  };

  const slaTone = (status?: string) => {
    switch (status) {
      case "RUNNING":
        return "info" as const;
      case "PAUSED":
        return "warn" as const;
      case "MET":
        return "ok" as const;
      case "BREACHED":
        return "error" as const;
      default:
        return "neutral" as const;
    }
  };

  // --- Mobile ACTION_CARD_STREAM View (<768px or simulated mobile preview) ---
  if (isMobile) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-bold text-slate-900">ACTION_CARD_STREAM ({items.length})</div>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t("incident.newTicket")}</span>
          </button>
        </div>

        {hasSavedDraft && (
          <div className="flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
            <span>{t("incident.mobileDraftTitle")}</span>
            <button
              type="button"
              onClick={() => {
                handleRestoreOfflineDraft();
                setCreateOpen(true);
              }}
              className="font-semibold underline cursor-pointer"
            >
              {t("incident.restoreDraft")}
            </button>
          </div>
        )}

        {items.map((item) => (
          <FormlessCard key={item.id} className="p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    item.priority === "P1"
                      ? "bg-rose-100 text-rose-700"
                      : item.priority === "P2"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-slate-100 text-slate-700"
                  }`}
                >
                  {item.priority}
                </span>
                <code className="font-mono text-[11px] text-slate-500">{item.ticketNo}</code>
              </div>
              {item.sla && (
                <StatusBadge tone={slaTone(item.sla.status)}>
                  SLA {t(`incident.slaStatus.${item.sla.status}`)} v{item.sla.timerVersion}
                </StatusBadge>
              )}
            </div>
            <div className="text-sm font-semibold text-slate-900">{item.title}</div>
            <p className="text-xs text-slate-500 line-clamp-2">{item.description}</p>
            <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-2.5">
              {item.allowedNextStates.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => void handleTransition(item.id, st)}
                  className="rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                >
                  → {t(`incident.states.${st}`)}
                </button>
              ))}
            </div>
          </FormlessCard>
        ))}

        {createOpen && renderCreateModal()}
      </div>
    );
  }

  function renderCreateModal() {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
        <form
          onSubmit={handleCreateSubmit}
          className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-900/10 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">{t("incident.newTicket")}</h3>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {draftNotice && (
            <div className="rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-700 ring-1 ring-emerald-200">
              {draftNotice}
            </div>
          )}

          <div className="space-y-3 text-xs">
            <label className="block">
              <span className="text-slate-600 font-medium">Title</span>
              <input
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., 支付网关 502 错误率飙升"
                className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
            <label className="block">
              <span className="text-slate-600 font-medium">Description</span>
              <textarea
                rows={3}
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-900 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-slate-600 font-medium">Priority</span>
                <select
                  value={newPrio}
                  onChange={(e) => setNewPrio(e.target.value as "P1" | "P2" | "P3" | "P4")}
                  className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 text-xs ring-1 ring-slate-200"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-slate-600 font-medium">Primary CMDB CI</span>
                <select
                  value={newCiId}
                  onChange={(e) => setNewCiId(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl bg-slate-50 px-3 py-2 text-xs ring-1 ring-slate-200"
                >
                  <option value={0}>— None —</option>
                  {(topoQuery.data?.data.graph.nodes ?? []).map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.ciCode}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveOfflineDraft}
                className="inline-flex items-center gap-1 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{t("incident.saveDraft")}</span>
              </button>
              {hasSavedDraft && (
                <button
                  type="button"
                  onClick={handleRestoreOfflineDraft}
                  className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
                >
                  {t("incident.restoreDraft")}
                </button>
              )}
            </div>
            <button
              type="submit"
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              {t("incident.submitTicket")}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // --- Desktop BMC SPLIT_PANE_65_35 Formless Workbench ---
  return (
    <div className="space-y-4">
      {createOpen && renderCreateModal()}

      {/* Incident Queue Selector Strip + New Ticket Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/95 px-4 py-3 shadow-xs ring-1 ring-slate-900/[0.04]">
        <div className="flex flex-wrap items-center gap-2 overflow-x-auto">
          {items.map((item) => {
            const active = item.id === selectedId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedId(item.id);
                  setEditingTitle(false);
                  setEditingDesc(false);
                }}
                className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs transition cursor-pointer ${
                  active
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-slate-50 text-slate-700 ring-1 ring-slate-200/70 hover:bg-slate-100"
                }`}
              >
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    item.priority === "P1"
                      ? "bg-rose-500 text-white"
                      : item.priority === "P2"
                        ? "bg-amber-400 text-slate-900"
                        : "bg-slate-300 text-slate-800"
                  }`}
                >
                  {item.priority}
                </span>
                <span className="font-mono text-[11px]">{item.ticketNo}</span>
                <span className="max-w-[160px] truncate font-medium">{item.title}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {hasSavedDraft && (
            <button
              type="button"
              onClick={() => {
                handleRestoreOfflineDraft();
                setCreateOpen(true);
              }}
              className="rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 cursor-pointer"
            >
              {t("incident.restoreDraft")}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t("incident.newTicket")}</span>
          </button>
        </div>
      </div>

      {inc && (
        <>
          {/* Top BMC Lifecycle Stepper Bar + Live SLA Countdown Pill */}
          <FormlessCard className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {LIFECYCLE_STEPS.map((st, idx) => {
                  const curIdx = LIFECYCLE_STEPS.indexOf(inc.state);
                  const isCurrent = st === inc.state;
                  const isDone = idx < curIdx && inc.state !== "PENDING";
                  return (
                    <div key={st} className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                          isCurrent
                            ? st === "PENDING"
                              ? "bg-amber-500 text-white shadow-xs"
                              : "bg-indigo-600 text-white shadow-xs"
                            : isDone
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {isDone && <Check className="h-3 w-3" />}
                        {t(`incident.states.${st}`)}
                      </span>
                      {idx < LIFECYCLE_STEPS.length - 1 && <span className="text-slate-300">›</span>}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {inc.sla && (
                  <StatusBadge tone={slaTone(inc.sla.status)} pulse={inc.sla.status === "RUNNING"}>
                    SLA {t(`incident.slaStatus.${inc.sla.status}`)} · v{inc.sla.timerVersion} ·{" "}
                    {inc.sla.breachAtUtc ? formatLocal(inc.sla.breachAtUtc) : formatDuration(inc.sla.remainingSeconds)}
                  </StatusBadge>
                )}
                {inc.allowedNextStates.map((nextSt) => (
                  <button
                    key={nextSt}
                    type="button"
                    onClick={() => void handleTransition(inc.id, nextSt)}
                    className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                      nextSt === "PENDING"
                        ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100"
                        : nextSt === "RESOLVED"
                          ? "bg-emerald-600 text-white hover:bg-emerald-700"
                          : "bg-slate-900 text-white hover:bg-slate-800"
                    }`}
                  >
                    {nextSt === "PENDING" ? (
                      <PauseCircle className="h-3.5 w-3.5" />
                    ) : (
                      <PlayCircle className="h-3.5 w-3.5" />
                    )}
                    <span>→ {t(`incident.states.${nextSt}`)}</span>
                  </button>
                ))}
              </div>
            </div>
          </FormlessCard>

          {/* BMC SPLIT_PANE_65_35: Left 65% (8 cols) Formless Snapshot + Right 35% (4 cols) Activity & SLA Rail */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
            {/* LEFT 65%: Formless Reading-First Snapshot */}
            <div className="lg:col-span-8 space-y-4">
              <FormlessCard className="p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <div className="flex items-center gap-2">
                    <code className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono font-bold text-indigo-700">
                      {inc.ticketNo}
                    </code>
                    <span>· {inc.bundleId}</span>
                    <span>· {inc.siteRegion}</span>
                  </div>
                  <span>{t("incident.inlineHint")}</span>
                </div>

                {/* Inline Editable Title */}
                {editingTitle ? (
                  <div className="flex items-center gap-2">
                    <input
                      autoFocus
                      value={draftTitle}
                      onChange={(e) => setDraftTitle(e.target.value)}
                      className="flex-1 rounded-xl bg-slate-50 px-3 py-2 text-lg font-bold text-slate-900 ring-2 ring-indigo-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveInline({ title: draftTitle })}
                      className="rounded-xl bg-slate-900 px-3 py-2 text-xs font-medium text-white cursor-pointer"
                    >
                      {t("incident.save")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingTitle(false)}
                      className="rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600 cursor-pointer"
                    >
                      {t("incident.cancel")}
                    </button>
                  </div>
                ) : (
                  <div
                    onClick={() => {
                      if (inc.state !== "CLOSED") {
                        setDraftTitle(inc.title);
                        setEditingTitle(true);
                      }
                    }}
                    className="group flex items-start justify-between gap-2 rounded-xl -mx-2 px-2 py-1 hover:bg-slate-50 transition cursor-pointer"
                  >
                    <h2 className="text-xl font-bold tracking-tight text-slate-900">{inc.title}</h2>
                    {inc.state !== "CLOSED" && (
                      <Edit3 className="h-4 w-4 shrink-0 text-slate-300 group-hover:text-indigo-600 mt-1" />
                    )}
                  </div>
                )}

                {/* Priority Bar (triggers live expr SLA recalculation & timer_version++) */}
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-slate-500">{t("incident.priorityLabel")}</div>
                  <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
                    {PRIORITIES.map((p) => (
                      <button
                        key={p}
                        type="button"
                        disabled={inc.state === "CLOSED"}
                        onClick={() => void handleSaveInline({ priority: p })}
                        className={`rounded-lg px-3.5 py-1 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                          inc.priority === p
                            ? p === "P1"
                              ? "bg-rose-600 text-white shadow-xs"
                              : p === "P2"
                                ? "bg-amber-500 text-white shadow-xs"
                                : "bg-slate-900 text-white shadow-xs"
                            : "text-slate-600 hover:bg-white"
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Inline Editable Description */}
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-slate-700">{t("incident.editDesc")}</div>
                  {editingDesc ? (
                    <div className="space-y-2">
                      <textarea
                        rows={4}
                        autoFocus
                        value={draftDesc}
                        onChange={(e) => setDraftDesc(e.target.value)}
                        className="w-full rounded-xl bg-slate-50 p-3 text-sm text-slate-800 ring-2 ring-indigo-500 focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSaveInline({ description: draftDesc })}
                          className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                        >
                          {t("incident.save")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDesc(false)}
                          className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs text-slate-600 cursor-pointer"
                        >
                          {t("incident.cancel")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      onClick={() => {
                        if (inc.state !== "CLOSED") {
                          setDraftDesc(inc.description);
                          setEditingDesc(true);
                        }
                      }}
                      className="group rounded-2xl bg-slate-50/80 p-4 text-sm leading-relaxed text-slate-700 hover:bg-indigo-50/30 transition cursor-pointer"
                    >
                      {inc.description || "—"}
                    </div>
                  )}
                </div>

                {/* Linked CMDB Primary CI & Live Blast Radius Micro-Card */}
                {detail.linkedCi && (
                  <div className="rounded-2xl bg-gradient-to-r from-indigo-50/70 to-teal-50/50 p-4 ring-1 ring-indigo-200/60">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white text-teal-700 shadow-2xs ring-1 ring-teal-200">
                          <CmdbClassIcon iconKey={detail.linkedCi.iconKey} className="h-5 w-5" />
                        </span>
                        <div>
                          <div className="text-[11px] font-medium text-indigo-700">
                            {t("incident.linkedCiTitle")}
                          </div>
                          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                            <BilingualText value={detail.linkedCi.name} locale={locale} />
                            <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                              {detail.linkedCi.ciCode}
                            </code>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge tone={detail.linkedCi.upstreamImpactedCount > 0 ? "warn" : "ok"}>
                          <Flame className="h-3 w-3" />
                          {t("incident.upstreamAffected", { count: detail.linkedCi.upstreamImpactedCount })}
                        </StatusBadge>
                        <button
                          type="button"
                          onClick={() => setActiveSection("cmdb")}
                          className="inline-flex items-center gap-1 rounded-xl bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 cursor-pointer"
                        >
                          <Network className="h-3.5 w-3.5" />
                          <span>{t("incident.openTopology")}</span>
                        </button>
                      </div>
                    </div>
                    {detail.linkedCi.topImpactedCodes.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {detail.linkedCi.topImpactedCodes.map((c) => (
                          <code
                            key={c}
                            className="rounded-md bg-white/90 px-2 py-0.5 font-mono text-[11px] text-amber-800 ring-1 ring-amber-200/80"
                          >
                            ↑ {c}
                          </code>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Hybrid JSON customFields */}
                {Object.keys(inc.customFields ?? {}).length > 0 && (
                  <div>
                    <div className="mb-2 text-xs font-semibold text-slate-700">{t("incident.customFieldsTitle")}</div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {Object.entries(inc.customFields).map(([k, v]) => (
                        <div key={k} className="rounded-xl bg-slate-50/90 px-3.5 py-2.5 ring-1 ring-slate-200/60">
                          <div className="font-mono text-[10px] text-slate-400">{k}</div>
                          <div className="mt-0.5 text-xs font-medium text-slate-800">{String(v)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </FormlessCard>
            </div>

            {/* RIGHT 35%: Activity Collaboration Stream & Zero-Polling SLA Clock */}
            <aside className="lg:col-span-4 space-y-4">
              <FormlessCard className="p-4">
                <div className="mb-4 grid grid-cols-2 rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setRightTab("activity")}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
                      rightTab === "activity" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>{t("incident.activityTab")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab("sla")}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition cursor-pointer ${
                      rightTab === "sla" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                    }`}
                  >
                    <Timer className="h-3.5 w-3.5" />
                    <span>{t("incident.slaTab")}</span>
                  </button>
                </div>

                {rightTab === "activity" ? (
                  <div className="space-y-4">
                    <form onSubmit={handlePostActivity} className="space-y-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setCommentVis("PUBLIC")}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                            commentVis === "PUBLIC" ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {t("incident.publicReply")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCommentVis("INTERNAL")}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                            commentVis === "INTERNAL" ? "bg-amber-500 text-white" : "bg-slate-100 text-slate-600"
                          }`}
                        >
                          {t("incident.internalNote")}
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        value={commentText}
                        onChange={(e) => setCommentText(e.target.value)}
                        placeholder={t("incident.commentPlaceholder")}
                        className="w-full rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-800 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                        >
                          <Send className="h-3 w-3" />
                          <span>{t("incident.postComment")}</span>
                        </button>
                      </div>
                    </form>

                    <ol className="space-y-3 border-t border-slate-100 pt-3 max-h-[420px] overflow-y-auto">
                      {detail.activities.map((act) => (
                        <li
                          key={act.id}
                          className={`rounded-xl p-3 text-xs ring-1 ${
                            act.visibility === "INTERNAL"
                              ? "bg-amber-50/70 ring-amber-200/70"
                              : "bg-slate-50/80 ring-slate-200/60"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                            <span className="font-semibold text-slate-800">{act.actorName}</span>
                            <span className="font-mono">{formatLocal(act.createdAtUtc)}</span>
                          </div>
                          <p className="mt-1 text-slate-700 leading-relaxed">{act.content}</p>
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {inc.sla && (
                      <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <BilingualText
                            value={inc.sla.policyName}
                            locale={locale}
                            className="font-bold text-slate-900"
                          />
                          <StatusBadge tone={slaTone(inc.sla.status)}>
                            {t(`incident.slaStatus.${inc.sla.status}`)}
                          </StatusBadge>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/60">
                            <div className="text-slate-400">{t("incident.slaTimerVersion")}</div>
                            <div className="font-mono text-sm font-bold text-indigo-700">v{inc.sla.timerVersion}</div>
                          </div>
                          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/60">
                            <div className="text-slate-400">{t("incident.slaElapsed")}</div>
                            <div className="font-mono text-sm font-bold text-slate-900">
                              {formatDuration(inc.sla.elapsedWorkSeconds)} / {formatDuration(inc.sla.targetSeconds)}
                            </div>
                          </div>
                          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/60 col-span-2">
                            <div className="flex items-center gap-1 text-slate-400">
                              <Clock className="h-3 w-3" />
                              {t("incident.slaWarnAt")}
                            </div>
                            <div className="font-mono font-semibold text-amber-700">
                              {inc.sla.warnAtUtc ?? "— (PAUSED / DONE)"}
                            </div>
                          </div>
                          <div className="rounded-lg bg-white p-2 ring-1 ring-slate-200/60 col-span-2">
                            <div className="flex items-center gap-1 text-slate-400">
                              <AlertCircle className="h-3 w-3" />
                              {t("incident.slaBreachAt")}
                            </div>
                            <div className="font-mono font-semibold text-rose-700">
                              {inc.sla.breachAtUtc ?? "— (PAUSED / DONE)"}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">{t("incident.triggersTitle")}</span>
                        <button
                          type="button"
                          onClick={() => void handleDispatchTriggers()}
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                        >
                          <Zap className="h-3 w-3" />
                          <span>{t("incident.dispatchNow")}</span>
                        </button>
                      </div>

                      {dispatchBanner && (
                        <div className="rounded-xl bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200">
                          {dispatchBanner}
                        </div>
                      )}

                      <div className="space-y-1.5 max-h-60 overflow-y-auto">
                        {detail.triggers.map((tr) => (
                          <div
                            key={tr.id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[11px] ring-1 ring-slate-200/70"
                          >
                            <div>
                              <span className="font-mono font-bold text-slate-800">
                                {tr.triggerType} (v{tr.timerVersion})
                              </span>
                              <div className="font-mono text-[10px] text-slate-400">{tr.fireAtUtc}</div>
                            </div>
                            <StatusBadge
                              tone={
                                tr.status === "FIRED"
                                  ? "error"
                                  : tr.status === "OBSOLETE"
                                    ? "neutral"
                                    : "info"
                              }
                            >
                              {tr.status}
                            </StatusBadge>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </FormlessCard>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
