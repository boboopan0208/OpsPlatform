import { create } from "zustand";
import type { SupportedLocale } from "@opsplatform/formless-ui";
import type { UserProfileDTO } from "@opsplatform/api-client";

export type ViewportPreviewMode = "desktop" | "mobile";
export type MainSection =
  | "posture"
  | "requests"
  | "incidents"
  | "changes"
  | "workflow"
  | "ai_rca"
  | "vibecoding"
  | "catalog_admin"
  | "cmdb"
  | "reports"
  | "org"
  | "calendar"
  | "iam"
  | "superadmin";

interface ShellState {
  locale: SupportedLocale;
  viewportPreview: ViewportPreviewMode;
  activeSection: MainSection;
  accessToken: string | null;
  profile: UserProfileDTO | null;
  authModalOpen: boolean;
  focusedWorkflowInstanceId: string | null;
  endUserPortalPreview: boolean;
  setLocale: (locale: SupportedLocale) => void;
  setViewportPreview: (mode: ViewportPreviewMode) => void;
  setActiveSection: (section: MainSection) => void;
  setAuthSession: (token: string, profile: UserProfileDTO) => void;
  setProfile: (profile: UserProfileDTO) => void;
  clearAuthSession: () => void;
  setAuthModalOpen: (open: boolean) => void;
  openWorkflowInstance: (instanceId: string) => void;
  setEndUserPortalPreview: (open: boolean) => void;
}

const TOKEN_KEY = "opsplatform_m1_token";

export const useShellStore = create<ShellState>((set) => ({
  locale: "zh-CN",
  viewportPreview: "desktop",
  activeSection: "posture",
  accessToken: typeof window !== "undefined" ? sessionStorage.getItem(TOKEN_KEY) : null,
  profile: null,
  authModalOpen: false,
  focusedWorkflowInstanceId: null,
  endUserPortalPreview: typeof window !== "undefined" && window.location.hash === "#/portal",
  setLocale: (locale) => set({ locale }),
  setViewportPreview: (viewportPreview) => set({ viewportPreview }),
  setActiveSection: (activeSection) => set({ activeSection }),
  setAuthSession: (accessToken, profile) => {
    if (typeof window !== "undefined") {
      sessionStorage.setItem(TOKEN_KEY, accessToken);
    }
    set({ accessToken, profile, authModalOpen: false });
  },
  setProfile: (profile) => set({ profile }),
  clearAuthSession: () => {
    if (typeof window !== "undefined") {
      sessionStorage.removeItem(TOKEN_KEY);
    }
    set({ accessToken: null, profile: null });
  },
  setAuthModalOpen: (authModalOpen) => set({ authModalOpen }),
  openWorkflowInstance: (instanceId) =>
    set({ focusedWorkflowInstanceId: instanceId, activeSection: "workflow", endUserPortalPreview: false }),
  setEndUserPortalPreview: (endUserPortalPreview) => {
    if (typeof window !== "undefined") {
      window.location.hash = endUserPortalPreview ? "#/portal" : "";
    }
    set({ endUserPortalPreview });
  },
}));
