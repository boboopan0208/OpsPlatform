import { create } from "zustand";
import type { SupportedLocale } from "@opsplatform/formless-ui";
import type { UserProfileDTO } from "@opsplatform/api-client";

export type ViewportPreviewMode = "desktop" | "mobile";
export type PortalEntry = "end_user" | "ops" | "admin";

export type MainSection =
  | "posture"
  | "requests"
  | "incidents"
  | "changes"
  | "workflow"
  | "ai_rca"
  | "vibecoding"
  | "catalog_admin"
  | "cmdb_admin"
  | "cmdb"
  | "reports"
  | "org"
  | "calendar"
  | "iam"
  | "superadmin"
  | "ai_models"
  | "ai_usage"
  | "ad_sync"
  | "notify_config";

export const OPS_SECTIONS: MainSection[] = [
  "requests",
  "incidents",
  "changes",
  "cmdb",
  "workflow",
  "catalog_admin",
  "cmdb_admin",
  "reports",
  "ai_rca",
  "vibecoding",
];

export const ADMIN_SECTIONS: MainSection[] = [
  "org",
  "calendar",
  "superadmin",
  "iam",
  "ad_sync",
  "notify_config",
  "ai_models",
  "ai_usage",
  "posture",
];

export function resolvePortalAccess(profile: UserProfileDTO | null): {
  isStrictEndUser: boolean;
  canAccessOps: boolean;
  canAccessAdmin: boolean;
  defaultPortal: PortalEntry;
  defaultSection: MainSection;
} {
  const roles = (profile?.bindings ?? []).map((b) => b.roleCode);
  const modPerms = profile?.modulePermissions;

  const hasSuper = roles.includes("SUPER_ADMIN");
  const hasTenantAdmin = roles.includes("TENANT_ADMIN");
  const hasAuditor = roles.includes("SITE_AUDITOR") || roles.includes("AUDITOR");

  const hasAdminModulePerm = Boolean(
    modPerms && ADMIN_SECTIONS.some((sec) => modPerms[sec]?.canView),
  );
  const hasOpsModulePerm = Boolean(
    modPerms && OPS_SECTIONS.some((sec) => modPerms[sec]?.canView),
  );

  const canAccessAdmin = hasSuper || hasTenantAdmin || hasAuditor || hasAdminModulePerm;
  const isStrictEndUser =
    !canAccessAdmin && !hasOpsModulePerm && roles.length > 0 && roles.every((r) => r === "REQUESTER");

  if (isStrictEndUser) {
    return {
      isStrictEndUser: true,
      canAccessOps: false,
      canAccessAdmin: false,
      defaultPortal: "end_user",
      defaultSection: "requests",
    };
  }
  const canAccessOps = hasSuper || hasTenantAdmin || hasOpsModulePerm || !isStrictEndUser;

  const firstVisibleOps =
    (modPerms && !hasSuper ? OPS_SECTIONS.find((sec) => modPerms[sec]?.canView) : undefined) ?? "incidents";
  const firstVisibleAdmin =
    (modPerms && !hasSuper ? ADMIN_SECTIONS.find((sec) => modPerms[sec]?.canView) : undefined) ?? "org";

  if (hasSuper && !hasTenantAdmin) {
    return {
      isStrictEndUser: false,
      canAccessOps,
      canAccessAdmin: true,
      defaultPortal: "admin",
      defaultSection: "superadmin",
    };
  }
  if (!hasOpsModulePerm && canAccessAdmin && modPerms && !hasSuper && !hasTenantAdmin) {
    return {
      isStrictEndUser: false,
      canAccessOps,
      canAccessAdmin: true,
      defaultPortal: "admin",
      defaultSection: firstVisibleAdmin,
    };
  }
  return {
    isStrictEndUser: false,
    canAccessOps,
    canAccessAdmin,
    defaultPortal: "ops",
    defaultSection: firstVisibleOps,
  };
}

function initialPortalFromHash(): PortalEntry {
  if (typeof window === "undefined") return "ops";
  const h = window.location.hash.toLowerCase();
  if (h.startsWith("#/portal")) return "end_user";
  if (h.startsWith("#/admin")) return "admin";
  return "ops";
}

function portalToHash(p: PortalEntry): string {
  if (p === "end_user") return "#/portal";
  if (p === "admin") return "#/admin";
  return "#/ops";
}

interface ShellState {
  locale: SupportedLocale;
  viewportPreview: ViewportPreviewMode;
  activePortal: PortalEntry;
  activeSection: MainSection;
  sidebarCollapsed: boolean;
  accessToken: string | null;
  profile: UserProfileDTO | null;
  authModalOpen: boolean;
  focusedWorkflowInstanceId: string | null;
  focusedRecord: { moduleKey: MainSection; recordId: string; ts: number } | null;
  sectionResetNonce: number;
  endUserPortalPreview: boolean;
  setLocale: (locale: SupportedLocale) => void;
  setViewportPreview: (mode: ViewportPreviewMode) => void;
  setActivePortal: (portal: PortalEntry, section?: MainSection) => void;
  setActiveSection: (section: MainSection) => void;
  resetCurrentSection: () => void;
  navigateToRecord: (moduleKey: MainSection, recordId: string) => void;
  clearFocusedRecord: () => void;
  toggleSidebarCollapsed: () => void;
  setAuthSession: (token: string, profile: UserProfileDTO) => void;
  clearAuthSession: () => void;
  setProfile: (profile: UserProfileDTO) => void;
  setAuthModalOpen: (open: boolean) => void;
  openWorkflowInstance: (instanceId: string) => void;
  setEndUserPortalPreview: (open: boolean) => void;
}

