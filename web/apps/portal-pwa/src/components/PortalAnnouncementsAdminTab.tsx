import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarRange,
  CheckCircle2,
  ExternalLink,
  Megaphone,
  Pin,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createAdminPortalAnnouncement,
  deleteAdminPortalAnnouncement,
  fetchAdminPortalAnnouncements,
  updateAdminPortalAnnouncement,
  type PortalAnnouncementDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

function toDateInput(iso?: string): string {
  if (!iso) return new Date().toISOString().slice(0, 10);
  return iso.slice(0, 10);
}

function addDaysISO(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function PortalAnnouncementsAdminTab() {
  const queryClient = useQueryClient();
  const { locale, accessToken } = useShellStore();
  const isZh = locale === "zh-CN";

  const annsQuery = useQuery({
    queryKey: ["admin-portal-announcements", accessToken],
    queryFn: () => fetchAdminPortalAnnouncements(accessToken!),
    enabled: Boolean(accessToken),
  });

  const announcements = annsQuery.data?.data.announcements ?? [];

  const [editingId, setEditingId] = useState<string | "NEW" | null>(null);
  const [titleZh, setTitleZh] = useState("");
  const [titleEn, setTitleEn] = useState("");
  const [contentZh, setContentZh] = useState("");
  const [contentEn, setContentEn] = useState("");
  const [level, setLevel] = useState<PortalAnnouncementDTO["level"]>("INFO");
  const [pinned, setPinned] = useState(false);
  const [startDate, setStartDate] = useState(addDaysISO(0));
  const [endDate, setEndDate] = useState(addDaysISO(14));
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const loadIntoEditor = (a: PortalAnnouncementDTO) => {
    setEditingId(a.id);
    setTitleZh(a.title["zh-CN"]);
    setTitleEn(a.title["en-US"]);
    setContentZh(a.content["zh-CN"]);
    setContentEn(a.content["en-US"]);
    setLevel(a.level);
    setPinned(a.pinned);
    setStartDate(toDateInput(a.startDateUtc));
    setEndDate(toDateInput(a.endDateUtc));
    setEnabled(a.enabled);
    setBanner(null);
  };

  useEffect(() => {
    if (editingId === null && announcements.length > 0) {
      loadIntoEditor(announcements[0]);
    }
  }, [announcements, editingId]);

  const startNew = () => {
    setEditingId("NEW");
    setTitleZh("");
    setTitleEn("");
    setContentZh("");
    setContentEn("");
    setLevel("INFO");
    setPinned(true);
    setStartDate(addDaysISO(0));
    setEndDate(addDaysISO(7));
    setEnabled(true);
    setBanner(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !titleZh.trim()) return;
    setSaving(true);
    setBanner(null);
    const payload = {
      title: { "zh-CN": titleZh.trim(), "en-US": titleEn.trim() || titleZh.trim() },
      content: { "zh-CN": contentZh.trim(), "en-US": contentEn.trim() || contentZh.trim() },
      level,
      pinned,
      startDateUtc: startDate,
      endDateUtc: endDate,
      enabled,
    };
    try {
      if (editingId === "NEW" || !editingId) {
        const res = await createAdminPortalAnnouncement(accessToken, payload);
        setEditingId(res.data.announcement.id);
        setBanner(
          isZh
            ? `已创建公告（当前状态：${res.data.announcement.runtimeStatus}）。仅在显示日期区间内才会展示给最终用户。`
            : `Announcement created (${res.data.announcement.runtimeStatus}).`,
        );
      } else {
        const res = await updateAdminPortalAnnouncement(accessToken, editingId, payload);
        setBanner(
          isZh
            ? `公告已保存（当前状态：${res.data.announcement.runtimeStatus}）。`
            : `Announcement updated (${res.data.announcement.runtimeStatus}).`,
        );
      }
      await queryClient.invalidateQueries({ queryKey: ["admin-portal-announcements"] });
      await queryClient.invalidateQueries({ queryKey: ["portal-runtime-config"] });
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!accessToken || !editingId || editingId === "NEW") return;
    await deleteAdminPortalAnnouncement(accessToken, editingId);
    setEditingId(null);
    setBanner(isZh ? "公告已删除。" : "Announcement deleted.");
    await queryClient.invalidateQueries({ queryKey: ["admin-portal-announcements"] });
    await queryClient.invalidateQueries({ queryKey: ["portal-runtime-config"] });
  };

  const statusMeta = (st: PortalAnnouncementDTO["runtimeStatus"]) => {
    switch (st) {
      case "ACTIVE":
        return { tone: "ok" as const, zh: "展示中", en: "ACTIVE" };
      case "SCHEDULED":
        return { tone: "info" as const, zh: "待生效（隐藏）", en: "SCHEDULED" };
      case "EXPIRED":
        return { tone: "neutral" as const, zh: "已过期（隐藏）", en: "EXPIRED" };
      default:
        return { tone: "warn" as const, zh: "已停用（隐藏）", en: "DISABLED" };
    }
  };

  return (
    <div className="space-y-4">
      {banner && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {banner}
          </span>
          <a
            href="#/portal"
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-white hover:bg-emerald-700"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{isZh ? "前往门户验证显示效果" : "Verify in Portal"}</span>
          </a>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
        {/* Left 5 cols: Announcements List with Live Date-Window Status */}
        <FormlessCard
          className="lg:col-span-5 p-4 space-y-3"
          title={isZh ? `门户公告列表 (${announcements.length})` : `Portal Announcements (${announcements.length})`}
          subtitle={isZh ? "仅「展示中」的公告会出现在最终用户门户，超出日期区间自动隐藏" : "Only ACTIVE announcements in date window show in End-User Portal"}
        >
          <button
            type="button"
            onClick={startNew}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isZh ? "新建排期公告" : "New Scheduled Announcement"}</span>
          </button>

          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
            {announcements.map((a) => {
              const sm = statusMeta(a.runtimeStatus);
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => loadIntoEditor(a)}
                  className={`w-full rounded-xl p-3 text-left transition ring-1 cursor-pointer space-y-1.5 ${
                    editingId === a.id
                      ? "bg-indigo-50 ring-2 ring-indigo-600"
                      : "bg-slate-50/80 ring-slate-200/70 hover:bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {a.pinned && <Pin className="h-3 w-3 text-amber-600" />}
                      <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                        {a.level}
                      </span>
                    </div>
                    <StatusBadge tone={sm.tone}>{isZh ? sm.zh : sm.en}</StatusBadge>
                  </div>
                  <div className="text-xs font-bold text-slate-900 line-clamp-1">
                    <BilingualText value={a.title} locale={locale} />
                  </div>
                  <div className="flex items-center gap-1 text-[10px] font-mono text-slate-500">
                    <CalendarRange className="h-3 w-3 text-indigo-500" />
                    <span>
                      {a.startDateUtc.slice(0, 10)} ~ {a.endDateUtc.slice(0, 10)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </FormlessCard>

        {/* Right 7 cols: Announcement & Date-Window Editor */}
        <form onSubmit={handleSave} className="lg:col-span-7">
          <FormlessCard
            className="p-5 space-y-4 text-xs"
            title={
              editingId === "NEW"
                ? isZh
                  ? "新建门户公告"
                  : "Create Portal Announcement"
                : isZh
                  ? "编辑公告与显示日期区间"
                  : "Edit Announcement & Display Dates"
            }
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-medium text-slate-700">{isZh ? "公告标题 (中文) *" : "Title (ZH) *"}</span>
                <input
                  required
                  value={titleZh}
                  onChange={(e) => setTitleZh(e.target.value)}
                  placeholder={isZh ? "例如：本周末财务系统升级维护通知" : "Announcement headline"}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">{isZh ? "公告标题 (English)" : "Title (EN)"}</span>
                <input
                  value={titleEn}
                  onChange={(e) => setTitleEn(e.target.value)}
                  placeholder="English title (auto-fills if empty)"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-medium text-slate-700">{isZh ? "公告详情正文 (中文)" : "Content (ZH)"}</span>
                <textarea
                  rows={4}
                  value={contentZh}
                  onChange={(e) => setContentZh(e.target.value)}
                  placeholder={isZh ? "输入向最终用户展示的详细说明、影响范围与联系渠道..." : "Detailed notice..."}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3"
                />
              </label>
              <label className="block">
                <span className="font-medium text-slate-700">{isZh ? "公告详情正文 (English)" : "Content (EN)"}</span>
                <textarea
                  rows={4}
                  value={contentEn}
                  onChange={(e) => setContentEn(e.target.value)}
                  placeholder="Optional English notice body..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-3"
                />
              </label>
            </div>

            {/* Display Date Range Control */}
            <div className="rounded-2xl bg-indigo-50/60 p-4 ring-1 ring-indigo-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-bold text-indigo-900">
                  <CalendarRange className="h-4 w-4 text-indigo-600" />
                  <span>{isZh ? "公告显示日期区间（仅区间内向最终用户显示）" : "Display Date Window"}</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate(addDaysISO(0));
                      setEndDate(addDaysISO(7));
                    }}
                    className="rounded-lg bg-white px-2 py-1 text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                  >
                    {isZh ? "今日起 7 天（立即生效）" : "Next 7 Days"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate(addDaysISO(30));
                      setEndDate(addDaysISO(45));
                    }}
                    className="rounded-lg bg-white px-2 py-1 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer"
                  >
                    {isZh ? "设下月排期（验证不显示）" : "Schedule Next Month"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate(addDaysISO(-10));
                      setEndDate(addDaysISO(-2));
                    }}
                    className="rounded-lg bg-white px-2 py-1 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer"
                  >
                    {isZh ? "设已过期（验证隐藏）" : "Set Expired"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-indigo-900 font-medium">{isZh ? "开始显示日期 (含当日 00:00)" : "Start Date"}</span>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-indigo-900 font-medium">{isZh ? "结束显示日期 (含当日 23:59)" : "End Date"}</span>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-indigo-200 bg-white px-3 py-2 font-mono"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 items-center">
              <label className="block">
                <span className="font-medium text-slate-700">{isZh ? "公告级别样式" : "Severity Level"}</span>
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value as PortalAnnouncementDTO["level"])}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <option value="INFO">{isZh ? "普通通知 (蓝色 INFO)" : "Info (Blue)"}</option>
                  <option value="WARNING">{isZh ? "重要提醒 (琥珀 WARNING)" : "Warning (Amber)"}</option>
                  <option value="URGENT">{isZh ? "紧急公告 (红色 URGENT)" : "Urgent (Red)"}</option>
                  <option value="MAINTENANCE">{isZh ? "维护窗口 (紫色 MAINTENANCE)" : "Maintenance (Violet)"}</option>
                </select>
              </label>

              <label className="mt-4 flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
                <span>{isZh ? "置顶优先展示" : "Pin to Top"}</span>
              </label>

              <label className="mt-4 flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                <span>{isZh ? "启用该公告" : "Enabled"}</span>
              </label>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              {editingId && editingId !== "NEW" ? (
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-2 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{isZh ? "删除公告" : "Delete"}</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <Megaphone className="h-3.5 w-3.5" />
                  {isZh ? "支持随时修改显示日期窗口" : "Adjust display dates anytime"}
                </span>
              )}
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-4 w-4" />
                <span>{saving ? (isZh ? "保存中..." : "Saving...") : isZh ? "保存公告排期" : "Save Announcement"}</span>
              </button>
            </div>
          </FormlessCard>
        </form>
      </div>
    </div>
  );
}
