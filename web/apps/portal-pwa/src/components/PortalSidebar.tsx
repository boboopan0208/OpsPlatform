import { useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Cpu,
  Crown,
  Database,
  Flame,
  FolderSync,
  Gauge,
  GitBranch,
  Layers,
  Network,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Wand2,
  Wrench,
  X,
} from "lucide-react";
import type { SupportedLocale } from "@opsplatform/formless-ui";
import { useShellStore, type MainSection } from "../store/useShellStore";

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
      { key: "cmdb_admin", labelZh: "CMDB 管理后台", labelEn: "CMDB Class Admin", icon: <Database className="h-4 w-4" /> },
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
    id: "identity_notify",
    titleZh: "目录集成与通知引擎",
    titleEn: "Directory & Notify",
    items: [
      { key: "ad_sync", labelZh: "活动目录接入", labelEn: "AD / AAD Sync", icon: <FolderSync className="h-4 w-4" /> },
      { key: "notify_config", labelZh: "通知引擎配置", labelEn: "Notify Engine", icon: <Bell className="h-4 w-4" /> },
    ],
  },
  {
    id: "ai_governance",
    titleZh: "AI 大模型治理",
    titleEn: "AI Model Governance",
    items: [
      { key: "ai_models", labelZh: "模型配置", labelEn: "Model Config", icon: <Cpu className="h-4 w-4" /> },
      { key: "ai_usage", labelZh: "模型用量统计", labelEn: "Token Usage", icon: <Gauge className="h-4 w-4" /> },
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
): { portalLabel: string; group: NavMenuGroup | null; groupLabel: string; itemLabel: string } {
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
        group: g,
        groupLabel: isZh ? g.titleZh : g.titleEn,
        itemLabel: isZh ? hit.labelZh : hit.labelEn,
      };
    }
  }
  return { portalLabel, group: null, groupLabel: "", itemLabel: section };
}

/**
 * Auto-expanding hover sidebar (no manual collapse button!):
 * Stays sleek and compact (68px icons with hover tooltip), automatically expands to full multi-level
 * menu (256px) on pointer hover and smoothly collapses back when the pointer leaves!
 */
export function PortalSidebar({
  portal,
  activeSection,
  locale,
  version,
  mobileOpen,
  onSelectSection,
  onCloseMobile,
}: {
  portal: "ops" | "admin";
  activeSection: MainSection;
  locale: SupportedLocale;
  version: string;
  mobileOpen: boolean;
  onSelectSection: (section: MainSection) => void;
  onCloseMobile: () => void;
}) {
  const isZh = locale === "zh-CN";
  const profile = useShellStore((s) => s.profile);
  const modPerms = profile?.modulePermissions;
  const isSuperAdmin = Boolean(profile?.bindings?.some((b) => b.roleCode === "SUPER_ADMIN"));
  const rawGroups = portal === "ops" ? OPS_MENU_GROUPS : ADMIN_MENU_GROUPS;
  const groups = !modPerms || Object.keys(modPerms).length === 0 || isSuperAdmin
    ? rawGroups
    : rawGroups
        .map((g) => ({
          ...g,
          items: g.items.filter((it) => Boolean(modPerms[it.key]?.canView)),
        }))
        .filter((g) => g.items.length > 0);
  const [hovered, setHovered] = useState(false);
  const [hoveredItem, setHoveredItem] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const isGroupOpen = (id: string) => openGroups[id] !== false;
  const toggleGroup = (id: string) =>
    setOpenGroups((prev) => ({ ...prev, [id]: !isGroupOpen(id) }));

  const isOps = portal === "ops";

  const sidebarBody = (isDrawer: boolean) => {
    const expanded = isDrawer || hovered;
    return (
      <div
        className={`flex h-full flex-col bg-white border-r border-slate-200/80 select-none transition-all duration-200 ${
          expanded ? "w-64 shadow-xl md:shadow-lg" : "w-[68px]"
        }`}
      >
        {/* Brand + Portal Identity Header */}
        <div
          className={`flex h-14 shrink-0 items-center border-b border-slate-100 ${
            expanded ? "justify-between px-4" : "justify-center px-2"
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
            {expanded && (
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

        {/* Multi-level Menu Tree */}
        <nav className="flex-1 overflow-y-auto overflow-x-visible px-2.5 py-3 space-y-3">
          {groups.map((grp, grpIdx) => {
            const opened = isGroupOpen(grp.id);
            const grpTitle = isZh ? grp.titleZh : grp.titleEn;
            return (
              <div key={grp.id} className={grpIdx > 0 && !expanded ? "border-t border-slate-100 pt-2.5" : ""}>
                {expanded && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(grp.id)}
                    className="mb-1 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-bold tracking-wide text-slate-400 hover:text-slate-700 transition cursor-pointer"
                  >
                    <span className="truncate">{grpTitle}</span>
                    {opened ? (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    )}
                  </button>
                )}

                {(!expanded || opened) && (
                  <ul className="space-y-0.5">
                    {grp.items.map((item) => {
                      const active = activeSection === item.key;
                      const label = isZh ? item.labelZh : item.labelEn;
                      return (
                        <li key={item.key} className="relative">
                          <button
                            type="button"
                            title={`${grpTitle} · ${label}`}
                            onMouseEnter={() => setHoveredItem(item.key)}
                            onMouseLeave={() => setHoveredItem((cur) => (cur === item.key ? null : cur))}
                            onClick={() => {
                              onSelectSection(item.key);
                              if (isDrawer) onCloseMobile();
                            }}
                            className={`group relative flex w-full items-center rounded-xl transition cursor-pointer ${
                              expanded
                                ? "gap-2.5 px-3 py-2 text-left text-[13px] font-medium"
                                : "justify-center px-0 py-2.5"
                            } ${
                              active
                                ? isOps
                                  ? "bg-indigo-50 text-indigo-700 font-semibold shadow-2xs ring-1 ring-indigo-200/70"
                                  : "bg-slate-900 text-white font-semibold shadow-xs"
                                : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                            }`}
                          >
                            {active && expanded && (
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
                            {expanded && <span className="truncate">{label}</span>}
                          </button>

                          {/* Hover Preview Tooltip Pill (shown cleanly on icon hover) */}
                          {!expanded && hoveredItem === item.key && (
                            <div className="pointer-events-none absolute left-[62px] top-1/2 -translate-y-1/2 z-50 whitespace-nowrap rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
                              <span className="text-[10px] text-slate-400 mr-1.5">{grpTitle} ·</span>
                              <span>{label}</span>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </nav>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Auto-Expand Hover Sidebar (Fixed 68px layout slot so main content never jumps!) */}
      <div className="hidden md:block shrink-0 w-[68px] relative z-30">
        <aside
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => {
            setHovered(false);
            setHoveredItem(null);
          }}
          className="fixed left-0 top-0 bottom-0 z-40"
        >
          {sidebarBody(false)}
        </aside>
      </div>

      {/* Mobile Slide-Over Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs" onClick={onCloseMobile} />
          <div className="relative z-10 w-64 max-w-[82vw] h-full shadow-2xl">
            {sidebarBody(true)}
          </div>
        </div>
      )}
    </>
  );
}
