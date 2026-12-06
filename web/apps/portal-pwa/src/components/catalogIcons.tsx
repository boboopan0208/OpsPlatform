import {
  Cloud,
  Database,
  FileText,
  Globe,
  HardDrive,
  Headphones,
  KeyRound,
  Laptop,
  Network,
  Package,
  Server,
  ShieldCheck,
  Wrench,
} from "lucide-react";

export const CATALOG_ICON_OPTIONS = [
  { key: "wrench", labelZh: "故障维修", labelEn: "Issue / Fix" },
  { key: "key", labelZh: "密码/密钥", labelEn: "Password / Key" },
  { key: "package", labelZh: "软件安装包", labelEn: "Software" },
  { key: "headphones", labelZh: "联系 IT 服务台", labelEn: "Contact IT" },
  { key: "globe", labelZh: "VPN / 网络接入", labelEn: "VPN / Web" },
  { key: "laptop", labelZh: "笔记本/终端", labelEn: "Laptop" },
  { key: "server", labelZh: "服务器/云主机", labelEn: "Server / VM" },
  { key: "shield", labelZh: "安全与杀毒", labelEn: "Security" },
  { key: "harddrive", labelZh: "USB/存储外设", labelEn: "USB / Storage" },
  { key: "cloud", labelZh: "云服务/虚拟机", labelEn: "Cloud VM" },
  { key: "database", labelZh: "数据库服务", labelEn: "Database" },
  { key: "network", labelZh: "防火墙/网络", labelEn: "Firewall" },
] as const;

export function CatalogIcon({ iconKey, className = "h-5 w-5" }: { iconKey?: string; className?: string }) {
  switch ((iconKey || "").toLowerCase()) {
    case "wrench":
      return <Wrench className={className} />;
    case "key":
      return <KeyRound className={className} />;
    case "package":
      return <Package className={className} />;
    case "headphones":
      return <Headphones className={className} />;
    case "globe":
      return <Globe className={className} />;
    case "laptop":
      return <Laptop className={className} />;
    case "server":
    case "host":
      return <Server className={className} />;
    case "shield":
      return <ShieldCheck className={className} />;
    case "harddrive":
      return <HardDrive className={className} />;
    case "cloud":
      return <Cloud className={className} />;
    case "database":
      return <Database className={className} />;
    case "network":
      return <Network className={className} />;
    default:
      return <FileText className={className} />;
  }
}
