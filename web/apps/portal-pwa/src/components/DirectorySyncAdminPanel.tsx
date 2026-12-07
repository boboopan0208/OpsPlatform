import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CheckCircle2,
  Clock,
  Cloud,
  Edit3,
  FolderSync,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  Server,
  Shield,
  Sparkles,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createAdminDirectory,
  deleteAdminDirectory,
  fetchAdminDirectories,
  fetchAdminDirectoryLogs,
  syncAdminDirectory,
  testAdminDirectory,
  updateAdminDirectory,
  type DirectoryAttrMappingDTO,
  type DirectoryConfigDTO,
  type UpsertDirectoryConfigInput,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

interface DirectoryPreset {
  key: string;
  label: string;
  badge: string;
  directoryType: "AD_LDAP" | "AZURE_AD" | "OPENLDAP";
  serverUrl: string;
  tenantDomain: string;
  bindIdentity: string;
  baseDn: string;
  useTls: boolean;
  targetOus: string[];
  targetGroups: string[];
  userFilter: string;
  syncFrequency: string;
  attributeMapping: DirectoryAttrMappingDTO[];
}

const DIRECTORY_PRESETS: DirectoryPreset[] = [
  {
    key: "win-ad",
    label: "Windows Active Directory (LDAPS)",
    badge: "本地 AD 域控 · 推荐",
    directoryType: "AD_LDAP",
    serverUrl: "ldaps://ad.company.local:636",
    tenantDomain: "company.local",
    bindIdentity: "CN=svc_ops_sync,OU=ServiceAccounts,DC=company,DC=local",
    baseDn: "OU=Enterprise,DC=company,DC=local",
    useTls: true,
    targetOus: ["OU=IT_Ops,DC=company,DC=local", "OU=Business,DC=company,DC=local"],
    targetGroups: ["CN=OpsPlatform-Users,OU=Groups,DC=company,DC=local"],
    userFilter: "(&(objectClass=user)(!(userAccountControl:1.2.840.113556.1.4.803:=2)))",
    syncFrequency: "HOURLY",
    attributeMapping: [
      { sourceField: "sAMAccountName", targetField: "username", label: "登录账号", required: true },
      { sourceField: "displayName", targetField: "displayName", label: "人员姓名", required: true },
      { sourceField: "mail", targetField: "email", label: "企业邮箱", required: true },
      { sourceField: "department", targetField: "orgUnit", label: "所属部门", required: false },
      { sourceField: "title", targetField: "jobTitle", label: "岗位头衔", required: false },
      { sourceField: "telephoneNumber", targetField: "phone", label: "联系电话", required: false },
      { sourceField: "physicalDeliveryOfficeName", targetField: "site", label: "办公地点", required: false },
    ],
  },
  {
    key: "azure-ad",
    label: "Microsoft Entra ID / Azure AD",
    badge: "云端 AAD · Graph API",
    directoryType: "AZURE_AD",
    serverUrl: "https://graph.microsoft.com/v1.0",
    tenantDomain: "contoso.onmicrosoft.com",
    bindIdentity: "00000000-0000-0000-0000-000000000000",
    baseDn: "",
    useTls: true,
    targetOus: ["技术运维中心", "财务与风控部"],
    targetGroups: ["SG-OpsPlatform-All", "SG-ITSM-Engineers"],
    userFilter: "accountEnabled eq true",
    syncFrequency: "DAILY_0200",
    attributeMapping: [
      { sourceField: "userPrincipalName", targetField: "username", label: "登录账号 (UPN)", required: true },
      { sourceField: "displayName", targetField: "displayName", label: "人员姓名", required: true },
      { sourceField: "mail", targetField: "email", label: "企业邮箱", required: true },
      { sourceField: "department", targetField: "orgUnit", label: "所属部门", required: false },
      { sourceField: "jobTitle", targetField: "jobTitle", label: "岗位头衔", required: false },
      { sourceField: "mobilePhone", targetField: "phone", label: "联系电话", required: false },
      { sourceField: "officeLocation", targetField: "site", label: "办公地点", required: false },
    ],
  },
  {
    key: "openldap",
    label: "OpenLDAP / 信创统一目录",
    badge: "标准 LDAP v3",
    directoryType: "OPENLDAP",
    serverUrl: "ldap://ldap.corp.local:389",
    tenantDomain: "corp.local",
    bindIdentity: "cn=admin,dc=corp,dc=local",
    baseDn: "ou=people,dc=corp,dc=local",
    useTls: false,
    targetOus: ["ou=people,dc=corp,dc=local"],
    targetGroups: ["cn=ops,ou=groups,dc=corp,dc=local"],
    userFilter: "(objectClass=inetOrgPerson)",
    syncFrequency: "DAILY_0200",
    attributeMapping: [
      { sourceField: "uid", targetField: "username", label: "登录账号", required: true },
      { sourceField: "cn", targetField: "displayName", label: "人员姓名", required: true },
      { sourceField: "mail", targetField: "email", label: "企业邮箱", required: true },
      { sourceField: "ou", targetField: "orgUnit", label: "所属部门", required: false },
      { sourceField: "title", targetField: "jobTitle", label: "岗位头衔", required: false },
      { sourceField: "telephoneNumber", targetField: "phone", label: "联系电话", required: false },
    ],
  },
];

