import type { I18nText } from "@opsplatform/api-client";

export interface CmdbIconOption {
  key: string;
  label: I18nText;
  svgInner: string; // 24x24 viewBox SVG inner elements using currentColor
}

/**
 * Configurable CI Class Vector Icon Registry (BMC Helix Discovery inspired).
 * Shared identically between AntV G6 v5 canvas nodes (via SVG data URI)
 * and React UI panels (Show/Hide list & Class Icon Configurator).
 */
export const CMDB_ICON_OPTIONS: CmdbIconOption[] = [
  {
    key: "business_service",
    label: { "zh-CN": "业务服务（原子星环）", "en-US": "Business Service (Atom)" },
    svgInner:
      '<circle cx="12" cy="12" r="2.2" fill="currentColor"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" fill="none" stroke="currentColor" stroke-width="1.6"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)" fill="none" stroke="currentColor" stroke-width="1.6"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  },
  {
    key: "application",
    label: { "zh-CN": "应用组件（拼图）", "en-US": "Software Component (Puzzle)" },
    svgInner:
      '<path d="M19.5 13.5v4.2a1.3 1.3 0 0 1-1.3 1.3h-4.1a2.1 2.1 0 1 0-4.2 0H5.8a1.3 1.3 0 0 1-1.3-1.3v-4.1a2.1 2.1 0 1 1 0-4.2V5.3A1.3 1.3 0 0 1 5.8 4h4.1a2.1 2.1 0 1 1 4.2 0h4.1a1.3 1.3 0 0 1 1.3 1.3v4.1a2.1 2.1 0 1 0 0 4.1Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
  },
  {
    key: "middleware",
    label: { "zh-CN": "中间件实例（光盘引擎）", "en-US": "Software Instance (Disc)" },
    svgInner:
      '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.6" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M15.2 14.2 20 19.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M7.8 7.8 9.8 9.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  },
  {
    key: "database",
    label: { "zh-CN": "数据库（圆柱库）", "en-US": "Database (Cylinder)" },
    svgInner:
      '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4.5 5.5v13c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8v-13" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4.5 12c0 1.55 3.36 2.8 7.5 2.8s7.5-1.25 7.5-2.8" fill="none" stroke="currentColor" stroke-width="1.5"/>',
  },
  {
    key: "k8s_cluster",
    label: { "zh-CN": "容器集群（虚线容器）", "en-US": "Software Container / K8s" },
    svgInner:
      '<rect x="3.5" y="4.5" width="17" height="15" rx="3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
  },
  {
    key: "virtual_machine",
    label: { "zh-CN": "虚拟机（VM 节点）", "en-US": "Virtual Machine" },
    svgInner:
      '<rect x="4.5" y="3.5" width="15" height="17" rx="2.2" fill="none" stroke="currentColor" stroke-width="1.7"/><line x1="4.5" y1="8.2" x2="19.5" y2="8.2" stroke="currentColor" stroke-width="1.5"/><polygon points="10.2,11.2 15.8,14.2 10.2,17.2" fill="currentColor"/>',
  },
  {
    key: "server",
    label: { "zh-CN": "物理宿主机（Host）", "en-US": "Host / Bare-Metal Server" },
    svgInner:
      '<rect x="5" y="3.5" width="14" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="1.7"/><line x1="8" y1="8" x2="16" y2="8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="8" y1="12" x2="16" y2="12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="14.8" cy="16.8" r="1.2" fill="currentColor"/>',
  },
  {
    key: "cloud_service",
    label: { "zh-CN": "云服务（Cloud）", "en-US": "Cloud Service" },
    svgInner:
      '<path d="M7.2 18.5h10.2a4.1 4.1 0 0 0 .7-8.14A5.5 5.5 0 0 0 7.4 8.9 3.9 3.9 0 0 0 7.2 18.5Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
  },
  {
    key: "network",
    label: { "zh-CN": "网络/负载均衡", "en-US": "Network / Load Balancer" },
    svgInner:
      '<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 12h10M12 7v10M8.5 8.5l7 7M15.5 8.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  },
  {
    key: "queue",
    label: { "zh-CN": "消息总线（MQ）", "en-US": "Message Queue / Event Bus" },
    svgInner:
      '<rect x="3.5" y="6" width="17" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M7 10h6M7 14h10M15 8.5l2.5 1.5-2.5 1.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  },
  {
    key: "storage",
    label: { "zh-CN": "存储阵列（Storage）", "en-US": "Storage Array" },
    svgInner:
      '<rect x="3.5" y="4.5" width="17" height="6" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.7"/><rect x="3.5" y="13.5" width="17" height="6" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="7.5" cy="7.5" r="1" fill="currentColor"/><circle cx="7.5" cy="16.5" r="1" fill="currentColor"/>',
  },
  {
    key: "security",
    label: { "zh-CN": "安全网关（Firewall）", "en-US": "Security / Firewall" },
    svgInner:
      '<path d="M12 3.5 19 6.5v5.3c0 4.4-2.9 7.8-7 9.2-4.1-1.4-7-4.8-7-9.2V6.5L12 3.5Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="m9.2 12 2 2 3.8-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  },
];

const ICON_BY_KEY = new Map<string, CmdbIconOption>(CMDB_ICON_OPTIONS.map((o) => [o.key, o]));

export function getCmdbIconOption(iconKey: string | undefined): CmdbIconOption {
  return ICON_BY_KEY.get(iconKey ?? "") ?? ICON_BY_KEY.get("server")!;
}

/**
 * Generates an inline SVG data URI suitable for AntV G6 v5 `iconSrc` rendering.
 */
export function getClassIconDataURI(iconKey: string | undefined, strokeColor = "#334155"): string {
  const opt = getCmdbIconOption(iconKey);
  const colored = opt.svgInner.replaceAll("currentColor", strokeColor);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24">${colored}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function CmdbClassIcon({
  iconKey,
  className = "h-4 w-4",
}: {
  iconKey?: string;
  className?: string;
}) {
  const opt = getCmdbIconOption(iconKey);
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: opt.svgInner }}
    />
  );
}
