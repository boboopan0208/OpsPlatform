import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Building2, Clock, Globe2, MapPin, Users } from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import { fetchOrgOverview, updateUserPreferences } from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

const TZ_PRESETS = [
  "",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "America/New_York",
  "Europe/London",
  "UTC",
];

export function OrgTimezonePanel() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, setProfile } = useShellStore();
  const [selectedTZ, setSelectedTZ] = useState(profile?.preferredTimezone ?? "");
  const [saving, setSaving] = useState(false);

  const orgQuery = useQuery({
    queryKey: ["org-overview", accessToken],
    queryFn: () => fetchOrgOverview(accessToken!),
    enabled: Boolean(accessToken),
  });

  const handleSaveTZ = async (tzValue: string) => {
    if (!accessToken) return;
    setSaving(true);
    try {
      const res = await updateUserPreferences(accessToken, tzValue, locale);
      setProfile(res.data.profile);
      setSelectedTZ(res.data.profile.preferredTimezone);
      void queryClient.invalidateQueries({ queryKey: ["auth-me"] });
    } finally {
      setSaving(false);
    }
  };

  const org = orgQuery.data?.data;
  const effectiveTZ = profile?.timezoneResolved.effectiveTimezone ?? "UTC";
  const nowDate = new Date();
  let formattedLocal = nowDate.toISOString();
  try {
    formattedLocal = new Intl.DateTimeFormat(locale, {
      timeZone: effectiveTZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZoneName: "short",
    }).format(nowDate);
  } catch {
    formattedLocal = nowDate.toISOString();
  }

  return (
    <div className="space-y-5">
      {/* 3-Tier Timezone Fallback Interactive Card */}
      <FormlessCard
        title={t("org.tzTesterTitle")}
        subtitle={t("org.tzTesterSubtitle")}
        headerRight={
          profile && (
            <StatusBadge tone="info">
              {t(`org.sourceMap.${profile.timezoneResolved.source}`)} ({profile.timezoneResolved.utcOffset})
            </StatusBadge>
          )
        }
      >
        {profile && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/60">
                <div className="text-[11px] font-medium text-slate-500">{t("org.userPref")}</div>
                <div className="mt-1 font-mono text-xs font-semibold text-slate-900">
                  {profile.preferredTimezone || "— (Empty)"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/60">
                <div className="text-[11px] font-medium text-slate-500">{t("org.siteTz")}</div>
                <div className="mt-1 font-mono text-xs font-semibold text-slate-900">
                  {profile.siteTimezone || "—"}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200/60">
                <div className="text-[11px] font-medium text-slate-500">{t("org.tenantTz")}</div>
                <div className="mt-1 font-mono text-xs font-semibold text-slate-900">
                  {profile.tenantTimezone || "UTC"}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 rounded-2xl bg-indigo-50/50 p-4 ring-1 ring-indigo-100">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-indigo-700">
                  <Clock className="h-3.5 w-3.5" />
                  <span>{t("org.utcNow")}</span>
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
                  {nowDate.toISOString().replace("T", " ").slice(0, 19)} UTC
                </div>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                  <Globe2 className="h-3.5 w-3.5" />
                  <span>
                    {t("org.localNow")} ({effectiveTZ})
                  </span>
                </div>
                <div className="mt-1 font-mono text-sm font-semibold text-emerald-800">
                  {formattedLocal}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedTZ}
                onChange={(e) => setSelectedTZ(e.target.value)}
                className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-800 ring-1 ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {TZ_PRESETS.map((tz) => (
                  <option key={tz || "empty"} value={tz}>
                    {tz === "" ? t("org.unsetPref") : tz}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveTZ(selectedTZ)}
                className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 transition cursor-pointer disabled:opacity-50"
              >
                {t("org.savePref")}
              </button>
            </div>
          </div>
        )}
      </FormlessCard>

      {/* Sites + Org Units + Support Groups */}
      {org && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <FormlessCard title={t("org.sitesTitle")}>
            <div className="space-y-2">
              {org.sites.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded-xl bg-slate-50/90 px-3.5 py-2.5 text-xs ring-1 ring-slate-200/60"
                >
                  <div className="flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 text-indigo-600" />
                    <div>
                      <BilingualText value={s.name} locale={locale} className="font-semibold text-slate-900" />
                      <div className="text-[11px] text-slate-500">
                        {s.code} · {s.regionCode}
                      </div>
                    </div>
                  </div>
                  <code className="rounded-lg bg-white px-2 py-0.5 font-mono text-[11px] text-indigo-700 ring-1 ring-slate-200">
                    {s.timezone}
                  </code>
                </div>
              ))}
            </div>
          </FormlessCard>

          <FormlessCard title={t("org.supportGroupsTitle")}>
            <div className="space-y-2">
              {org.supportGroups.map((sg) => (
                <div
                  key={sg.id}
                  className="flex items-center justify-between rounded-xl bg-slate-50/90 px-3.5 py-2.5 text-xs ring-1 ring-slate-200/60"
                >
                  <div className="flex items-center gap-2">
                    <Users className="h-3.5 w-3.5 text-emerald-600" />
                    <div>
                      <BilingualText value={sg.name} locale={locale} className="font-semibold text-slate-900" />
                      <div className="text-[11px] text-slate-500">
                        {sg.code} · ID #{sg.id}
                      </div>
                    </div>
                  </div>
                  <span className="rounded-lg bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600 ring-1 ring-slate-200">
                    Schedule #{sg.scheduleId}
                  </span>
                </div>
              ))}
            </div>
          </FormlessCard>

          <FormlessCard title={t("org.orgUnitsTitle")} className="lg:col-span-2">
            <div className="space-y-2">
              {org.orgUnits.map((o) => {
                const depth = Math.max(0, o.orgPath.split("/").filter(Boolean).length - 1);
                return (
                  <div
                    key={o.id}
                    style={{ marginLeft: `${depth * 18}px` }}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50/90 px-3.5 py-2 text-xs ring-1 ring-slate-200/60"
                  >
                    <div className="flex items-center gap-2">
                      <Building2 className="h-3.5 w-3.5 text-sky-600" />
                      <BilingualText value={o.name} locale={locale} className="font-semibold text-slate-900" />
                      <span className="text-[11px] text-slate-400">({o.code})</span>
                    </div>
                    <code className="rounded bg-white px-2 py-0.5 font-mono text-[11px] text-slate-600 ring-1 ring-slate-200">
                      {o.orgPath}
                    </code>
                  </div>
                );
              })}
            </div>
          </FormlessCard>
        </div>
      )}
    </div>
  );
}
