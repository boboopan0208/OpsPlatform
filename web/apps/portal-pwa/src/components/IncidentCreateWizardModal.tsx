import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Check,
  Database,
  FileText,
  Flame,
  Link2,
  MapPin,
  MessageSquare,
  Paperclip,
  Search,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import type {
  AssigneeOptionDTO,
  CMDBTopologyNodeDTO,
  CompanyDTO,
  EnterpriseOrgUnitDTO,
  EnterpriseSiteDTO,
  EnterpriseSupportGroupDTO,
  EnterpriseUserDTO,
  SupportGroupOptionDTO,
} from "@opsplatform/api-client";
import { CmdbClassIcon } from "./cmdbIcons";

export interface IncidentWizardSubmitPayload {
  title: string;
  description?: string;
  priority: "P1" | "P2" | "P3" | "P4";
  primaryCiId?: number;
  assigneeUserId?: number;
  supportGroupId?: number;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  incidentType?: string;
  reportedSource?: string;
  sentiment?: "POSITIVE" | "NEUTRAL" | "NEGATIVE";
  majorIncident?: boolean;
  customFields?: Record<string, unknown>;
  initialWorkNote?: string;
}

const IMPACT_OPTIONS = [
  { value: "1-Extensive/Widespread", zh: "1-广泛影响 (全网/核心业务)" },
  { value: "2-Significant/Large", zh: "2-显著影响 (多部门/关键集群)" },
  { value: "3-Moderate/Limited", zh: "3-中等影响 (局部服务)" },
  { value: "4-Minor/Localized", zh: "4-轻微影响 (单用户/单节点)" },
];

const URGENCY_OPTIONS = [
  { value: "1-Critical", zh: "1-紧急 (Critical)" },
  { value: "2-High", zh: "2-高 (High)" },
  { value: "3-Medium", zh: "3-中 (Medium)" },
  { value: "4-Low", zh: "4-低 (Low)" },
];

function computePriority(impact: string, urgency: string): "P1" | "P2" | "P3" | "P4" {
  const imp = Number(impact.charAt(0)) || 3;
  const urg = Number(urgency.charAt(0)) || 3;
  const sum = imp + urg;
  if (sum <= 2) return "P1";
  if (sum <= 4) return "P2";
  if (sum <= 6) return "P3";
  return "P4";
}

function parseReadableError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const raw = err.message || fallback;
  try {
    const parsed = JSON.parse(raw) as { detail?: string; title?: string; errors?: { message?: string }[] };
    if (parsed.errors && parsed.errors.length > 0 && parsed.errors[0]?.message) {
      return `${parsed.detail || parsed.title || fallback}: ${parsed.errors[0].message}`;
    }
    if (parsed.detail) return parsed.detail;
    if (parsed.title) return parsed.title;
  } catch {
    // plain text
  }
  return raw;
}