const TOKEN_KEY = "opsplatform_m1_token";
const SIDEBAR_KEY = "opsplatform_sidebar_collapsed";

const initPortal = initialPortalFromHash();

export const useShellStore = create<ShellState>((set) => ({
  locale: "zh-CN",
  viewportPreview: "desktop",
  activePortal: initPortal,
  activeSection: initPortal === "admin" ? "org" : "incidents",
  sidebarCollapsed:
    typeof window !== "undefined" && localStorage.getItem(SIDEBAR_KEY) === "1",
  accessToken: typeof window !== "undefined" ? sessionStorage.getItem(TOKEN_KEY) : null,
  profile: null,
  authModalOpen: false,
  focusedWorkflowInstanceId: null,
  focusedRecord: null,
  sectionResetNonce: 0,
  endUserPortalPreview: initPortal === "end_user",
  setLocale: (locale) => set({ locale }),
  setViewportPreview: (viewportPreview) => set({ viewportPreview }),
  setActivePortal: (portal, section) => {
    if (typeof window !== "undefined") {
      window.location.hash = portalToHash(portal);
    }
    set((state) => {
      let nextSection = section ?? state.activeSection;
      if (portal === "ops" && !OPS_SECTIONS.includes(nextSection)) {
        nextSection = "incidents";
      } else if (portal === "admin" && !ADMIN_SECTIONS.includes(nextSection)) {
        nextSection = "org";
      }
      return {
        activePortal: portal,
        activeSection: nextSection,
        endUserPortalPreview: portal === "end_user",
      };
    });
  },
  setActiveSection: (activeSection) => {
    const targetPortal: PortalEntry = ADMIN_SECTIONS.includes(activeSection) ? "admin" : "ops";
    if (typeof window !== "undefined") {
      window.location.hash = portalToHash(targetPortal);
    }
    set((state) => ({
      activeSection,
      activePortal: targetPortal,
      endUserPortalPreview: false,
      sectionResetNonce: state.activeSection === activeSection ? state.sectionResetNonce + 1 : state.sectionResetNonce,
    }));
  },
  resetCurrentSection: () =>
    set((state) => ({ sectionResetNonce: state.sectionResetNonce + 1, focusedRecord: null })),
  navigateToRecord: (moduleKey, recordId) => {
    const targetPortal: PortalEntry = ADMIN_SECTIONS.includes(moduleKey) ? "admin" : "ops";
    if (typeof window !== "undefined") {
      window.location.hash = portalToHash(targetPortal);
    }
    set({
      activePortal: targetPortal,
      activeSection: moduleKey,
      endUserPortalPreview: false,
      focusedRecord: { moduleKey, recordId, ts: Date.now() },
    });
  },
  clearFocusedRecord: () => set({ focusedRecord: null }),
  toggleSidebarCollapsed: () =>
    set((state) => {
      const next = !state.sidebarCollapsed;
      if (typeof window !== "undefined") {
        localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
      }
      return { sidebarCollapsed: next };
    }),
  setAuthSession: (accessToken, profile) => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem(TOKEN_KEY, accessToken);
    }
    const access = resolvePortalAccess(profile);
    if (typeof window !== "undefined") {
      window.location.hash = portalToHash(access.defaultPortal);
    }
    set({
      accessToken,
      profile,
      authModalOpen: false,
      activePortal: access.defaultPortal,
      activeSection: access.defaultSection,
      endUserPortalPreview: access.defaultPortal === "end_user",
    });
  },
  clearAuthSession: () => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem(TOKEN_KEY);
    }
    set({
      accessToken: null,
      profile: null,
      authModalOpen: false,
      focusedRecord: null,
      focusedWorkflowInstanceId: null,
    });
  },
  setProfile: (profile) =>
    set((state) => {
      const access = resolvePortalAccess(profile);
      if (access.isStrictEndUser) {
        if (typeof window !== "undefined") window.location.hash = "#/portal";
        return { profile, activePortal: "end_user", endUserPortalPreview: true };
      }
      if (state.activePortal === "admin" && !access.canAccessAdmin) {
        if (typeof window !== "undefined") window.location.hash = "#/ops";
        return {
          profile,
          activePortal: "ops",
          activeSection: "incidents",
          endUserPortalPreview: false,
        };
      }
      return { profile };
    }),
  setAuthModalOpen: (authModalOpen) => set({ authModalOpen }),
  openWorkflowInstance: (instanceId) => {
    if (typeof window !== "undefined") {
      window.location.hash = "#/ops";
    }
    set({
      focusedWorkflowInstanceId: instanceId,
      activePortal: "ops",
      activeSection: "workflow",
      endUserPortalPreview: false,
    });
  },
  setEndUserPortalPreview: (open) => {
    const portal: PortalEntry = open ? "end_user" : "ops";
    if (typeof window !== "undefined") {
      window.location.hash = portalToHash(portal);
    }
    set((state) => ({
      activePortal: portal,
      activeSection:
        portal === "ops" && !OPS_SECTIONS.includes(state.activeSection)
          ? "incidents"
          : state.activeSection,
      endUserPortalPreview: open,
    }));
  },
}));
