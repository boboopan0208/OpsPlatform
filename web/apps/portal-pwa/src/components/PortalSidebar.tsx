import { useState } from "react";
import {
  Activity,
  BarChart3,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Crown,
  Flame,
  GitBranch,
  Layers,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Wand2,
  Wrench,
  X,
} from "lucide-react";
import type { SupportedLocale } from "@opsplatform/formless-ui";
import type { MainSection } from "../store/useShellStore";

export interface NavLeafItem {
  key: MainSection;
  labelZh: string;
  labelEn: string;
  icon: React.ReactNode;
}

export interface NavMenuGroup {
  id: string;
  titleZh: string;
  titleEn: string;
  items: NavLeafItem[];
}

export const OPS_MENU_GROUPS: NavMenuGroup[] = [
  {
    id: "itsm",
    titleZh: "ITSM 服务交付",
    titleEn: "ITSM Delivery",
    items: [
      { key: "requests", labelZh: "服务请求", labelEn: "Service Requests", icon: <ShoppingBag className="h-4 w-4" /> },
      { key: "incidents", labelZh: "事件管理", labelEn: "Incidents", icon: <Flame className="h-4 w-4" /> },
      { key: "changes", labelZh: "变更管理", labelEn: "Changes", icon: <Layers className="h-4 w-4" /> },
    ],
  },
  {
    id: "assets_bi",
    titleZh: "配置与统计分析",
    titleEn: "CMDB & Analytics",
    items: [
      { key: "cmdb", labelZh: "CMDB 资产管理", labelEn: "CMDB & Topology", icon: <Network className="h-4 w-4" /> },
      { key: "reports", labelZh: "统计报表", labelEn: "Reports", icon: <BarChart3 className="h-4 w-4" /> },
      { key: "ai_rca", labelZh: "AI 与拓扑 RCA", labelEn: "AI & Topology RCA", icon: <Sparkles className="h-4 w-4" /> },
    ],
  },
  {
    id: "automation",
    titleZh: "流程与目录编排",
    titleEn: "Workflow & Catalog",
    items: [
      { key: "workflow", labelZh: "流程引擎", labelEn: "Workflow Engine", icon: <GitBranch className="h-4 w-4" /> },
      { key: "catalog_admin", labelZh: "目录配置", labelEn: "Catalog Config", icon: <Settings2 className="h-4 w-4" /> },
      { key: "vibecoding", labelZh: "Vibecoding 工厂", labelEn: "Vibecoding Studio", icon: <Wand2 className="h-4 w-4" /> },
    ],
  },
];

export const ADMIN_MENU_GROUPS: NavMenuGroup[] = [
  {
    id: "org_time",
    titleZh: "组织与时间基准",
    titleEn: "Organization & Time",
    items: [
      { key: "org", labelZh: "组织与时区", labelEn: "Org & Timezone", icon: <Building2 className="h-4 w-4" /> },
      { key: "calendar", labelZh: "工作日历", labelEn: "Work Calendars", icon: <CalendarDays className="h-4 w-4" /> },
    ],
  },
  {
    id: "security_gov",
    titleZh: "权限与平台治理",
    titleEn: "Security & Governance",
    items: [
      { key: "iam", labelZh: "零信任权限", labelEn: "Zero-Trust IAM", icon: <ShieldCheck className="h-4 w-4" /> },
      { key: "superadmin", labelZh: "超级管理员", labelEn: "Super Admin", icon: <Crown className="h-4 w-4" /> },
    ],
  },
  {
    id: "platform_health",
    titleZh: "系统运行态势",
    titleEn: "System Posture",
    items: [
      { key: "posture", labelZh: "平台运行总览", labelEn: "Platform Overview", icon: <Activity className="h-4 w-4" /> },
    ],
  },
];

export function findMenuBreadcrumb(
  portal: "ops" | "admin",
  section: MainSection,
  locale: SupportedLocale,
): { portalLabel: string; groupLabel: string; itemLabel: string } {
  const isZh = locale === "zh-CN";
  const portalLabel =
    portal === "ops"
      ? isZh ? "运维人员工作台" : "Ops Workbench"
      : isZh ? "系统管理员控制台" : "System Admin";
  const groups = portal === "ops" ? OPS_MENU_GROUPS : ADMIN_MENU_GROUPS;
  for (const g of groups) {
    const hit = g.items.find((it) => it.key === section);
    if (hit) {
      return {
        portalLabel,
        groupLabel: isZh ? g.titleZh : g.titleEn,
        itemLabel: isZh ? hit.labelZh : hit.labelEn,
      };
    }
  }
  return { portalLabel, groupLabel: "", itemLabel: section };
}

