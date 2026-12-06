import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Activity,
  BarChart3,
  Box,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Cpu,
  Crown,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  Flame,
  GitBranch,
  Globe,
  Layers,
  Monitor,
  Network,
  RefreshCw,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  UserCircle2,
  Wand2,
} from "lucide-react";
import {
  BilingualText,
  FormlessCard,
  StatusBadge,
  type SupportedLocale,
} from "@opsplatform/formless-ui";
import {
  fetchAuthMe,
  fetchSystemBundles,
  fetchSystemHealth,
  fetchSystemLicenseStatus,
  loginWithCredentials,
  reloadSystemBundles,
  type BundleDetailItem,
} from "@opsplatform/api-client";
import { useShellStore, type MainSection } from "./store/useShellStore";
import { AuthSwitchModal } from "./components/AuthSwitchModal";
import { OrgTimezonePanel } from "./components/OrgTimezonePanel";
import { WorkCalendarPanel } from "./components/WorkCalendarPanel";
import { IamScopePanel } from "./components/IamScopePanel";
import { CmdbTopologyPanel } from "./components/CmdbTopologyPanel";
import { IncidentWorkbenchPanel } from "./components/IncidentWorkbenchPanel";
import { ServiceRequestWorkbenchPanel } from "./components/ServiceRequestWorkbenchPanel";
import { CatalogAdminPanel } from "./components/CatalogAdminPanel";
import { EndUserPortal } from "./components/EndUserPortal";
import { WorkflowStudioPanel } from "./components/WorkflowStudioPanel";
import { ChangeManagementPanel } from "./components/ChangeManagementPanel";
import { AIOpsStudioPanel } from "./components/AIOpsStudioPanel";
import { VibecodingStudioPanel } from "./components/VibecodingStudioPanel";
import { SuperAdminLicensePanel } from "./components/SuperAdminLicensePanel";
import { ReportsPanel } from "./components/ReportsPanel";
import { LicenseExpiryAlert } from "./components/LicenseExpiryModal";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function App() {
  const { t, i18n } = useTranslation();
  const {
    locale,
    viewportPreview,
    activeSection,
    accessToken,
    profile,
    endUserPortalPreview,
    setLocale,
    setViewportPreview,
    setActiveSection,
    setAuthSession,
    setProfile,
    setAuthModalOpen,
    setEndUserPortalPreview,
  } = useShellStore();

  const [expandedBundle, setExpandedBundle] = useState<string | null>(null);
  const [reloadBanner, setReloadBanner] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaReady, setPwaReady] = useState(false);

  // Auto-establish default M1 demo session (admin@demo) on first visit if no session token exists
  useEffect(() => {
    if (!accessToken) {
      void loginWithCredentials("demo", "admin", "Admin@2026")
        .then((res) => setAuthSession(res.data.accessToken, res.data.profile))
        .catch(() => {});
    }
  }, [accessToken, setAuthSession]);

  const meQuery = useQuery({
    queryKey: ["auth-me", accessToken],
    queryFn: () => fetchAuthMe(accessToken!),
    enabled: Boolean(accessToken),
  });

  useEffect(() => {
    if (meQuery.data?.data.profile) {
      setProfile(meQuery.data.data.profile);
    }
  }, [meQuery.data, setProfile]);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      setPwaReady(true);
    }
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
      setPwaReady(true);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", onBeforeInstall);
  }, []);

  const activeTenantID = profile?.tenantId ?? 1001;

  const healthQuery = useQuery({
    queryKey: ["system-health", activeTenantID],
    queryFn: () => fetchSystemHealth(activeTenantID),
    refetchInterval: 15000,
  });

  const bundlesQuery = useQuery({
    queryKey: ["system-bundles", activeTenantID],
    queryFn: () => fetchSystemBundles(activeTenantID),
  });

  const licenseStatusQuery = useQuery({
    queryKey: ["system-license-status"],
    queryFn: () => fetchSystemLicenseStatus(),
    refetchInterval: 30000,
  });

  const handleToggleLocale = () => {
    const next: SupportedLocale = locale === "zh-CN" ? "en-US" : "zh-CN";
    setLocale(next);
    void i18n.changeLanguage(next);
    document.documentElement.lang = next;
  };

  const handleRefresh = () => {
    void healthQuery.refetch();
    void bundlesQuery.refetch();
    void meQuery.refetch();
  };

  const handleInstallPWA = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  const health = healthQuery.data?.data;
  const healthRtt = healthQuery.data?.clientRttMs;
  const bundlesData = bundlesQuery.data?.data;
  const isSimulatedMobile = viewportPreview === "mobile";

  const handleReloadBundles = async () => {
    if (!accessToken) return;
    const res = await reloadSystemBundles(accessToken);
    setReloadBanner(
      t("incident.reloadedMsg", {
        count: res.data.totalBundles,
        times: res.data.reloadCount,
      }),
    );
    void bundlesQuery.refetch();
    void healthQuery.refetch();
  };

  const isStrictEndUser = Boolean(
    profile &&
      profile.bindings.length > 0 &&
      profile.bindings.every((b) => b.roleCode === "REQUESTER"),
  );

  const navItems: { key: MainSection; label: string; icon: React.ReactNode }[] = [
    { key: "posture", label: t("nav.posture"), icon: <Activity className="h-4 w-4" /> },
    { key: "requests", label: t("nav.requests"), icon: <ShoppingBag className="h-4 w-4" /> },
    { key: "incidents", label: t("nav.incidents"), icon: <Flame className="h-4 w-4" /> },
    { key: "changes", label: t("nav.changes"), icon: <Layers className="h-4 w-4 text-indigo-500" /> },
    { key: "workflow", label: t("nav.workflow"), icon: <GitBranch className="h-4 w-4" /> },
    { key: "ai_rca", label: t("nav.ai_rca"), icon: <Sparkles className="h-4 w-4 text-violet-500" /> },
    { key: "vibecoding", label: t("nav.vibecoding"), icon: <Wand2 className="h-4 w-4 text-emerald-500" /> },
    { key: "catalog_admin", label: t("nav.catalog_admin"), icon: <Settings2 className="h-4 w-4" /> },
    { key: "cmdb", label: t("nav.cmdb"), icon: <Network className="h-4 w-4" /> },
    { key: "reports", label: locale === "zh-CN" ? "统计报表" : "Reports", icon: <BarChart3 className="h-4 w-4 text-sky-600" /> },
    { key: "org", label: t("nav.org"), icon: <Building2 className="h-4 w-4" /> },
    { key: "calendar", label: t("nav.calendar"), icon: <CalendarDays className="h-4 w-4" /> },
    { key: "iam", label: t("nav.iam"), icon: <ShieldCheck className="h-4 w-4" /> },
    { key: "superadmin", label: t("nav.superadmin"), icon: <Crown className="h-4 w-4 text-amber-500" /> },
  ];

  const renderHealthCard = () => (
    <FormlessCard
      title={t("health.title")}
      subtitle={t("health.subtitle")}
      headerRight={
        <div className="flex items-center gap-2">
          {health ? (
            <StatusBadge tone={health.status === "ok" ? "ok" : "warn"} pulse>
              {health.status === "ok" ? t("health.statusOk") : t("health.statusDegraded")}
            </StatusBadge>
          ) : (
            <StatusBadge tone="neutral">{t("health.loading")}</StatusBadge>
          )}
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200 transition cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${healthQuery.isFetching ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">{t("header.refresh")}</span>
          </button>
        </div>
      }
    >
      {healthQuery.isError ? (
        <div className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {t("health.error")}
        </div>
      ) : !health ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((k) => (
            <div key={k} className="h-20 animate-pulse rounded-xl bg-slate-100" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <MetricTile
            icon={<Database className="h-4 w-4 text-emerald-600" />}
            label={t("health.dbStatus")}
            value={
              <span className="flex items-center gap-2">
                <span>{health.database.status === "up" ? t("health.dbUp") : t("health.dbDown")}</span>
                <span className="text-xs font-normal text-emerald-600">
                  {health.database.latencyMs.toFixed(2)} ms
                </span>
              </span>
            }
            footnote={`${health.database.dialect.toUpperCase()} · ${
              health.database.mode === "embedded-sqlite"
                ? t("health.modeEmbedded")
                : t("health.modeExternal")
            }`}
          />
          <MetricTile
            icon={<Cpu className="h-4 w-4 text-indigo-600" />}
            label={t("health.runtime")}
            value={`${health.runtime.goos}/${health.runtime.goarch}`}
            footnote={`${health.runtime.goVersion} · ${t("health.cgoOff")}`}
          />
          <MetricTile
            icon={<Clock className="h-4 w-4 text-sky-600" />}
            label={t("health.serverUtc")}
            value={health.serverTimeUtc.replace("T", " ").replace("Z", " UTC")}
            footnote={`${t("health.clientRtt")}: ${healthRtt ?? 0} ms`}
          />
        </div>
      )}
    </FormlessCard>
  );

  const renderBundleCard = (bundle: BundleDetailItem) => {
    const isExpanded = expandedBundle === bundle.id;
    return (
      <FormlessCard
        key={bundle.id}
        interactive
        className="p-4"
        title={
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Box className="h-4 w-4" />
            </span>
            <BilingualText value={bundle.displayName} locale={locale} className="text-[15px] font-semibold text-slate-900" />
            <code className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-mono text-slate-600">
              {bundle.id}
            </code>
          </div>
        }
        subtitle={<BilingualText value={bundle.description} locale={locale} />}
        headerRight={
          <StatusBadge tone={bundle.schemaValid ? "ok" : "error"}>
            {bundle.schemaValid ? t("bundles.schemaValid") : t("bundles.schemaInvalid")}
          </StatusBadge>
        }
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span className="rounded-md bg-slate-100/80 px-2 py-0.5 font-medium text-slate-700">
            v{bundle.version}
          </span>
          <span className="rounded-md bg-emerald-50/80 px-2 py-0.5 font-medium text-emerald-700">
            {t("bundles.license")}: {bundle.license}
          </span>
          {bundle.entities[0] && (
            <>
              <span className="rounded-md bg-indigo-50/70 px-2 py-0.5 text-indigo-700">
                {t("bundles.desktopView")}: {bundle.entities[0].progressiveViews.desktop}
              </span>
              <span className="rounded-md bg-sky-50/70 px-2 py-0.5 text-sky-700">
                {t("bundles.mobileView")}: {bundle.entities[0].progressiveViews.mobile}
              </span>
            </>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-slate-600">{t("bundles.dependencies")}:</span>
            {bundle.dependencies.length === 0 ? (
              <span>{t("bundles.noDeps")}</span>
            ) : (
              bundle.dependencies.map((dep) => (
                <code key={dep} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                  {dep}
                </code>
              ))
            )}
          </div>
          <button
            type="button"
            onClick={() => setExpandedBundle(isExpanded ? null : bundle.id)}
            className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
          >
            {isExpanded ? t("bundles.collapseFields") : t("bundles.expandFields")}
            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {isExpanded && (
          <div className="mt-3 space-y-3 rounded-xl bg-slate-50/90 p-3.5">
            {bundle.entities.map((ent) => (
              <div key={ent.ref} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <BilingualText value={ent.displayName} locale={locale} className="text-xs font-semibold text-slate-800" />
                    <code className="rounded bg-white px-1.5 py-0.5 text-[11px] font-mono text-indigo-700 ring-1 ring-slate-200">
                      {ent.ref}
                    </code>
                  </div>
                  <span className="text-[11px] text-slate-500">{t("bundles.storageHybrid")}</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                      {t("bundles.systemFields")}
                    </div>
                    <div className="space-y-1">
                      {ent.systemFields.map((f) => (
                        <div key={f.name} className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-xs ring-1 ring-slate-200/70">
                          <BilingualText value={f.label} locale={locale} className="font-medium text-slate-800" />
                          <code className="font-mono text-[11px] text-slate-500">{f.name}:{f.type}</code>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-medium uppercase tracking-wide text-slate-400">
                      {t("bundles.customFields")}
                    </div>
                    <div className="space-y-1">
                      {(ent.customFields ?? []).map((f) => (
                        <div key={f.name} className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-xs ring-1 ring-slate-200/70">
                          <BilingualText value={f.label} locale={locale} className="font-medium text-slate-800" />
                          <code className="font-mono text-[11px] text-slate-500">{f.name}:{f.type}</code>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </FormlessCard>
    );
  };

  const renderPostureSection = () => (
    <div className="space-y-5">
      {renderHealthCard()}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">{t("bundles.title")}</h3>
            <p className="text-xs text-slate-500">{t("bundles.subtitle")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {accessToken && (
              <button
                type="button"
                onClick={() => void handleReloadBundles()}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t("incident.reloadBundles")}</span>
              </button>
            )}
            {bundlesData && (
              <StatusBadge tone={bundlesData.allValid ? "ok" : "error"}>
                {bundlesData.allValid
                  ? t("bundles.allPassed", { count: bundlesData.total })
                  : t("bundles.hasErrors")}
              </StatusBadge>
            )}
          </div>
        </div>
        {reloadBanner && (
          <div className="rounded-xl bg-emerald-50 px-3.5 py-2 text-xs text-emerald-800 ring-1 ring-emerald-200">
            {reloadBanner}
          </div>
        )}
        <div className="space-y-3">{(bundlesData?.bundles ?? []).map(renderBundleCard)}</div>
      </div>
    </div>
  );

  const renderMainLeftPane = (mobileMode = false) => {
    switch (activeSection) {
      case "requests":
        return <ServiceRequestWorkbenchPanel />;
      case "catalog_admin":
        return <CatalogAdminPanel />;
      case "workflow":
        return <WorkflowStudioPanel />;
      case "changes":
        return <ChangeManagementPanel />;
      case "ai_rca":
        return <AIOpsStudioPanel />;
      case "vibecoding":
        return <VibecodingStudioPanel />;
      case "incidents":
        return <IncidentWorkbenchPanel isMobile={mobileMode} />;
      case "cmdb":
        return <CmdbTopologyPanel />;
      case "reports":
        return <ReportsPanel />;
      case "org":
        return <OrgTimezonePanel />;
      case "calendar":
        return <WorkCalendarPanel />;
      case "iam":
        return <IamScopePanel />;
      case "superadmin":
        return <SuperAdminLicensePanel />;
      default:
        return renderPostureSection();
    }
  };

  const renderTimelineRail = () => {
    const events = [
      { title: t("timeline.items.kernelBoot"), desc: t("timeline.items.kernelBootDesc"), tone: "ok" as const },
      { title: t("timeline.items.m1Auth"), desc: t("timeline.items.m1AuthDesc"), tone: "ok" as const },
      { title: t("timeline.items.m1Calendar"), desc: t("timeline.items.m1CalendarDesc"), tone: "ok" as const },
      { title: t("timeline.items.m1Iam"), desc: t("timeline.items.m1IamDesc"), tone: "ok" as const },
      { title: t("timeline.items.openApi"), desc: t("timeline.items.openApiDesc"), tone: "info" as const },
    ];

    return (
      <div className="space-y-4">
        <FormlessCard
          title={t("timeline.title")}
          subtitle={t("timeline.subtitle")}
          headerRight={<StatusBadge tone="info">{t("timeline.milestoneBadge")}</StatusBadge>}
        >
          <ol className="relative space-y-4 border-l border-slate-200/80 pl-4 ml-1.5">
            {events.map((ev, idx) => (
              <li key={idx} className="relative">
                <span
                  className={`absolute -left-[21px] top-1 flex h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                    ev.tone === "ok" ? "bg-emerald-500" : "bg-indigo-500"
                  }`}
                />
                <div className="text-xs font-semibold text-slate-900">{ev.title}</div>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{ev.desc}</p>
              </li>
            ))}
          </ol>
        </FormlessCard>

        <FormlessCard className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white ring-0">
          <div className="flex items-start gap-3">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/10 text-sky-300">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h3 className="text-xs font-semibold tracking-wide text-sky-200">
                {t("timeline.roadmapTitle")}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-300">
                {t("timeline.roadmapDesc")}
              </p>
            </div>
          </div>
        </FormlessCard>
      </div>
    );
  };

  // Strict Role Isolation: End Users (REQUESTER only) OR IT previewing #/portal see standalone BMC DWP Self-Service Portal!
  if (isStrictEndUser || endUserPortalPreview) {
    return (
      <>
        <AuthSwitchModal />
        <LicenseExpiryAlert status={licenseStatusQuery.data?.data.status} />
        <EndUserPortal
          isStrictEndUser={isStrictEndUser}
          onExitPreview={() => setEndUserPortalPreview(false)}
          onToggleLocale={handleToggleLocale}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#f7f8fa] pb-20 md:pb-10">
      <AuthSwitchModal />
      <LicenseExpiryAlert status={licenseStatusQuery.data?.data.status} />

      {/* Top Formless Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-sky-400 shadow-sm">
              <Layers className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-slate-900">
                  {t("brand.name")}
                </span>
                <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                  {health?.version ?? "v0.2.0-alpha"}
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-500 sm:block">
                {t("brand.subtitle")}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Standalone End-User Self-Service Portal Quick Entry (#/portal) */}
            <button
              type="button"
              onClick={() => setEndUserPortalPreview(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0c233c] px-3 py-1.5 text-xs font-semibold text-sky-200 shadow-xs hover:bg-indigo-800 transition cursor-pointer"
              title="Open BMC DWP End-User Self-Service Portal (#/portal)"
            >
              <ShoppingBag className="h-3.5 w-3.5 text-sky-300" />
              <span>{locale === "zh-CN" ? "最终用户门户" : "End-User Portal"}</span>
            </button>

            {/* Active Identity / Multi-Tenant Persona Switcher Button */}
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-800 ring-1 ring-indigo-200/70 hover:bg-indigo-100 transition cursor-pointer"
            >
              <UserCircle2 className="h-4 w-4 text-indigo-600" />
              <span>
                {profile ? (
                  <>
                    <BilingualText value={profile.displayName} locale={locale} /> · #{profile.tenantId}
                  </>
                ) : (
                  t("header.switchUser")
                )}
              </span>
            </button>

            <StatusBadge tone={pwaReady ? "ok" : "neutral"} pulse={pwaReady}>
              {t("header.pwaReady")}
            </StatusBadge>

            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPWA}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-indigo-700 transition cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{t("header.pwaInstall")}</span>
              </button>
            )}

            <a
              href="/api/v1/docs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 transition"
            >
              <FileCode2 className="h-3.5 w-3.5 text-slate-600" />
              <span className="hidden sm:inline">{t("header.apiDocs")}</span>
              <ExternalLink className="h-3 w-3 text-slate-400" />
            </a>

            <button
              type="button"
              onClick={handleToggleLocale}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-slate-800 transition cursor-pointer"
              aria-label="Toggle language"
            >
              <Globe className="h-3.5 w-3.5 text-sky-300" />
              <span>{t("header.switchLang")}</span>
            </button>
          </div>
        </div>

        {/* Dedicated Always-Visible Module Navigation Strip */}
        <div className="border-t border-slate-100 bg-slate-50/70">
          <nav className="mx-auto flex max-w-[1440px] items-center gap-1.5 overflow-x-auto px-4 py-2 sm:px-6">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveSection(item.key)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                  activeSection === item.key
                    ? "bg-slate-900 text-white shadow-xs"
                    : "bg-white/90 text-slate-600 ring-1 ring-slate-200/70 hover:bg-white hover:text-slate-900"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 pt-5 sm:px-6">
        {/* Viewport Comparison Banner */}
        <div className="mb-5 hidden items-center justify-between gap-4 rounded-2xl bg-white/80 px-4 py-3 shadow-2xs ring-1 ring-slate-900/[0.04] md:flex">
          <div className="flex items-center gap-2.5 text-xs text-slate-600">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-indigo-600" />
            <span className="font-semibold text-slate-800">{t("viewport.label")}:</span>
            <span>{isSimulatedMobile ? t("viewport.hintMobile") : t("viewport.hintDesktop")}</span>
          </div>
          <div className="inline-flex shrink-0 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setViewportPreview("desktop")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition cursor-pointer ${
                !isSimulatedMobile ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              {t("viewport.desktopMode")}
            </button>
            <button
              type="button"
              onClick={() => setViewportPreview("mobile")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition cursor-pointer ${
                isSimulatedMobile ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              {t("viewport.mobileMode")}
            </button>
          </div>
        </div>

        {/* Adaptive Workspace */}
        {isSimulatedMobile ? (
          <div className="mx-auto max-w-[420px] rounded-[28px] border-[6px] border-slate-900 bg-[#f7f8fa] shadow-2xl overflow-hidden">
            <div className="bg-slate-900 px-4 py-2 text-center text-[11px] font-medium text-slate-300">
              PWA ACTION_CARD_STREAM · 390px Preview
            </div>
            <div className="max-h-[680px] overflow-y-auto p-3.5 space-y-4">
              {renderMainLeftPane(true)}
            </div>
            <div className="flex overflow-x-auto border-t border-slate-200 bg-white px-1 py-2 gap-1">
              {navItems.map((item) => (
                <div key={item.key} className="min-w-[66px] shrink-0">
                  <MobileTabButton
                    active={activeSection === item.key}
                    onClick={() => setActiveSection(item.key)}
                    icon={item.icon}
                    label={item.label}
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {activeSection === "incidents" ||
            activeSection === "requests" ||
            activeSection === "changes" ||
            activeSection === "ai_rca" ||
            activeSection === "vibecoding" ||
            activeSection === "catalog_admin" ||
            activeSection === "workflow" ||
            activeSection === "cmdb" ||
            activeSection === "reports" ||
            activeSection === "org" ||
            activeSection === "calendar" ||
            activeSection === "superadmin" ? (
              <div className="hidden md:block">{renderMainLeftPane(false)}</div>
            ) : (
              <div className="hidden md:grid md:grid-cols-12 md:gap-5 items-start">
                <div className="col-span-8 space-y-5">{renderMainLeftPane(false)}</div>
                <aside className="col-span-4 space-y-5">{renderTimelineRail()}</aside>
              </div>
            )}
            <div className="space-y-4 md:hidden">{renderMainLeftPane(true)}</div>
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto gap-1 border-t border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-md md:hidden">
        {navItems.map((item) => (
          <div key={item.key} className="min-w-[68px] shrink-0">
            <MobileTabButton
              active={activeSection === item.key}
              onClick={() => setActiveSection(item.key)}
              icon={item.icon}
              label={item.label}
            />
          </div>
        ))}
      </nav>
    </div>
  );
}

function MetricTile({
  icon,
  label,
  value,
  footnote,
}: {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  footnote: string;
}) {
  return (
    <div className="rounded-xl bg-slate-50/90 p-3.5 ring-1 ring-slate-200/60">
      <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
        {icon}
        <span>{label}</span>
      </div>
      <div className="mt-2 text-sm font-semibold text-slate-900 break-all">{value}</div>
      <div className="mt-1 text-[11px] text-slate-500 truncate">{footnote}</div>
    </div>
  );
}

function MobileTabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition cursor-pointer ${
        active ? "text-indigo-600 bg-indigo-50/70" : "text-slate-500"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
