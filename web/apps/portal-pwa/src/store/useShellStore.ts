import { create } from "zustand";
import type { SupportedLocale } from "@opsplatform/formless-ui";

export type ViewportPreviewMode = "desktop" | "mobile";
export type MobileTab = "overview" | "bundles" | "timeline";

interface ShellState {
  locale: SupportedLocale;
  viewportPreview: ViewportPreviewMode;
  mobileTab: MobileTab;
  setLocale: (locale: SupportedLocale) => void;
  setViewportPreview: (mode: ViewportPreviewMode) => void;
  setMobileTab: (tab: MobileTab) => void;
}

export const useShellStore = create<ShellState>((set) => ({
  locale: "zh-CN",
  viewportPreview: "desktop",
  mobileTab: "overview",
  setLocale: (locale) => set({ locale }),
  setViewportPreview: (viewportPreview) => set({ viewportPreview }),
  setMobileTab: (mobileTab) => set({ mobileTab }),
}));