export function PortalSidebar({
  portal,
  activeSection,
  collapsed,
  locale,
  version,
  mobileOpen,
  onSelectSection,
  onToggleCollapsed,
  onCloseMobile,
}: {
  portal: "ops" | "admin";
  activeSection: MainSection;
  collapsed: boolean;
  locale: SupportedLocale;
  version: string;
  mobileOpen: boolean;
  onSelectSection: (section: MainSection) => void;
  onToggleCollapsed: () => void;
  onCloseMobile: () => void;
}) {
  const isZh = locale === "zh-CN";
  const groups = portal === "ops" ? OPS_MENU_GROUPS : ADMIN_MENU_GROUPS;
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const isGroupOpen = (id: string) => openGroups[id] !== false;
  const toggleGroup = (id: string) =>
    setOpenGroups((prev) => ({ ...prev, [id]: !isGroupOpen(id) }));

  const isOps = portal === "ops";

  const sidebarContent = (isDrawer: boolean) => {
    const compact = !isDrawer && collapsed;
    return (
      <div className="flex h-full flex-col bg-white border-r border-slate-200/80 select-none">
        {/* Brand + Portal Identity Header */}
        <div
          className={`flex h-14 shrink-0 items-center border-b border-slate-100 ${
            compact ? "justify-center px-2" : "justify-between px-4"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm ${
                isOps
                  ? "bg-gradient-to-br from-indigo-600 to-sky-600"
                  : "bg-gradient-to-br from-slate-800 to-amber-600"
              }`}
            >
              {isOps ? <Wrench className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
            </div>
            {!compact && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-sm font-bold tracking-tight text-slate-900">
                    OpsPlatform
                  </span>
                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700">
                    {version}
                  </span>
                </div>
                <div className="truncate text-[11px] font-medium text-slate-500">
                  {isOps
                    ? isZh ? "运维人员工作台" : "Operations Portal"
                    : isZh ? "系统管理员控制台" : "System Admin Portal"}
                </div>
              </div>
            )}
          </div>
          {isDrawer && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Multi-level Collapsible Menu Tree */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3">
          {groups.map((grp, grpIdx) => {
            const opened = isGroupOpen(grp.id);
            return (
              <div key={grp.id} className={grpIdx > 0 && compact ? "border-t border-slate-100 pt-2.5" : ""}>
                {!compact && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(grp.id)}
                    className="mb-1 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-bold tracking-wide text-slate-400 hover:text-slate-700 transition cursor-pointer"
                  >
                    <span>{isZh ? grp.titleZh : grp.titleEn}</span>
                    {opened ? (
                      <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 opacity-70" />
                    )}
                  </button>
                )}

                {(compact || opened) && (
                  <ul className="space-y-0.5">
                    {grp.items.map((item) => {
                      const active = activeSection === item.key;
                      const label = isZh ? item.labelZh : item.labelEn;
                      return (
                        <li key={item.key}>
                          <button
                            type="button"
                            title={compact ? label : undefined}
                            onClick={() => {
                              onSelectSection(item.key);
                              if (isDrawer) onCloseMobile();
                            }}
                            className={`group relative flex w-full items-center rounded-xl transition cursor-pointer ${
                              compact
                                ? "justify-center px-0 py-2.5"
                                : "gap-2.5 px-3 py-2 text-left text-[13px] font-medium"
                            } ${
                              active
                                ? isOps
                                  ? "bg-indigo-50 text-indigo-700 font-semibold shadow-2xs ring-1 ring-indigo-200/70"
                                  : "bg-slate-900 text-white font-semibold shadow-xs"
                                : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                            }`}
                          >
                            {active && !compact && (
                              <span
                                className={`absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full ${
                                  isOps ? "bg-indigo-600" : "bg-amber-400"
                                }`}
                              />
                            )}
                            <span
                              className={`shrink-0 ${
                                active
                                  ? isOps
                                    ? "text-indigo-600"
                                    : "text-amber-300"
                                  : "text-slate-400 group-hover:text-slate-700"
                              }`}
                            >
                              {item.icon}
                            </span>
                            {!compact && <span className="truncate">{label}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>

        {/* Bottom Collapse / Expand Toggle Button */}
        {!isDrawer && (
          <div className="shrink-0 border-t border-slate-100 p-2.5">
            <button
              type="button"
              onClick={onToggleCollapsed}
              title={compact ? (isZh ? "展开左侧菜单" : "Expand Sidebar") : isZh ? "收起左侧菜单" : "Collapse Sidebar"}
              className={`flex w-full items-center rounded-xl py-2 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer ${
                compact ? "justify-center px-0" : "justify-between px-3"
              }`}
            >
              {!compact && <span>{isZh ? "收起导航栏" : "Collapse Sidebar"}</span>}
              {compact ? (
                <PanelLeftOpen className="h-4 w-4 text-indigo-600" />
              ) : (
                <PanelLeftClose className="h-4 w-4 text-slate-400" />
              )}
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {/* Desktop Sticky Collapsible Left Sidebar */}
      <aside
        className={`hidden md:block shrink-0 sticky top-0 h-screen transition-all duration-200 z-30 ${
          collapsed ? "w-[68px]" : "w-64"
        }`}
      >
        {sidebarContent(false)}
      </aside>

      {/* Mobile Slide-Over Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs" onClick={onCloseMobile} />
          <div className="relative z-10 w-64 max-w-[82vw] h-full shadow-2xl">
            {sidebarContent(true)}
          </div>
        </div>
      )}
    </>
  );
}