export function IncidentCreateWizardModal({
  open,
  locale,
  cmdbNodes,
  assignees,
  supportGroups,
  orgCompanies = [],
  orgSites = [],
  orgUnits = [],
  orgSupportGroups = [],
  orgUsers = [],
  defaultCustomerName,
  defaultCustomerEmail,
  onClose,
  onSubmit,
}: {
  open: boolean;
  locale: "zh-CN" | "en-US";
  cmdbNodes: CMDBTopologyNodeDTO[];
  assignees: AssigneeOptionDTO[];
  supportGroups: SupportGroupOptionDTO[];
  orgCompanies?: CompanyDTO[];
  orgSites?: EnterpriseSiteDTO[];
  orgUnits?: EnterpriseOrgUnitDTO[];
  orgSupportGroups?: EnterpriseSupportGroupDTO[];
  orgUsers?: EnterpriseUserDTO[];
  defaultCustomerName?: string;
  defaultCustomerEmail?: string;
  onClose: () => void;
  onSubmit: (payload: IncidentWizardSubmitPayload, files: File[]) => Promise<void>;
}) {
  const isZh = locale === "zh-CN";
  const bodyScrollRef = useRef<HTMLDivElement | null>(null);

  const [activeNav, setActiveNav] = useState<"general" | "location" | "cis" | "documents">("general");
  const [selectedCompanyId, setSelectedCompanyId] = useState<number>(0);
  const [selectedSiteId, setSelectedSiteId] = useState<number>(0);
  const [selectedUserId, setSelectedUserId] = useState<number>(0);

  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [incidentType, setIncidentType] = useState("基础设施与主机故障");
  const [reportedSource, setReportedSource] = useState("监控告警自动触发");
  const [impact, setImpact] = useState("2-Significant/Large");
  const [urgency, setUrgency] = useState("2-High");
  const [priority, setPriority] = useState<"P1" | "P2" | "P3" | "P4">("P2");
  const [sentiment, setSentiment] = useState<"POSITIVE" | "NEUTRAL" | "NEGATIVE">("NEUTRAL");
  const [majorIncident, setMajorIncident] = useState(false);

  const [serviceName, setServiceName] = useState("在线支付核心服务");
  const [supportGroupId, setSupportGroupId] = useState<number>(0);
  const [assigneeUserId, setAssigneeUserId] = useState<number>(0);

  const [primaryCiId, setPrimaryCiId] = useState<number>(0);
  const [ciSearch, setCiSearch] = useState("");
  const [initialWorkNote, setInitialWorkNote] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Unified support group catalog combining full orgSupportGroups (with siteId/orgUnitId) and fallback supportGroups
  const unifiedSupportGroups = useMemo(() => {
    if (orgSupportGroups.length > 0) return orgSupportGroups;
    return supportGroups.map((g) => ({
      id: g.id,
      orgUnitId: 0,
      code: g.code,
      name: g.name,
      siteId: 0,
      scheduleId: 0,
      scheduleName: { "zh-CN": "", "en-US": "" },
      memberCount: 0,
    }));
  }, [orgSupportGroups, supportGroups]);

  // Unified assignee list combining real enterprise users + assignees
  const unifiedAssignees = useMemo(() => {
    if (orgUsers.length > 0) {
      return orgUsers.map((u) => ({
        userId: u.id,
        username: u.username,
        displayName: u.displayName,
        companyId: u.companyId,
        siteId: u.siteId,
        jobTitle: u.jobTitle,
      }));
    }
    return assignees.map((a) => ({
      userId: a.userId,
      username: a.username,
      displayName: a.displayName,
      companyId: 0,
      siteId: 0,
      jobTitle: "",
    }));
  }, [orgUsers, assignees]);

  // Reset form cleanly when modal opens
  useEffect(() => {
    if (!open) return;
    setActiveNav("general");
    setErrMsg(null);
    setFileErr(null);
    setPendingFiles([]);
    setTitle("");
    setDescription("");
    setInitialWorkNote("");
    setCiSearch("");
    setMajorIncident(false);
    setSentiment("NEUTRAL");
    setImpact("2-Significant/Large");
    setUrgency("2-High");
    setPriority("P2");

    const initCompany = orgCompanies[0];
    const initCompanyId = initCompany?.id ?? 0;
    setSelectedCompanyId(initCompanyId);

    const companySites = initCompanyId > 0 ? orgSites.filter((s) => s.companyId === initCompanyId) : orgSites;
    const initSite = companySites[0] ?? orgSites[0];
    const initSiteId = initSite?.id ?? 0;
    setSelectedSiteId(initSiteId);

    // Match logged-in user or first user from org table
    const matchedUser =
      orgUsers.find((u) => defaultCustomerEmail && u.email === defaultCustomerEmail) ??
      orgUsers.find((u) => initCompanyId > 0 && u.companyId === initCompanyId) ??
      orgUsers[0];
    if (matchedUser) {
      setSelectedUserId(matchedUser.id);
      setCustomerName(matchedUser.displayName[locale] || matchedUser.username);
      setCustomerEmail(matchedUser.email || "");
      setCustomerPhone(matchedUser.phone || "");
      if (matchedUser.companyId > 0) setSelectedCompanyId(matchedUser.companyId);
      if (matchedUser.siteId > 0) setSelectedSiteId(matchedUser.siteId);
    } else {
      setSelectedUserId(0);
      setCustomerName(defaultCustomerName || "");
      setCustomerEmail(defaultCustomerEmail || "");
      setCustomerPhone("");
    }

    const siteGroup = unifiedSupportGroups.find((g) => initSiteId > 0 && g.siteId === initSiteId);
    setSupportGroupId(siteGroup?.id ?? unifiedSupportGroups[0]?.id ?? 0);
    setAssigneeUserId(0);
    setPrimaryCiId(cmdbNodes[0]?.id ?? 0);
  }, [open]);

  // Hydrate dropdowns automatically if org data finishes loading right after modal opens
  useEffect(() => {
    if (!open) return;
    if (selectedCompanyId === 0 && orgCompanies.length > 0) {
      const firstComp = orgCompanies[0];
      setSelectedCompanyId(firstComp.id);
      const compSites = orgSites.filter((s) => s.companyId === firstComp.id);
      const firstSite = compSites[0] ?? orgSites[0];
      if (firstSite && selectedSiteId === 0) {
        setSelectedSiteId(firstSite.id);
      }
    }
    if (selectedSiteId === 0 && orgSites.length > 0) {
      setSelectedSiteId(orgSites[0].id);
    }
    if (selectedUserId === 0 && orgUsers.length > 0 && !customerName.trim()) {
      const u = orgUsers[0];
      setSelectedUserId(u.id);
      setCustomerName(u.displayName[locale] || u.username);
      setCustomerEmail(u.email || "");
      setCustomerPhone(u.phone || "");
    }
  }, [open, orgCompanies, orgSites, orgUsers, selectedCompanyId, selectedSiteId, selectedUserId, customerName, locale]);

  // Derived cascading lists
  const selectedCompany = useMemo(
    () => orgCompanies.find((c) => c.id === selectedCompanyId) ?? null,
    [orgCompanies, selectedCompanyId],
  );
  const selectedSite = useMemo(
    () => orgSites.find((s) => s.id === selectedSiteId) ?? null,
    [orgSites, selectedSiteId],
  );
  const selectedUser = useMemo(
    () => orgUsers.find((u) => u.id === selectedUserId) ?? null,
    [orgUsers, selectedUserId],
  );
  const selectedUserOrgUnit = useMemo(
    () => (selectedUser?.orgUnitId ? orgUnits.find((ou) => ou.id === selectedUser.orgUnitId) ?? null : null),
    [selectedUser, orgUnits],
  );

  // Sites partitioned by selected company
  const { matchingSites, otherSites } = useMemo(() => {
    if (selectedCompanyId <= 0) return { matchingSites: orgSites, otherSites: [] as EnterpriseSiteDTO[] };
    const matched = orgSites.filter((s) => s.companyId === selectedCompanyId);
    const others = orgSites.filter((s) => s.companyId !== selectedCompanyId);
    return { matchingSites: matched, otherSites: others };
  }, [orgSites, selectedCompanyId]);

  // Users partitioned by selected company (and prioritized by site)
  const { matchingUsers, otherUsers } = useMemo(() => {
    if (selectedCompanyId <= 0) return { matchingUsers: orgUsers, otherUsers: [] as EnterpriseUserDTO[] };
    const matched = orgUsers.filter((u) => u.companyId === selectedCompanyId);
    const others = orgUsers.filter((u) => u.companyId !== selectedCompanyId);
    return { matchingUsers: matched, otherUsers: others };
  }, [orgUsers, selectedCompanyId]);

  // Support groups partitioned by selected site
  const { matchingGroups, otherGroups } = useMemo(() => {
    if (selectedSiteId <= 0) return { matchingGroups: unifiedSupportGroups, otherGroups: [] as EnterpriseSupportGroupDTO[] };
    const matched = unifiedSupportGroups.filter((g) => g.siteId === selectedSiteId);
    const others = unifiedSupportGroups.filter((g) => g.siteId !== selectedSiteId);
    return { matchingGroups: matched, otherGroups: others };
  }, [unifiedSupportGroups, selectedSiteId]);

  const filteredCIs = useMemo(() => {
    const q = ciSearch.trim().toLowerCase();
    if (!q) return cmdbNodes;
    return cmdbNodes.filter((n) =>
      `${n.ciCode} ${n.name["zh-CN"]} ${n.name["en-US"]} ${n.classKey} ${n.envTier} ${n.siteRegion}`
        .toLowerCase()
        .includes(q),
    );
  }, [cmdbNodes, ciSearch]);

  if (!open) return null;

  const scrollTo = (sec: "general" | "location" | "cis" | "documents") => {
    setActiveNav(sec);
    document.getElementById(`inc-wizard-sec-${sec}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // Cascade 1: Selecting Company -> updates Site, Support Group & highlights Company Users
  const handleSelectCompany = (compId: number) => {
    setSelectedCompanyId(compId);
    const compSites = compId > 0 ? orgSites.filter((s) => s.companyId === compId) : orgSites;
    if (compSites.length > 0 && !compSites.some((s) => s.id === selectedSiteId)) {
      const nextSite = compSites[0];
      setSelectedSiteId(nextSite.id);
      const nextGrp = unifiedSupportGroups.find((g) => g.siteId === nextSite.id);
      if (nextGrp) setSupportGroupId(nextGrp.id);
    }
    const compUsers = compId > 0 ? orgUsers.filter((u) => u.companyId === compId) : orgUsers;
    if (selectedUserId > 0 && compUsers.length > 0 && !compUsers.some((u) => u.id === selectedUserId)) {
      const nextUser = compUsers[0];
      setSelectedUserId(nextUser.id);
      setCustomerName(nextUser.displayName[locale] || nextUser.username);
      setCustomerEmail(nextUser.email || "");
      setCustomerPhone(nextUser.phone || "");
    }
  };

  // Cascade 2: Selecting User -> auto-fills name/email/phone AND syncs Company, Site, Support Group
  const handleSelectCustomerUser = (uidStr: string) => {
    const uid = Number(uidStr);
    if (!uid) {
      setSelectedUserId(0);
      return;
    }
    const u = orgUsers.find((x) => x.id === uid);
    if (!u) return;
    setSelectedUserId(u.id);
    setCustomerName(u.displayName[locale] || u.username);
    setCustomerEmail(u.email || "");
    setCustomerPhone(u.phone || "");
    if (u.companyId > 0) {
      setSelectedCompanyId(u.companyId);
    }
    if (u.siteId > 0) {
      setSelectedSiteId(u.siteId);
      const siteGrp = unifiedSupportGroups.find((g) => g.siteId === u.siteId);
      if (siteGrp) setSupportGroupId(siteGrp.id);
    }
  };

  // Cascade 3: Selecting Site -> syncs owning Company & matching Support Group
  const handleSelectSite = (siteId: number) => {
    setSelectedSiteId(siteId);
    const s = orgSites.find((x) => x.id === siteId);
    if (s && s.companyId > 0) {
      setSelectedCompanyId(s.companyId);
    }
    const siteGrp = unifiedSupportGroups.find((g) => g.siteId === siteId);
    if (siteGrp) {
      setSupportGroupId(siteGrp.id);
    }
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileErr(null);
    const picked = Array.from(e.target.files ?? []);
    if (pendingFiles.length + picked.length > 5) {
      setFileErr(isZh ? "单个事件单最多上传 5 个附件。" : "Maximum 5 attachments allowed.");
      return;
    }
    for (const f of picked) {
      if (f.size > 20 * 1024 * 1024) {
        setFileErr(isZh ? `文件 ${f.name} 超过 20MB 限制。` : `${f.name} exceeds 20MB limit.`);
        return;
      }
    }
    setPendingFiles((prev) => [...prev, ...picked]);
    e.target.value = "";
  };

  const showError = (msg: string) => {
    setErrMsg(msg);
    setActiveNav("general");
    bodyScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    if (!title.trim()) {
      showError(isZh ? "请填写事件摘要标题 (Summary) 后再提交。" : "Incident summary is required.");
      return;
    }

    const resolvedCustomerName =
      customerName.trim() ||
      defaultCustomerName ||
      orgUsers[0]?.displayName[locale] ||
      (isZh ? "内部报障用户" : "Internal Requester");

    const locationCompanyLabel = selectedCompany
      ? selectedCompany.name[locale] || selectedCompany.code
      : "";
    const locationSiteLabel = selectedSite
      ? `${selectedSite.regionCode} / ${selectedSite.name[locale]} (${selectedSite.timezone})`
      : "";

    setSubmitting(true);
    try {
      await onSubmit(
        {
          title: title.trim(),
          description: description.trim() || undefined,
          priority,
          primaryCiId: primaryCiId > 0 ? primaryCiId : undefined,
          assigneeUserId: assigneeUserId > 0 ? assigneeUserId : undefined,
          supportGroupId: supportGroupId > 0 ? supportGroupId : undefined,
          customerName: resolvedCustomerName,
          customerEmail: customerEmail.trim() || undefined,
          customerPhone: customerPhone.trim() || undefined,
          incidentType,
          reportedSource,
          sentiment,
          majorIncident,
          customFields: {
            companyId: selectedCompanyId || undefined,
            locationCompany: locationCompanyLabel || undefined,
            siteId: selectedSiteId || undefined,
            siteRegion: selectedSite?.regionCode || undefined,
            locationSite: locationSiteLabel || undefined,
            requesterUserId: selectedUserId || undefined,
            orgUnitName: selectedUserOrgUnit ? selectedUserOrgUnit.name[locale] : undefined,
            serviceName: serviceName.trim() || undefined,
            impact,
            urgency,
          },
          initialWorkNote: initialWorkNote.trim() || undefined,
        },
        pendingFiles,
      );
    } catch (err) {
      showError(parseReadableError(err, isZh ? "创建事件单失败，请检查填写内容或网络连接" : "Create incident failed"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
      <form
        noValidate
        onSubmit={handleSubmit}
        className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10"
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-200/80">
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isZh ? "新建事件请求单 (Create Incident)" : "Create Incident Request"}
              </h2>
              <p className="text-[11px] text-slate-500">
                {isZh
                  ? "企业、地点、人员与支持组实时取自组织库并相互联动，仅填写事件标题也可快捷提交"
                  : "Company, Site, User & Support Group dynamically linked from org database; title-only quick submit supported."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Left Anchor Nav + Right Scrollable Sections */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <nav className="hidden sm:flex w-52 shrink-0 flex-col gap-1 border-r border-slate-200 bg-slate-50/70 p-3 text-xs">
            {(
              [
                { key: "general", label: isZh ? "1. 基本信息与客户" : "1. General & Customer", icon: <FileText className="h-3.5 w-3.5" /> },
                { key: "location", label: isZh ? "2. 地点与分派信息" : "2. Location & Assign", icon: <MapPin className="h-3.5 w-3.5" /> },
                {
                  key: "cis",
                  label: isZh ? `3. 关联配置项 CI${primaryCiId ? " (1)" : ""}` : "3. Primary CI",
                  icon: <Database className="h-3.5 w-3.5" />,
                },
                {
                  key: "documents",
                  label: isZh ? `4. 附件与工作笔记 (${pendingFiles.length})` : "4. Docs & Work Note",
                  icon: <Paperclip className="h-3.5 w-3.5" />,
                },
              ] as const
            ).map((nav) => (
              <button
                key={nav.key}
                type="button"
                onClick={() => scrollTo(nav.key)}
                className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-left font-medium transition cursor-pointer ${
                  activeNav === nav.key
                    ? "bg-indigo-600 text-white shadow-xs"
                    : "text-slate-600 hover:bg-white hover:text-slate-900"
                }`}
              >
                {nav.icon}
                <span className="truncate">{nav.label}</span>
              </button>
            ))}

            <div className="mt-auto rounded-xl bg-white p-3 ring-1 ring-slate-200/80 space-y-1.5 text-[11px]">
              <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                <span>{isZh ? "SLA 优先级预览" : "Priority Preview"}</span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-md px-2 py-0.5 font-mono font-bold text-white ${
                    priority === "P1"
                      ? "bg-rose-700"
                      : priority === "P2"
                        ? "bg-orange-500"
                        : priority === "P3"
                          ? "bg-amber-400 text-slate-900"
                          : "bg-lime-600"
                  }`}
                >
                  {priority}
                </span>
                <span className="text-slate-500">
                  {priority === "P1"
                    ? "响应15m · 解决2h"
                    : priority === "P2"
                      ? "响应30m · 解决4h"
                      : priority === "P3"
                        ? "响应1h · 解决8h"
                        : "响应4h · 解决24h"}
                </span>
              </div>
              {majorIncident && (
                <div className="rounded bg-rose-50 px-2 py-1 text-[10px] font-bold text-rose-700">
                  重大故障 (Major Incident)
                </div>
              )}
            </div>
          </nav>

          {/* Right Form Body */}
          <div ref={bodyScrollRef} className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
            {errMsg && (
              <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-4 py-3 text-rose-700 ring-1 ring-rose-300 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{errMsg}</span>
              </div>
            )}

            {/* Section 1: General & Customer (Cascading Company <-> User <-> Site) */}
            <section id="inc-wizard-sec-general" className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <FileText className="h-4 w-4 text-indigo-600" />
                  <span>{isZh ? "1. 基本信息与报障客户 (General & Customer)" : "1. General & Customer"}</span>
                </h3>
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
                  <Link2 className="h-3 w-3" />
                  <span>
                    {isZh
                      ? `已连接组织库：${orgCompanies.length} 家企业 · ${orgSites.length} 个地点 · ${orgUsers.length} 位人员`
                      : `Org DB: ${orgCompanies.length} companies · ${orgSites.length} sites · ${orgUsers.length} users`}
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700 flex items-center gap-1">
                    <Building2 className="h-3 w-3 text-indigo-500" />
                    {isZh ? "客户归属企业" : "Company"}
                  </span>
                  <select
                    value={selectedCompanyId}
                    onChange={(e) => handleSelectCompany(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={0}>{isZh ? "-- 全部企业 --" : "-- All Companies --"}</option>
                    {orgCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name[locale] || c.code} ({c.companyType})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700 flex items-center gap-1">
                    <User className="h-3 w-3 text-indigo-500" />
                    {isZh ? "选择企业人员 (自动联动)" : "Enterprise User (Auto-Link)"}
                  </span>
                  <select
                    value={selectedUserId}
                    onChange={(e) => handleSelectCustomerUser(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value={0}>{isZh ? "-- 手动输入或选择组织人员 --" : "-- Pick from org users --"}</option>
                    {matchingUsers.length > 0 && (
                      <optgroup label={isZh ? `当前企业人员 (${matchingUsers.length})` : `Company Users (${matchingUsers.length})`}>
                        {matchingUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.displayName[locale] || u.username} (@{u.username})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {otherUsers.length > 0 && (
                      <optgroup label={isZh ? `其他企业人员 (${otherUsers.length} · 选中自动切换企业)` : `Other Companies (${otherUsers.length})`}>
                        {otherUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.displayName[locale] || u.username} (@{u.username})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "客户 / 报障人姓名" : "Customer Name"}</span>
                  <input
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={defaultCustomerName || (isZh ? "留空默认当前登录用户" : "Defaults to current user")}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "客户邮箱" : "Customer Email"}</span>
                  <input
                    type="text"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="user@company.com"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "联系电话" : "Customer Phone"}</span>
                  <input
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="138-0000-0000"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "客户情绪评估" : "Sentiment"}</span>
                  <select
                    value={sentiment}
                    onChange={(e) => setSentiment(e.target.value as "POSITIVE" | "NEUTRAL" | "NEGATIVE")}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="NEUTRAL">{isZh ? "中性 (NEUTRAL)" : "NEUTRAL"}</option>
                    <option value="NEGATIVE">{isZh ? "焦虑 / 负面 (NEGATIVE)" : "NEGATIVE"}</option>
                    <option value="POSITIVE">{isZh ? "积极配合 (POSITIVE)" : "POSITIVE"}</option>
                  </select>
                </label>
              </div>

              {selectedUser && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl bg-indigo-50/60 px-3 py-1.5 text-[11px] text-indigo-800 ring-1 ring-indigo-100">
                  <span className="font-semibold">{isZh ? "组织联动信息：" : "Linked Profile:"}</span>
                  <span>{selectedCompany ? selectedCompany.name[locale] : "—"}</span>
                  <span>·</span>
                  <span>{selectedUserOrgUnit ? selectedUserOrgUnit.name[locale] : isZh ? "未分配部门" : "No Dept"}</span>
                  {selectedUser.jobTitle && (
                    <>
                      <span>·</span>
                      <span>{selectedUser.jobTitle}</span>
                    </>
                  )}
                  {selectedSite && (
                    <>
                      <span>·</span>
                      <span className="font-medium text-emerald-700">
                        {selectedSite.regionCode} / {selectedSite.name[locale]}
                      </span>
                    </>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="sm:col-span-2 space-y-1">
                  <span className="font-semibold text-slate-700">
                    {isZh ? "事件摘要标题 (Summary)" : "Summary"} <span className="text-rose-500">*</span>
                  </span>
                  <input
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (errMsg) setErrMsg(null);
                    }}
                    placeholder={isZh ? "例如：上海金融专区核心数据库主节点连接池耗尽导致支付超时" : "Concise incident summary..."}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>

                <div className="flex items-end pb-1">
                  <label className="flex w-full items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/60 px-3 py-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={majorIncident}
                      onChange={(e) => {
                        setMajorIncident(e.target.checked);
                        if (e.target.checked) setPriority("P1");
                      }}
                    />
                    <span className="font-semibold text-rose-700">
                      {isZh ? "标记为重大事件 (Major Incident)" : "Major Incident"}
                    </span>
                  </label>
                </div>

                <label className="sm:col-span-3 space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "故障现象与详细描述 (Description)" : "Description"}</span>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={isZh ? "详细描述报错日志、触发时间、受影响业务范围及已尝试的初步排查操作（可留空）..." : "Detailed symptoms, logs, and impact scope (optional)..."}
                    className="w-full rounded-xl border border-slate-200 p-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
              </div>

              {/* Impact / Urgency / Priority / Classification */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "影响度 (Impact)" : "Impact"}</span>
                  <select
                    value={impact}
                    onChange={(e) => {
                      setImpact(e.target.value);
                      setPriority(computePriority(e.target.value, urgency));
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                  >
                    {IMPACT_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {isZh ? o.zh : o.value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "紧迫度 (Urgency)" : "Urgency"}</span>
                  <select
                    value={urgency}
                    onChange={(e) => {
                      setUrgency(e.target.value);
                      setPriority(computePriority(impact, e.target.value));
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                  >
                    {URGENCY_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {isZh ? o.zh : o.value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "优先级 (自动联动) *" : "Priority *"}</span>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as "P1" | "P2" | "P3" | "P4")}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-bold"
                  >
                    <option value="P1">P1 · {isZh ? "紧急 (Critical)" : "Critical"}</option>
                    <option value="P2">P2 · {isZh ? "高 (High)" : "High"}</option>
                    <option value="P3">P3 · {isZh ? "中 (Medium)" : "Medium"}</option>
                    <option value="P4">P4 · {isZh ? "低 (Low)" : "Low"}</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "事件分类" : "Incident Type"}</span>
                  <select
                    value={incidentType}
                    onChange={(e) => setIncidentType(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                  >
                    <option value="基础设施与主机故障">{isZh ? "基础设施与主机故障" : "Infrastructure Failure"}</option>
                    <option value="应用服务中断">{isZh ? "应用服务中断" : "Application Outage"}</option>
                    <option value="数据库与中间件告警">{isZh ? "数据库与中间件告警" : "Database & Middleware"}</option>
                    <option value="网络与安全异常">{isZh ? "网络与安全异常" : "Network & Security"}</option>
                    <option value="用户终端与办公报障">{isZh ? "用户终端与办公报障" : "End-User Support"}</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "上报来源" : "Source"}</span>
                  <select
                    value={reportedSource}
                    onChange={(e) => setReportedSource(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                  >
                    <option value="监控告警自动触发">{isZh ? "监控告警自动触发" : "Monitoring Alert"}</option>
                    <option value="自助服务门户">{isZh ? "自助服务门户" : "Self-Service Portal"}</option>
                    <option value="服务台热线电话">{isZh ? "服务台热线电话" : "Phone Desk"}</option>
                    <option value="企业微信 / 钉钉 ChatOps">{isZh ? "企业微信 / 钉钉 ChatOps" : "ChatOps"}</option>
                    <option value="电子邮件">{isZh ? "电子邮件" : "Email"}</option>
                  </select>
                </label>
              </div>
            </section>

            {/* Section 2: Location & Assignment (Cascading Site -> Support Group -> Assignee) */}
            <section id="inc-wizard-sec-location" className="space-y-3 rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/70">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Users className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "2. 发生地点与分派组 (Location & Assignment)" : "2. Location & Assignment"}</span>
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "发生地点 (来自组织与时区，随企业联动)" : "Site Location (Linked to Company)"}</span>
                  <select
                    value={selectedSiteId}
                    onChange={(e) => handleSelectSite(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value={0}>{isZh ? "-- 自动匹配默认地点 --" : "-- Auto Site --"}</option>
                    {matchingSites.length > 0 && (
                      <optgroup label={isZh ? `当前企业地点 (${matchingSites.length})` : `Company Sites (${matchingSites.length})`}>
                        {matchingSites.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.regionCode} / {s.name[locale]} ({s.timezone})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {otherSites.length > 0 && (
                      <optgroup label={isZh ? `其他企业地点 (${otherSites.length} · 选中自动联动企业)` : `Other Sites (${otherSites.length})`}>
                        {otherSites.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.regionCode} / {s.name[locale]} ({s.timezone})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "受影响业务服务" : "Affected Service"}</span>
                  <input
                    value={serviceName}
                    onChange={(e) => setServiceName(e.target.value)}
                    placeholder="在线支付核心服务"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "分派支持组 (按站点优先推荐)" : "Support Group (Site-Linked)"}</span>
                  <select
                    value={supportGroupId}
                    onChange={(e) => setSupportGroupId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value={0}>{isZh ? "-- 自动按区域默认分派 --" : "-- Auto Route --"}</option>
                    {matchingGroups.length > 0 && (
                      <optgroup label={isZh ? `当前站点支持组 (${matchingGroups.length})` : `Site Support Groups (${matchingGroups.length})`}>
                        {matchingGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name[locale] || g.code}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {otherGroups.length > 0 && (
                      <optgroup label={isZh ? `其他支持组 (${otherGroups.length})` : `Other Support Groups (${otherGroups.length})`}>
                        {otherGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name[locale] || g.code}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "责任处理人 (来自组织人员库)" : "Assignee (Org Users)"}</span>
                  <select
                    value={assigneeUserId}
                    onChange={(e) => setAssigneeUserId(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value={0}>{isZh ? "-- 暂不指派 (进入待分派队列) --" : "-- Unassigned --"}</option>
                    {unifiedAssignees.map((u) => (
                      <option key={u.userId} value={u.userId}>
                        {u.displayName[locale] || u.username} (@{u.username}){u.jobTitle ? ` · ${u.jobTitle}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            {/* Section 3: Primary CI Linkage */}
            <section id="inc-wizard-sec-cis" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Database className="h-4 w-4 text-indigo-600" />
                  <span>{isZh ? "3. 关联受影响配置项 (Primary CMDB CI)" : "3. Primary CMDB CI"}</span>
                </h3>
                <div className="relative w-60">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={ciSearch}
                    onChange={(e) => setCiSearch(e.target.value)}
                    placeholder={isZh ? "搜索 CI 编号、名称或类型..." : "Search CI..."}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid max-h-52 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                {filteredCIs.map((ci) => {
                  const selected = primaryCiId === ci.id;
                  return (
                    <button
                      key={ci.id}
                      type="button"
                      onClick={() => setPrimaryCiId((cur) => (cur === ci.id ? 0 : ci.id))}
                      className={`flex items-start gap-2.5 rounded-xl p-2.5 text-left transition cursor-pointer ring-1 ${
                        selected
                          ? "bg-indigo-50/70 ring-2 ring-indigo-600"
                          : "bg-white ring-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          selected ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        <CmdbClassIcon iconKey={ci.iconKey} className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono text-[11px] font-bold text-indigo-700 truncate">{ci.ciCode}</span>
                          {selected && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600" />}
                        </div>
                        <div className="truncate font-semibold text-slate-900">{ci.name[locale] || ci.ciCode}</div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {ci.classKey} · {ci.envTier} · {ci.siteRegion}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Section 4: Documents / Attachments & Initial Work Note */}
            <section id="inc-wizard-sec-documents" className="space-y-3">
              <h3 className="flex items-center gap-1.5 border-b border-slate-100 pb-2 text-sm font-bold text-slate-900">
                <MessageSquare className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "4. 附件与初始排查工作笔记 (Attachments & Work Note)" : "4. Attachments & Work Note"}</span>
              </h3>

              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-slate-600">
                    <span className="font-semibold text-slate-800">{isZh ? "故障截图 / 日志附件" : "Attachments"}</span>{" "}
                    <span className="text-[11px] text-slate-400">
                      {isZh ? "（最多 5 个文件，单个 < 20MB，支持 png/jpg/pdf/txt/log/docx/xlsx/zip）" : "(Max 5 files, <20MB each)"}
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 cursor-pointer">
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>{isZh ? "选择文件" : "Attach Files"}</span>
                    <input type="file" multiple onChange={handleFilePick} className="hidden" />
                  </label>
                </div>
                {fileErr && <div className="text-rose-600 font-medium">{fileErr}</div>}
                {pendingFiles.length > 0 && (
                  <div className="space-y-1.5">
                    {pendingFiles.map((f, idx) => (
                      <div
                        key={`${f.name}-${idx}`}
                        className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5 ring-1 ring-slate-200"
                      >
                        <span className="truncate font-medium text-slate-800">
                          {f.name} <span className="font-mono text-[10px] text-slate-400">({(f.size / 1024).toFixed(1)} KB)</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-rose-500 hover:text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "初始排查记录 / 内部备注 (可选)" : "Initial Work Note (Optional)"}</span>
                <textarea
                  rows={2}
                  value={initialWorkNote}
                  onChange={(e) => setInitialWorkNote(e.target.value)}
                  placeholder={isZh ? "可记录初步定位结论、应急临时规避方案或需协同的团队..." : "Optional initial investigation note..."}
                  className="w-full rounded-xl border border-slate-200 p-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
            </section>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-6 py-3.5 text-xs">
          <div className="text-slate-500">
            {isZh
              ? `优先级 ${priority} · ${majorIncident ? "重大事件 · " : ""}提交后自动触发事件驱动 SLA 计时`
              : `Priority ${priority} · Auto-starts event-driven SLA upon creation`}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-white px-4 py-2 font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer"
            >
              {isZh ? "取消" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (isZh ? "正在提交..." : "Creating...") : isZh ? "提交并创建事件单" : "Create Incident"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
