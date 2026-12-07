import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  Box,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  Globe,
  LogOut,
  Menu,
  Monitor,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  UserCircle2,
  Wrench,
  X,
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
  globalFuzzySearch,
  logoutSession,
  reloadSystemBundles,
  type BundleDetailItem,
  type GlobalSearchHitDTO,
} from "@opsplatform/api-client";
import {
  resolvePortalAccess,
  useShellStore,
  type PortalEntry,
} from "./store/useShellStore";
import { AuthSwitchModal } from "./components/AuthSwitchModal";
import { LoginPage } from "./components/LoginPage";
import { DirectorySyncAdminPanel } from "./components/DirectorySyncAdminPanel";
import { NotifyEngineAdminPanel } from "./components/NotifyEngineAdminPanel";
import { OrgTimezonePanel } from "./components/OrgTimezonePanel";
import { WorkCalendarPanel } from "./components/WorkCalendarPanel";
import { IamScopePanel } from "./components/IamScopePanel";
import { CmdbTopologyPanel } from "./components/CmdbTopologyPanel";
import { CmdbAdminPanel } from "./components/CmdbAdminPanel";
import { AiModelConfigPanel } from "./components/AiModelConfigPanel";
import { AiUsageAnalyticsPanel } from "./components/AiUsageAnalyticsPanel";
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
import {
  ADMIN_MENU_GROUPS,
  findMenuBreadcrumb,
  OPS_MENU_GROUPS,
  PortalSidebar,
} from "./components/PortalSidebar";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export default function App() {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const {
    locale,
    viewportPreview,
    activePortal,
    activeSection,
    accessToken,
    profile,
    setLocale,
    setViewportPreview,
    setActivePortal,
    setActiveSection,
    resetCurrentSection,
    navigateToRecord,
    clearAuthSession,
    setProfile,
    setAuthModalOpen,
  } = useShellStore();

  const isZh = locale === "zh-CN";
  const [expandedBundle, setExpandedBundle] = useState<string | null>(null);
  const [reloadBanner, setReloadBanner] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Interactive Breadcrumb Dropdown & Global Fuzzy Search Bar state
  const [crumbMenuOpen, setCrumbMenuOpen] = useState<"portal" | "group" | null>(null);
  const [globalQuery, setGlobalQuery] = useState("");
  const [globalOpen, setGlobalOpen] = useState(false);
  const [globalHits, setGlobalHits] = useState<GlobalSearchHitDTO[]>([]);
  const [globalSearching, setGlobalSearching] = useState(false);

  useEffect(() => {
    const q = globalQuery.trim();
    if (!accessToken || !q) {
      setGlobalHits([]);
      setGlobalSearching(false);
      return;
    }
    setGlobalSearching(true);
    const timer = window.setTimeout(() => {
      void globalFuzzySearch(accessToken, q)
        .then((res) => setGlobalHits(res.data.hits ?? []))
        .catch(() => setGlobalHits([]))
        .finally(() => setGlobalSearching(false));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [globalQuery, accessToken]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        document.getElementById("ops-global-search-input")?.focus();
        setGlobalOpen(true);
      } else if (e.key === "Escape") {
        setGlobalOpen(false);
        setCrumbMenuOpen(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const meQuery = useQuery({
    queryKey: ["auth-me", accessToken],
    queryFn: () => fetchAuthMe(accessToken!),
    enabled: Boolean(accessToken),
    retry: false,
  });

  useEffect(() => {
    if (meQuery.data?.data.profile) {
      setProfile(meQuery.data.data.profile);
    }
  }, [meQuery.data, setProfile]);

  // If persisted JWT is expired or revoked (401), cleanly redirect to LoginPage
  useEffect(() => {
    if (accessToken && meQuery.isError) {
      clearAuthSession();
      queryClient.clear();
    }
  }, [accessToken, meQuery.isError, clearAuthSession, queryClient]);

  const access = resolvePortalAccess(profile);

  // Hash-based direct portal routing (#/portal, #/ops, #/admin) with strict role guard
  useEffect(() => {
    const syncHash = () => {
      const h = window.location.hash.toLowerCase();
      if (access.isStrictEndUser) {
        if (activePortal !== "end_user") setActivePortal("end_user");
        return;
      }
      if (h.startsWith("#/portal") && activePortal !== "end_user") {
        setActivePortal("end_user");
      } else if (h.startsWith("#/admin")) {
        if (access.canAccessAdmin && activePortal !== "admin") {
          setActivePortal("admin");
        } else if (!access.canAccessAdmin) {
          setActivePortal("ops");
        }
      } else if (h.startsWith("#/ops") && activePortal !== "ops") {
        setActivePortal("ops");
      }
    };
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [access.isStrictEndUser, access.canAccessAdmin, activePortal, setActivePortal]);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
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

  const handleLogout = async () => {
    const token = accessToken;
    if (token) {
      await logoutSession(token).catch(() => {});
    }
    queryClient.clear();
    clearAuthSession();
  };

  // =========================================================================
  // AUTH GATE: REQUIRE LOGIN BEFORE ENTERING ANY PORTAL
  // =========================================================================
  if (!accessToken) {
    return <LoginPage />;
  }

  // =========================================================================
  // ENTRY 1: STANDALONE END-USER SELF-SERVICE PORTAL (#/portal)
  // =========================================================================
  if (access.isStrictEndUser || activePortal === "end_user") {
    return (
      <>
        <AuthSwitchModal />
        <EndUserPortal
          isStrictEndUser={access.isStrictEndUser}
          canAccessAdmin={access.canAccessAdmin}
          onToggleLocale={handleToggleLocale}
          onExitPreview={access.isStrictEndUser ? undefined : () => setActivePortal("ops")}
          onEnterAdminPortal={access.canAccessAdmin ? () => setActivePortal("admin") : undefined}
          onLogout={() => void handleLogout()}
        />
      </>
    );
  }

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
          <button
            type="button"
            onClick={() => setExpandedBundle(isExpanded ? null : bundle.id)}
            className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 transition cursor-pointer"
          >
            <span>{isExpanded ? t("bundles.collapse") : t("bundles.inspect")}</span>
            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        {isExpanded && (
          <div className="mt-4 space-y-3 border-t border-slate-100 pt-3.5">
            {bundle.entities.map((entity) => (
              <div key={entity.key} className="rounded-xl bg-slate-50/90 p-3.5 ring-1 ring-slate-200/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-semibold text-slate-900">
                    <BilingualText value={entity.displayName} locale={locale} />
                    <span className="ml-2 font-mono text-xs font-normal text-slate-500">
                      {bundle.id}:{entity.key}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    {t("bundles.fieldsCount", {
                      sys: entity.systemFields.length,
                      custom: (entity.customFields ?? []).length,
                    })}
                  </span>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {entity.systemFields.map((f) => (
                    <span
                      key={f.name}
                      className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200/80"
                    >
                      <BilingualText value={f.label} locale={locale} /> ·{" "}
                      <span className="font-mono text-slate-400">{f.type}</span>
                    </span>
                  ))}
                  {(entity.customFields ?? []).map((f) => (
                    <span
                      key={f.name}
                      className="rounded-md bg-indigo-50/60 px-2 py-0.5 text-[11px] font-medium text-indigo-700 ring-1 ring-indigo-200/60"
                    >
                      <BilingualText value={f.label} locale={locale} /> ·{" "}
                      <span className="font-mono text-indigo-400">{f.type}</span>
                    </span>
                  ))}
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
            <h2 className="text-base font-semibold text-slate-900">{t("bundles.title")}</h2>
            <p className="text-xs text-slate-500">{t("bundles.subtitle")}</p>
          </div>
          <div className="flex items-center gap-2">
            {accessToken && (
              <button
                type="button"
                onClick={() => void handleReloadBundles()}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
              >
                <RefreshCw className="h-3 w-3" />
                <span>{t("incident.reloadBundles")}</span>
              </button>
            )}
            {bundlesData && (
              <StatusBadge tone={bundlesData.allValid ? "ok" : "error"}>
                {bundlesData.total} Bundles · {bundlesData.allValid ? "100% Valid" : "Lint Failed"}
              </StatusBadge>
            )}
          </div>
        </div>
        {reloadBanner && (
          <div className="rounded-xl bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">
            {reloadBanner}
          </div>
        )}
        <div className="space-y-3">{(bundlesData?.bundles ?? []).map(renderBundleCard)}</div>
      </div>
    </div>
  );

  const renderWorkspaceContent = (mobileMode = false) => {
    switch (activeSection) {
      case "requests":
        return <ServiceRequestWorkbenchPanel />;
      case "catalog_admin":
        return <CatalogAdminPanel />;
      case "cmdb_admin":
        return <CmdbAdminPanel />;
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
      case "ad_sync":
        return <DirectorySyncAdminPanel />;
      case "notify_config":
        return <NotifyEngineAdminPanel />;
      case "ai_models":
        return <AiModelConfigPanel />;
      case "ai_usage":
        return <AiUsageAnalyticsPanel />;
      default:
        return renderPostureSection();
    }
  };

  // Current portal must be "ops" or "admin" (enforce union of all roles)
  const effectivePortal: "ops" | "admin" =
    activePortal === "admin" && access.canAccessAdmin
      ? "admin"
      : !access.canAccessOps && access.canAccessAdmin
        ? "admin"
        : "ops";

  const crumb = findMenuBreadcrumb(effectivePortal, activeSection, locale);

  // Authorized 3-portal switcher entries for current user (auto-union across all roles)
  const portalSwitchItems: { key: PortalEntry; label: string; icon: React.ReactNode }[] = [
    {
      key: "end_user",
      label: isZh ? "最终用户门户" : "End-User Portal",
      icon: <ShoppingBag className="h-3.5 w-3.5" />,
    },
    ...(access.canAccessOps
      ? [
          {
            key: "ops" as const,
            label: isZh ? "运维人员工作台" : "Ops Workbench",
            icon: <Wrench className="h-3.5 w-3.5" />,
          },
        ]
      : []),
    ...(access.canAccessAdmin
      ? [
          {
            key: "admin" as const,
            label: isZh ? "系统管理员" : "System Admin",
            icon: <ShieldCheck className="h-3.5 w-3.5" />,
          },
        ]
      : []),
  ];

  const mobileFlatItems = (
    effectivePortal === "ops" ? OPS_MENU_GROUPS : ADMIN_MENU_GROUPS
  ).flatMap((g) => g.items);

  // =========================================================================
  // ENTRY 2 (OPS PORTAL #/ops) & ENTRY 3 (ADMIN PORTAL #/admin)
  // Left Collapsible Multi-Level Sidebar + Right Full-Width Content Shell
  // =========================================================================
  return (
    <div className="min-h-screen flex bg-[#f5f7fb] text-slate-900">
      <AuthSwitchModal />
      <LicenseExpiryAlert status={licenseStatusQuery.data?.data.status} />

      {/* Left Auto-Expand Hover Multi-Level Sidebar */}
      <PortalSidebar
        portal={effectivePortal}
        activeSection={activeSection}
        locale={locale}
        version={health?.version ?? "v0.8.0-rc"}
        mobileOpen={mobileMenuOpen}
        onSelectSection={(sec) => {
          setCrumbMenuOpen(null);
          setActiveSection(sec);
        }}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Right Main Column: Compact Top Bar + Full-Width Module Content */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-2.5 border-b border-slate-200/80 bg-white/95 px-4 backdrop-blur-md">
          {/* Left: Mobile Drawer Toggle + Clickable Interactive Breadcrumb Links (Screenshot 1!) */}
          <div className="flex items-center gap-2 min-w-0 relative">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 md:hidden cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav className="hidden sm:flex items-center gap-1 text-xs min-w-0">
              {/* Breadcrumb 1: Portal Switch Link */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setCrumbMenuOpen((cur) => (cur === "portal" ? null : "portal"))}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-slate-500 hover:bg-indigo-50 hover:text-indigo-700 transition cursor-pointer"
                >
                  <span className="truncate">{crumb.portalLabel}</span>
                  <ChevronDown className="h-3 w-3 opacity-60" />
                </button>
                {crumbMenuOpen === "portal" && (
                  <div className="absolute left-0 top-9 z-50 w-48 rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-slate-200 space-y-0.5">
                    {portalSwitchItems.map((p) => (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => {
                          setCrumbMenuOpen(null);
                          setActivePortal(p.key);
                        }}
                        className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium cursor-pointer ${
                          effectivePortal === p.key ? "bg-indigo-50 text-indigo-700 font-semibold" : "text-slate-700 hover:bg-slate-100"
                        }`}
                      >
                        {p.icon}
                        <span>{p.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {crumb.group && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />
                  {/* Breadcrumb 2: Group Sibling Quick-Jump Link */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setCrumbMenuOpen((cur) => (cur === "group" ? null : "group"))}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1 font-medium text-slate-500 hover:bg-indigo-50 hover:text-indigo-700 transition cursor-pointer"
                    >
                      <span className="truncate">{crumb.groupLabel}</span>
                      <ChevronDown className="h-3 w-3 opacity-60" />
                    </button>
                    {crumbMenuOpen === "group" && (
                      <div className="absolute left-0 top-9 z-50 w-48 rounded-xl bg-white p-1.5 shadow-xl ring-1 ring-slate-200 space-y-0.5">
                        {crumb.group.items.map((it) => (
                          <button
                            key={it.key}
                            type="button"
                            onClick={() => {
                              setCrumbMenuOpen(null);
                              setActiveSection(it.key);
                            }}
                            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium cursor-pointer ${
                              activeSection === it.key ? "bg-indigo-50 text-indigo-700 font-semibold" : "text-slate-700 hover:bg-slate-100"
                            }`}
                          >
                            {it.icon}
                            <span>{isZh ? it.labelZh : it.labelEn}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}

              <ChevronRight className="h-3.5 w-3.5 text-slate-300 shrink-0" />
              {/* Breadcrumb 3: Current Module Root Reset Link */}
              <button
                type="button"
                onClick={() => {
                  setCrumbMenuOpen(null);
                  resetCurrentSection();
                }}
                title={isZh ? "点击返回当前模块列表首页" : "Return to module console"}
                className="rounded-lg px-2 py-1 font-bold text-slate-900 hover:bg-indigo-50 hover:text-indigo-700 transition cursor-pointer truncate"
              >
                {crumb.itemLabel}
              </button>
            </nav>
          </div>

          {/* Center-Left: Global Fuzzy Search Box across all Modules (Item 2!) */}
          <div className="relative flex-1 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              id="ops-global-search-input"
              value={globalQuery}
              onFocus={() => setGlobalOpen(true)}
              onChange={(e) => {
                setGlobalQuery(e.target.value);
                setGlobalOpen(true);
              }}
              placeholder={isZh ? "全局模糊搜索：单号、标题、状态、CI、报表... (Ctrl+K)" : "Global search: ID, title, status, CI... (Ctrl+K)"}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-8 py-1.5 text-xs text-slate-800 focus:bg-white focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
            />
            {globalQuery && (
              <button
                type="button"
                onClick={() => {
                  setGlobalQuery("");
                  setGlobalHits([]);
                  setGlobalOpen(false);
                }}
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {globalOpen && globalQuery.trim() && (
              <div className="absolute left-0 right-0 top-10 z-50 max-h-[420px] overflow-y-auto rounded-2xl bg-white p-2 shadow-2xl ring-1 ring-slate-200 text-xs">
                <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px] text-slate-400 border-b border-slate-100">
                  <span>
                    {globalSearching
                      ? isZh ? "正在全局检索..." : "Searching..."
                      : isZh ? `全局匹配到 ${globalHits.length} 条记录` : `${globalHits.length} global matches`}
                  </span>
                  <button type="button" onClick={() => setGlobalOpen(false)} className="hover:text-slate-700 cursor-pointer">ESC</button>
                </div>
                {globalHits.length === 0 && !globalSearching ? (
                  <div className="py-6 text-center text-slate-400">未找到匹配的工单、配置项、流程或报表。</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {globalHits.map((hit, idx) => {
                      const modLabel =
                        ({
                          incidents: "事件",
                          changes: "变更",
                          requests: "请求",
                          cmdb: "CMDB",
                          workflow: "流程",
                          reports: "报表",
                        } as Record<string, string>)[hit.moduleKey] ?? hit.moduleKey;
                      return (
                        <button
                          key={`${hit.moduleKey}-${hit.recordId}-${idx}`}
                          type="button"
                          onClick={() => {
                            setGlobalOpen(false);
                            navigateToRecord(hit.moduleKey, hit.recordId);
                          }}
                          className="flex w-full items-center justify-between gap-2 px-2.5 py-2 text-left hover:bg-indigo-50/70 rounded-lg transition cursor-pointer"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 shrink-0">
                              {modLabel}
                            </span>
                            <code className="font-mono font-bold text-slate-800 shrink-0">{hit.code}</code>
                            <span className="truncate text-slate-700">{hit.title}</span>
                          </div>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 shrink-0">
                            {hit.status}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Center-Right: 3-Portal Role Entry Switcher */}
          <div className="hidden lg:inline-flex items-center rounded-xl bg-slate-100 p-1 text-xs font-semibold shrink-0">
            {portalSwitchItems.map((p) => {
              const active = effectivePortal === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => setActivePortal(p.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3 py-1 transition cursor-pointer ${
                    active
                      ? p.key === "admin"
                        ? "bg-slate-900 text-white shadow-xs"
                        : "bg-indigo-600 text-white shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {p.icon}
                  <span className="hidden sm:inline">{p.label}</span>
                </button>
              );
            })}
          </div>

          {/* Right: Compact Utilities + Identity Switcher */}
          <div className="flex items-center gap-1.5">
            <div className="hidden lg:inline-flex items-center rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setViewportPreview("desktop")}
                title={t("viewport.desktopMode")}
                className={`rounded-md p-1.5 transition cursor-pointer ${
                  !isSimulatedMobile ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                }`}
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewportPreview("mobile")}
                title={t("viewport.mobileMode")}
                className={`rounded-md p-1.5 transition cursor-pointer ${
                  isSimulatedMobile ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500"
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
              </button>
            </div>

            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPWA}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">{t("header.pwaInstall")}</span>
              </button>
            )}

            <a
              href="/api/v1/docs"
              target="_blank"
              rel="noreferrer"
              title={t("header.apiDocs")}
              className="hidden xl:inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 transition"
            >
              <FileCode2 className="h-3.5 w-3.5 text-slate-600" />
              <span>API</span>
              <ExternalLink className="h-3 w-3 text-slate-400" />
            </a>

            <button
              type="button"
              onClick={handleToggleLocale}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 transition cursor-pointer"
              title={t("header.switchLang")}
            >
              <Globe className="h-3.5 w-3.5 text-sky-300" />
              <span className="hidden sm:inline">{isZh ? "EN" : "中文"}</span>
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 ring-1 ring-indigo-200/70 hover:bg-indigo-100 transition cursor-pointer"
              title={isZh ? "当前账号与授权总览 / 修改密码" : "Account & Permissions / Password"}
            >
              <UserCircle2 className="h-4 w-4 text-indigo-600 shrink-0" />
              <span className="max-w-[130px] truncate">
                {profile ? (
                  <BilingualText value={profile.displayName} locale={locale} />
                ) : (
                  t("header.switchUser")
                )}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200/80 hover:bg-rose-100 transition cursor-pointer"
              title={isZh ? "退出登录" : "Sign Out"}
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden xl:inline">{isZh ? "退出" : "Logout"}</span>
            </button>
          </div>
        </header>

        {/* Main Right Content Canvas (100% Full Width) */}
        <main className="flex-1 p-4 sm:p-5 pb-20 md:pb-8">
          {isSimulatedMobile ? (
            <div className="mx-auto max-w-[420px] rounded-[28px] border-[6px] border-slate-900 bg-[#f7f8fa] shadow-2xl overflow-hidden">
              <div className="bg-slate-900 px-4 py-2 text-center text-[11px] font-medium text-slate-300">
                PWA ACTION_CARD_STREAM · 390px Preview
              </div>
              <div className="max-h-[680px] overflow-y-auto p-3.5 space-y-4">
                {renderWorkspaceContent(true)}
              </div>
              <div className="flex overflow-x-auto border-t border-slate-200 bg-white px-1 py-2 gap-1">
                {mobileFlatItems.map((item) => (
                  <div key={item.key} className="min-w-[66px] shrink-0">
                    <MobileTabButton
                      active={activeSection === item.key}
                      onClick={() => setActiveSection(item.key)}
                      icon={item.icon}
                      label={isZh ? item.labelZh : item.labelEn}
                    />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto w-full max-w-[1600px]">
              {renderWorkspaceContent(false)}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto gap-1 border-t border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-md md:hidden">
        {mobileFlatItems.map((item) => (
          <div key={item.key} className="min-w-[68px] shrink-0">
            <MobileTabButton
              active={activeSection === item.key}
              onClick={() => setActiveSection(item.key)}
              icon={item.icon}
              label={isZh ? item.labelZh : item.labelEn}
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
      className={`flex w-full flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-medium transition cursor-pointer ${
        active ? "bg-indigo-50 text-indigo-700" : "text-slate-500 hover:text-slate-800"
      }`}
    >
      {icon}
      <span className="truncate max-w-[64px]">{label}</span>
    </button>
  );
}