const FREQ_LABELS: Record<string, string> = {
  MANUAL: "仅手动触发",
  EVERY_15M: "每 15 分钟增量同步",
  HOURLY: "每小时增量同步",
  DAILY_0200: "每日凌晨 02:00 同步",
  WEEKLY: "每周日凌晨 03:00 全量",
  CUSTOM: "自定义 Cron 表达式",
};

export function DirectorySyncAdminPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken } = useShellStore();
  const isZh = locale === "zh-CN";

  const [showStats, setShowStats] = useState(true);
  const [subTab, setSubTab] = useState<"connectors" | "logs">("connectors");
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DirectoryConfigDTO | null>(null);
  const [name, setName] = useState("");
  const [dirType, setDirType] = useState<"AD_LDAP" | "AZURE_AD" | "OPENLDAP">("AD_LDAP");
  const [enabled, setEnabled] = useState(true);
  const [serverUrl, setServerUrl] = useState("");
  const [tenantDomain, setTenantDomain] = useState("");
  const [bindIdentity, setBindIdentity] = useState("");
  const [secret, setSecret] = useState("");
  const [baseDn, setBaseDn] = useState("");
  const [useTls, setUseTls] = useState(true);
  const [targetOusText, setTargetOusText] = useState("");
  const [targetGroupsText, setTargetGroupsText] = useState("");
  const [userFilter, setUserFilter] = useState("");
  const [syncOrgs, setSyncOrgs] = useState(true);
  const [syncUsers, setSyncUsers] = useState(true);
  const [syncGroups, setSyncGroups] = useState(true);
  const [autoDisable, setAutoDisable] = useState(true);
  const [attrMappings, setAttrMappings] = useState<DirectoryAttrMappingDTO[]>([]);
  const [syncFreq, setSyncFreq] = useState("HOURLY");
  const [cronExpr, setCronExpr] = useState("");
  const [defaultRole, setDefaultRole] = useState("REQUESTER");
  const [saving, setSaving] = useState(false);

  const dirsQuery = useQuery({
    queryKey: ["admin-directories", accessToken],
    queryFn: () => fetchAdminDirectories(accessToken!),
    enabled: Boolean(accessToken),
  });
  const logsQuery = useQuery({
    queryKey: ["admin-directory-logs", accessToken],
    queryFn: () => fetchAdminDirectoryLogs(accessToken!),
    enabled: Boolean(accessToken),
  });

  const dirs = dirsQuery.data?.data.directories ?? [];
  const logs = logsQuery.data?.data.logs ?? [];

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-directories"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-directory-logs"] });
  };

  const applyPreset = (p: DirectoryPreset) => {
    setName(p.label);
    setDirType(p.directoryType);
    setServerUrl(p.serverUrl);
    setTenantDomain(p.tenantDomain);
    setBindIdentity(p.bindIdentity);
    setBaseDn(p.baseDn);
    setUseTls(p.useTls);
    setTargetOusText(p.targetOus.join("\n"));
    setTargetGroupsText(p.targetGroups.join("\n"));
    setUserFilter(p.userFilter);
    setSyncFreq(p.syncFrequency);
    setAttrMappings(p.attributeMapping.map((a) => ({ ...a })));
  };

  const openCreate = () => {
    setEditing(null);
    setSecret("");
    setEnabled(true);
    setSyncOrgs(true);
    setSyncUsers(true);
    setSyncGroups(true);
    setAutoDisable(true);
    setDefaultRole("REQUESTER");
    setCronExpr("");
    applyPreset(DIRECTORY_PRESETS[0]);
    setModalOpen(true);
  };

  const openEdit = (d: DirectoryConfigDTO) => {
    setEditing(d);
    setName(d.name);
    setDirType(d.directoryType);
    setEnabled(d.enabled);
    setServerUrl(d.serverUrl);
    setTenantDomain(d.tenantDomain);
    setBindIdentity(d.bindIdentity);
    setSecret("");
    setBaseDn(d.baseDn);
    setUseTls(d.useTls);
    setTargetOusText((d.syncScope?.targetOus ?? []).join("\n"));
    setTargetGroupsText((d.syncScope?.targetGroups ?? []).join("\n"));
    setUserFilter(d.syncScope?.userFilter ?? "");
    setSyncOrgs(Boolean(d.syncScope?.syncOrgs));
    setSyncUsers(Boolean(d.syncScope?.syncUsers));
    setSyncGroups(Boolean(d.syncScope?.syncGroups));
    setAutoDisable(Boolean(d.syncScope?.autoDisableMissing));
    setAttrMappings((d.attributeMapping ?? []).map((a) => ({ ...a })));
    setSyncFreq(d.syncFrequency || "HOURLY");
    setCronExpr(d.cronExpr || "");
    setDefaultRole(d.defaultRoleCode || "REQUESTER");
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !name.trim() || !serverUrl.trim()) return;
    setSaving(true);
    setBanner(null);
    const payload: UpsertDirectoryConfigInput = {
      name: name.trim(),
      directoryType: dirType,
      enabled,
      serverUrl: serverUrl.trim(),
      tenantDomain: tenantDomain.trim(),
      bindIdentity: bindIdentity.trim(),
      secret: secret.trim() || undefined,
      baseDn: baseDn.trim(),
      useTls,
      syncScope: {
        targetOus: targetOusText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
        targetGroups: targetGroupsText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
        userFilter: userFilter.trim(),
        syncOrgs,
        syncUsers,
        syncGroups,
        autoDisableMissing: autoDisable,
      },
      attributeMapping: attrMappings.filter((m) => m.sourceField.trim() && m.targetField.trim()),
      syncFrequency: syncFreq,
      cronExpr: cronExpr.trim(),
      defaultRoleCode: defaultRole,
    };
    try {
      if (editing) {
        await updateAdminDirectory(accessToken, editing.id, payload);
        setBanner({ ok: true, msg: isZh ? `已保存活动目录配置「${payload.name}」。` : "Directory updated." });
      } else {
        await createAdminDirectory(accessToken, payload);
        setBanner({ ok: true, msg: isZh ? `已新增活动目录接入「${payload.name}」。` : "Directory created." });
      }
      setModalOpen(false);
      refreshAll();
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Save failed" });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (d: DirectoryConfigDTO) => {
    if (!accessToken) return;
    setBusyId(d.id);
    try {
      const res = await testAdminDirectory(accessToken, d.id);
      setBanner({ ok: res.data.result.ok, msg: `${res.data.result.message} (${res.data.result.latencyMs}ms)` });
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Test failed" });
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncNow = async (d: DirectoryConfigDTO) => {
    if (!accessToken) return;
    setBusyId(d.id);
    try {
      const res = await syncAdminDirectory(accessToken, d.id);
      const l = res.data.log;
      setBanner({
        ok: l.status === "SUCCESS",
        msg: `${l.detailMsg} (扫描 ${l.scannedCount} / 更新 ${l.updatedCount})`,
      });
      refreshAll();
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Sync failed" });
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (d: DirectoryConfigDTO) => {
    if (!accessToken) return;
    if (!window.confirm(isZh ? `确认删除活动目录接入「${d.name}」吗？` : `Delete ${d.name}?`)) return;
    await deleteAdminDirectory(accessToken, d.id);
    setBanner({ ok: true, msg: isZh ? `已删除活动目录配置「${d.name}」。` : "Deleted." });
    refreshAll();
  };

  return (
    <div className="space-y-4">
      <FormlessCard
        title={
          <div className="flex flex-wrap items-center gap-2">
            <FolderSync className="h-4 w-4 text-indigo-600" />
            <span>{isZh ? "活动目录集成与身份同步 (AD / Azure AD / OpenLDAP)" : "Active Directory & Entra ID Integration"}</span>
            <button
              type="button"
              onClick={() => setShowStats((v) => !v)}
              className="ml-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 cursor-pointer"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>{showStats ? (isZh ? "隐藏统计信息" : "Hide Stats") : isZh ? "显示统计信息" : "Show Stats"}</span>
            </button>
          </div>
        }
        subtitle={
          isZh
            ? "通过纯配置方式集成 Windows AD (LDAPS)、Microsoft Entra ID (Azure AD Graph API) 及 OpenLDAP；预置标准属性映射，支持同步范围（OU/安全组/过滤表达式）、属性字段及同步频率灵活定制。"
            : "Configure AD/LDAP and Azure AD/Entra ID directory sync with presets, scope filters, attribute mapping, and schedule frequency."
        }
        headerRight={
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setSubTab("connectors")}
                className={`rounded-lg px-3 py-1 cursor-pointer ${subTab === "connectors" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"}`}
              >
                {isZh ? `目录连接器 (${dirs.length})` : `Connectors (${dirs.length})`}
              </button>
              <button
                type="button"
                onClick={() => setSubTab("logs")}
                className={`rounded-lg px-3 py-1 cursor-pointer ${subTab === "logs" ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"}`}
              >
                {isZh ? `同步审计日志 (${logs.length})` : `Sync Logs (${logs.length})`}
              </button>
            </div>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? "新增目录接入" : "Add Directory"}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {banner && (
            <div
              className={`flex items-center justify-between rounded-xl px-4 py-2.5 font-medium ring-1 ${
                banner.ok ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-amber-50 text-amber-800 ring-amber-200"
              }`}
            >
              <span>{banner.msg}</span>
              <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {showStats && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">{isZh ? "已配置目录连接器" : "Configured Directories"}</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900">{dirs.length}</div>
              </div>
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">{isZh ? "已启用自动同步" : "Enabled Connectors"}</div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-700">{dirs.filter((d) => d.enabled).length}</div>
              </div>
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">{isZh ? "本地 AD / 云端 AAD" : "AD / Azure AD"}</div>
                <div className="mt-1 font-mono text-xl font-bold text-indigo-700">
                  {dirs.filter((d) => d.directoryType !== "AZURE_AD").length} / {dirs.filter((d) => d.directoryType === "AZURE_AD").length}
                </div>
              </div>
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">{isZh ? "累计同步执行次数" : "Total Sync Runs"}</div>
                <div className="mt-1 font-mono text-xl font-bold text-teal-700">{logs.length}</div>
              </div>
            </div>
          )}

          {subTab === "connectors" && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {dirs.map((d) => (
                <div key={d.id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 hover:ring-indigo-300 transition space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          d.directoryType === "AZURE_AD"
                            ? "bg-sky-50 text-sky-700 ring-1 ring-sky-200"
                            : "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                        }`}
                      >
                        {d.directoryType === "AZURE_AD" ? <Cloud className="h-4 w-4" /> : <Server className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 truncate">{d.name}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-indigo-700">
                            {d.directoryType}
                          </span>
                          <span className="truncate font-mono">{d.serverUrl}</span>
                        </div>
                      </div>
                    </div>
                    <StatusBadge tone={d.enabled ? "ok" : "neutral"}>
                      {d.enabled ? (isZh ? "已启用" : "Enabled") : isZh ? "未启用" : "Disabled"}
                    </StatusBadge>
                  </div>

                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50/80 p-3 text-[11px] ring-1 ring-slate-200/60">
                    <div>
                      <span className="text-slate-400">{isZh ? "同步频率:" : "Frequency:"}</span>
                      <div className="font-semibold text-slate-800 flex items-center gap-1 mt-0.5">
                        <Clock className="h-3 w-3 text-indigo-500" />
                        <span>{FREQ_LABELS[d.syncFrequency] ?? d.syncFrequency}</span>
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-400">{isZh ? "同步对象 & 映射字段:" : "Scope & Attrs:"}</span>
                      <div className="font-semibold text-slate-800 mt-0.5">
                        {d.syncScope.targetOus.length} OU · {d.syncScope.targetGroups.length} 组 · {d.attributeMapping.length} 字段
                      </div>
                    </div>
                    <div className="col-span-2 truncate">
                      <span className="text-slate-400">{isZh ? "最近同步:" : "Last Sync:"} </span>
                      <span className="text-slate-700">{d.lastSyncSummary || "—"}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-100 pt-2.5">
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleTest(d)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                    >
                      <Wifi className="h-3.5 w-3.5 text-teal-600" />
                      <span>{isZh ? "校验连接" : "Test"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleSyncNow(d)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>{isZh ? "立即同步" : "Sync Now"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(d)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{isZh ? "配置" : "Edit"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(d)}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {subTab === "logs" && (
            <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/80">
              <table className="w-full table-fixed divide-y divide-slate-200 text-left">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="w-[15%] px-3 py-2.5">执行时间</th>
                    <th className="w-[22%] px-3 py-2.5">目录连接器</th>
                    <th className="w-[10%] px-3 py-2.5">状态</th>
                    <th className="w-[16%] px-3 py-2.5">扫描/新增/更新</th>
                    <th className="px-3 py-2.5">同步摘要</th>
                    <th className="w-[10%] px-3 py-2.5">触发人</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[11px]">
                  {logs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-mono text-[10px] text-slate-500 truncate">
                        {l.createdAtUtc.slice(0, 16).replace("T", " ")}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 truncate">{l.directoryName}</td>
                      <td className="px-3 py-2.5">
                        <StatusBadge tone={l.status === "SUCCESS" ? "ok" : "warn"}>{l.status}</StatusBadge>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-700">
                        {l.scannedCount} / +{l.createdCount} / ~{l.updatedCount}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 truncate" title={l.detailMsg}>{l.detailMsg}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-600 truncate">{l.executedBy}</td>
                    </tr>
                  ))}
                  {logs.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        暂无目录同步日志，可点击目录卡片的「立即同步」执行一次同步。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </FormlessCard>

      {/* Create / Edit AD / AAD Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
          <form
            onSubmit={handleSave}
            className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Shield className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {editing ? `编辑活动目录接入：${editing.name}` : "新增活动目录集成 (AD / Azure AD / OpenLDAP)"}
                  </h3>
                  <p className="text-[11px] text-slate-500">支持一键套用 AD / Entra ID 预置参数，自定义同步范围、属性字段映射与调度频率</p>
                </div>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Presets */}
              <div className="rounded-2xl bg-slate-50/90 p-3.5 ring-1 ring-slate-200/80 space-y-2">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  <span>一键预置目录接入模板</span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {DIRECTORY_PRESETS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyPreset(p)}
                      className={`rounded-xl p-2.5 text-left transition cursor-pointer ring-1 ${
                        dirType === p.directoryType ? "bg-indigo-50 ring-2 ring-indigo-600" : "bg-white ring-slate-200 hover:ring-indigo-300"
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span className="truncate">{p.label}</span>
                        {dirType === p.directoryType && <CheckCircle2 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />}
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-500">{p.badge}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* 1. Connection */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">连接名称 *</span>
                  <input required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">目录类型</span>
                  <select value={dirType} onChange={(e) => setDirType(e.target.value as "AD_LDAP" | "AZURE_AD" | "OPENLDAP")} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2">
                    <option value="AD_LDAP">Windows Active Directory (LDAPS / LDAP)</option>
                    <option value="AZURE_AD">Microsoft Entra ID / Azure AD (Graph API)</option>
                    <option value="OPENLDAP">OpenLDAP / 标准 LDAP v3</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{dirType === "AZURE_AD" ? "Graph API 端点 *" : "AD/LDAP 服务地址 *"}</span>
                  <input required value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{dirType === "AZURE_AD" ? "Azure Tenant ID / 域名 *" : "AD 域名 (Domain)"}</span>
                  <input value={tenantDomain} onChange={(e) => setTenantDomain(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{dirType === "AZURE_AD" ? "Application (Client) ID *" : "Bind DN / 同步服务账号 *"}</span>
                  <input value={bindIdentity} onChange={(e) => setBindIdentity(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700 flex items-center gap-1">
                    <KeyRound className="h-3 w-3 text-slate-400" />
                    <span>{dirType === "AZURE_AD" ? "Client Secret 密钥" : "Bind 密码"}</span>
                    {editing?.hasSecret && <span className="text-emerald-700 font-normal">（已加密保存 {editing.secretMasked}）</span>}
                  </span>
                  <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder="••••••••" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                </label>
                {dirType !== "AZURE_AD" && (
                  <label className="sm:col-span-2 space-y-1">
                    <span className="font-semibold text-slate-700">基准搜索路径 (Base DN)</span>
                    <input value={baseDn} onChange={(e) => setBaseDn(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                  </label>
                )}
              </div>

              {/* 2. Sync Scope & Schedule Frequency */}
              <div className="rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/70 space-y-3">
                <div className="font-bold text-slate-900">同步范围、对象过滤与同步频率</div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-700">同步 OU / 部门范围（每行一条）</span>
                    <textarea rows={2} value={targetOusText} onChange={(e) => setTargetOusText(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white p-2 font-mono" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-700">同步安全组范围（每行一条）</span>
                    <textarea rows={2} value={targetGroupsText} onChange={(e) => setTargetGroupsText(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white p-2 font-mono" />
                  </label>
                  <label className="sm:col-span-2 space-y-1">
                    <span className="font-semibold text-slate-700">对象过滤表达式 (LDAP Filter / Graph $filter)</span>
                    <input value={userFilter} onChange={(e) => setUserFilter(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-700">同步频率</span>
                    <select value={syncFreq} onChange={(e) => setSyncFreq(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2">
                      {Object.entries(FREQ_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-700">新同步人员默认角色</span>
                    <select value={defaultRole} onChange={(e) => setDefaultRole(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2">
                      <option value="REQUESTER">最终用户 (REQUESTER)</option>
                      <option value="OPS_ENGINEER">IT 运维工程师 (OPS_ENGINEER)</option>
                      <option value="SITE_AUDITOR">站点审计员 (SITE_AUDITOR)</option>
                      <option value="TENANT_ADMIN">租户管理员 (TENANT_ADMIN)</option>
                    </select>
                  </label>
                  {syncFreq === "CUSTOM" && (
                    <label className="sm:col-span-2 space-y-1">
                      <span className="font-semibold text-slate-700">自定义 Cron 表达式</span>
                      <input value={cronExpr} onChange={(e) => setCronExpr(e.target.value)} placeholder="*/30 * * * *" className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono" />
                    </label>
                  )}
                </div>
                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={syncOrgs} onChange={(e) => setSyncOrgs(e.target.checked)} />
                    <span>同步组织部门</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={syncUsers} onChange={(e) => setSyncUsers(e.target.checked)} />
                    <span>同步企业人员</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={syncGroups} onChange={(e) => setSyncGroups(e.target.checked)} />
                    <span>同步安全组</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={autoDisable} onChange={(e) => setAutoDisable(e.target.checked)} />
                    <span>目录离职自动禁用账号</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={useTls} onChange={(e) => setUseTls(e.target.checked)} />
                    <span>强制 TLS/SSL 加密</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-indigo-700">
                    <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
                    <span>启用此目录集成</span>
                  </label>
                </div>
              </div>

              {/* 3. Attribute Field Mapping */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">属性字段映射 ({attrMappings.length} 项)</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttrMappings((prev) => [...prev, { sourceField: "", targetField: "", label: "自定义属性", required: false }])
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Plus className="h-3 w-3" />
                    <span>添加字段映射</span>
                  </button>
                </div>
                <div className="space-y-1.5">
                  {attrMappings.map((m, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        value={m.sourceField}
                        onChange={(e) => setAttrMappings((prev) => prev.map((x, i) => (i === idx ? { ...x, sourceField: e.target.value } : x)))}
                        placeholder="目录源字段 (如 sAMAccountName)"
                        className="col-span-4 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                      />
                      <input
                        value={m.targetField}
                        onChange={(e) => setAttrMappings((prev) => prev.map((x, i) => (i === idx ? { ...x, targetField: e.target.value } : x)))}
                        placeholder="平台目标字段 (如 username)"
                        className="col-span-4 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono"
                      />
                      <input
                        value={m.label}
                        onChange={(e) => setAttrMappings((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
                        placeholder="字段说明"
                        className="col-span-3 rounded-lg border border-slate-200 px-2.5 py-1.5"
                      />
                      <button
                        type="button"
                        onClick={() => setAttrMappings((prev) => prev.filter((_, i) => i !== idx))}
                        className="col-span-1 text-rose-500 hover:text-rose-700 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/80 px-6 py-3.5">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-xl bg-white px-4 py-2 font-semibold text-slate-700 ring-1 ring-slate-200 cursor-pointer">
                取消
              </button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer">
                <RefreshCw className={`h-3.5 w-3.5 ${saving ? "animate-spin" : ""}`} />
                <span>{saving ? "保存中..." : "保存目录配置"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
