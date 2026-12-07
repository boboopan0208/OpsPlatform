import { useEffect, useMemo, useState } from "react";
import {
  Bookmark,
  Calendar,
  Check,
  Database,
  FileText,
  Globe,
  MapPin,
  MessageSquare,
  Paperclip,
  Search,
  ShieldAlert,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import type {
  ChangeCategory,
  ChangeCategoryPolicyDTO,
  ChangeTemplateDTO,
  CMDBTopologyNodeDTO,
  CompanyDTO,
  EnterpriseSiteDTO,
  EnterpriseSupportGroupDTO,
  EnterpriseUserDTO,
} from "@opsplatform/api-client";
import { SearchableUserSelect } from "./SearchableUserSelect";

interface CreateChangePayload {
  title: string;
  description?: string;
  category: ChangeCategory;
  plannedStartUtc?: string;
  plannedEndUtc?: string;
  implementationPlan?: string;
  rollbackPlan?: string;
  impact?: string;
  urgency?: string;
  priority?: string;
  changeReason?: string;
  locationCompany?: string;
  locationSite?: string;
  customerName?: string;
  serviceName?: string;
  coordinatorGroup?: string;
  templateId?: string;
  workNote?: string;
  initialCiIds?: number[];
}

export function ChangeCreateWizardModal({
  open,
  locale,
  policies,
  templates,
  cmdbNodes,
  orgCompanies = [],
  orgSites = [],
  orgSupportGroups = [],
  orgUsers = [],
  initialTemplate,
  defaultRequesterName,
  onClose,
  onSubmit,
}: {
  open: boolean;
  locale: "zh-CN" | "en-US";
  policies: ChangeCategoryPolicyDTO[];
  templates: ChangeTemplateDTO[];
  cmdbNodes: CMDBTopologyNodeDTO[];
  orgCompanies?: CompanyDTO[];
  orgSites?: EnterpriseSiteDTO[];
  orgSupportGroups?: EnterpriseSupportGroupDTO[];
  orgUsers?: EnterpriseUserDTO[];
  initialTemplate?: ChangeTemplateDTO | null;
  defaultRequesterName: string;
  onClose: () => void;
  onSubmit: (payload: CreateChangePayload, files?: File[]) => Promise<void>;
}) {
  const isZh = locale === "zh-CN";

  const [activeNav, setActiveNav] = useState("general");
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [showTemplateBrowser, setShowTemplateBrowser] = useState(false);

  // BMC Helix Create Change Request fields (exact screenshot match)
  const [locationCompany, setLocationCompany] = useState("Apex Global");
  const [customerName, setCustomerName] = useState(defaultRequesterName || "admin");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<ChangeCategory>("NORMAL");
  const [changeReason, setChangeReason] = useState("Capacity Expansion / 容量扩容");
  const [impact, setImpact] = useState("3-Moderate");
  const [urgency, setUrgency] = useState("3-Medium");
  const [priority, setPriority] = useState("P3");
  const [serviceName, setServiceName] = useState("在线支付核心服务");
  const [locationSite, setLocationSite] = useState("CN-East / Shanghai");
  const [coordinatorGroup, setCoordinatorGroup] = useState("IT Change Advisory Board");
  const [plannedStart, setPlannedStart] = useState(() => {
    const d = new Date(Date.now() + 24 * 3600 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [plannedEnd, setPlannedEnd] = useState(() => {
    const d = new Date(Date.now() + 26 * 3600 * 1000);
    return d.toISOString().slice(0, 16);
  });
  const [implementationPlan, setImplementationPlan] = useState("");
  const [rollbackPlan, setRollbackPlan] = useState("");
  const [workNote, setWorkNote] = useState("");

  // Multi-CI selection state!
  const [selectedCiIds, setSelectedCiIds] = useState<number[]>([]);
  const [ciSearch, setCiSearch] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const applyTemplate = (tpl: ChangeTemplateDTO) => {
    setSelectedTemplateId(tpl.id);
    setCategory(tpl.category);
    setTitle(tpl.summaryTemplate || tpl.name);
    setDescription(tpl.descriptionTemplate || tpl.description);
    setImpact(tpl.impact || "3-Moderate");
    setUrgency(tpl.urgency || "3-Medium");
    setPriority(tpl.priority || "P3");
    setChangeReason(tpl.changeReason || "");
    setLocationCompany(tpl.locationCompany || "Apex Global");
    setLocationSite(tpl.locationSite || "CN-East / Shanghai");
    setServiceName(tpl.serviceName || "");
    setCoordinatorGroup(tpl.coordinatorGroup || "IT Change Advisory Board");
    setImplementationPlan(tpl.implementationPlan || "");
    setRollbackPlan(tpl.rollbackPlan || "");
    setSelectedCiIds(tpl.defaultCiIds ?? []);
    setShowTemplateBrowser(false);
  };

  useEffect(() => {
    if (open && initialTemplate) {
      applyTemplate(initialTemplate);
    } else if (open && !initialTemplate) {
      setSelectedTemplateId("");
      setCustomerName(defaultRequesterName || "admin");
      setPendingFiles([]);
      setFileErr(null);
      if (orgCompanies.length > 0 && !orgCompanies.some((c) => c.name[locale] === locationCompany)) {
        setLocationCompany(orgCompanies[0].name[locale] || orgCompanies[0].code);
      }
      if (orgSites.length > 0 && !orgSites.some((s) => `${s.regionCode} / ${s.name[locale]}` === locationSite)) {
        setLocationSite(`${orgSites[0].regionCode} / ${orgSites[0].name[locale]} (${orgSites[0].timezone})`);
      }
      if (orgSupportGroups.length > 0 && !orgSupportGroups.some((g) => g.name[locale] === coordinatorGroup)) {
        setCoordinatorGroup(orgSupportGroups[0].name[locale] || orgSupportGroups[0].code);
      }
    }
  }, [open, initialTemplate, defaultRequesterName, orgCompanies.length, orgSites.length, orgSupportGroups.length]);

  const filteredCIs = useMemo(() => {
    const q = ciSearch.trim().toLowerCase();
    if (!q) return cmdbNodes;
    return cmdbNodes.filter(
      (n) =>
        n.ciCode.toLowerCase().includes(q) ||
        n.name["zh-CN"].toLowerCase().includes(q) ||
        n.name["en-US"].toLowerCase().includes(q) ||
        n.layer.toLowerCase().includes(q),
    );
  }, [cmdbNodes, ciSearch]);

  const personalTpls = templates.filter((t) => t.scope === "PERSONAL");
  const publicTpls = templates.filter((t) => t.scope === "PUBLIC");
  const boundPolicy = policies.find((p) => p.category === category);

  if (!open) return null;

  const toggleCI = (id: number) => {
    setSelectedCiIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const scrollTo = (secId: string) => {
    setActiveNav(secId);
    document.getElementById(`chg-sec-${secId}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSubmitting(true);
    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim(),
        category,
        plannedStartUtc: plannedStart ? new Date(plannedStart).toISOString() : undefined,
        plannedEndUtc: plannedEnd ? new Date(plannedEnd).toISOString() : undefined,
        implementationPlan: implementationPlan.trim() || "按标准实施步骤执行",
        rollbackPlan: rollbackPlan.trim() || "触发回退预案并作废 CMDB 暂存属性",
        impact,
        urgency,
        priority,
        changeReason,
        locationCompany,
        locationSite,
        customerName,
        serviceName,
        coordinatorGroup,
        templateId: selectedTemplateId || undefined,
        workNote: workNote.trim() || undefined,
        initialCiIds: selectedCiIds,
      }, pendingFiles);
    } finally {
      setSubmitting(false);
    }
  };

  const sections = [
    { id: "general", label: isZh ? "基本信息 (General)" : "General", icon: <FileText className="h-3.5 w-3.5" /> },
    { id: "location", label: isZh ? "变更地点 (Location)" : "Change location", icon: <MapPin className="h-3.5 w-3.5" /> },
    { id: "assignment", label: isZh ? "指派与审批 (Assignment)" : "Assignment", icon: <Users className="h-3.5 w-3.5" /> },
    {
      id: "cis",
      label: isZh ? `关联 CI 多选 (${selectedCiIds.length})` : `CIs (${selectedCiIds.length})`,
      icon: <Database className="h-3.5 w-3.5" />,
    },
    { id: "dates", label: isZh ? "变更时间窗 (Dates)" : "Dates", icon: <Calendar className="h-3.5 w-3.5" /> },
    { id: "risks", label: isZh ? "实施与回退预案 (Plans)" : "Plans & Risks", icon: <ShieldAlert className="h-3.5 w-3.5" /> },
    { id: "documents", label: isZh ? `流程附件 (${pendingFiles.length}/5)` : `Documents (${pendingFiles.length}/5)`, icon: <Paperclip className="h-3.5 w-3.5" /> },
    { id: "worknote", label: isZh ? "工作备注 (Work note)" : "Work note", icon: <MessageSquare className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/15"
      >
        {/* Top Modal Header (BMC Helix Style) */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-white">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-bold text-slate-900">
              {isZh ? "新建变更请求 (Create Change Request)" : "Create Change Request"}
            </h2>
            {boundPolicy && (
              <span className="rounded-lg bg-indigo-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200">
                {isZh ? "绑定审批流：" : "Workflow:"} {boundPolicy.workflowKey}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Main Split Body: Left Anchor Rail + Right Scrollable Sections */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Left Navigation Rail (Matches Screenshot) */}
          <aside className="hidden md:flex w-56 shrink-0 flex-col border-r border-slate-200 bg-slate-50/80 p-3 space-y-1">
            {sections.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => scrollTo(sec.id)}
                className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition cursor-pointer ${
                  activeNav === sec.id
                    ? "bg-white text-indigo-700 font-bold shadow-2xs ring-1 ring-indigo-200"
                    : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
                }`}
              >
                {sec.icon}
                <span className="truncate">{sec.label}</span>
              </button>
            ))}
          </aside>

          {/* Right Form Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
            {/* SECTION 1: GENERAL + SELECT TEMPLATE */}
            <section id="chg-sec-general" className="space-y-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2 text-sm font-bold text-slate-800">
                <FileText className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "基本信息 (General)" : "General"}</span>
              </div>

              {/* Select Template Strip (Personal + Public) */}
              <div className="rounded-xl bg-indigo-50/60 p-3.5 ring-1 ring-indigo-200/80 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-bold text-indigo-900">
                    <Bookmark className="h-3.5 w-3.5 text-indigo-600" />
                    <span>{isZh ? "套用变更模板 (个人模板 / 公共模板)" : "Select Change Template"}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowTemplateBrowser((v) => !v)}
                    className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                  >
                    {showTemplateBrowser ? (isZh ? "收起模板库" : "Hide Templates") : isZh ? `浏览模板库 (${templates.length})` : `Browse (${templates.length})`}
                  </button>
                </div>

                <select
                  value={selectedTemplateId}
                  onChange={(e) => {
                    const tpl = templates.find((t) => t.id === e.target.value);
                    if (tpl) applyTemplate(tpl);
                    else setSelectedTemplateId("");
                  }}
                  className="w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs"
                >
                  <option value="">— {isZh ? "不使用模板（从空白表单填写）" : "No template (blank change)"} —</option>
                  {personalTpls.length > 0 && (
                    <optgroup label={isZh ? "★ 我的个人模板 (Personal)" : "My Personal Templates"}>
                      {personalTpls.map((t) => (
                        <option key={t.id} value={t.id}>
                          [个人] {t.name} ({t.category} · {(t.defaultCiIds ?? []).length} CIs)
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {publicTpls.length > 0 && (
                    <optgroup label={isZh ? "🌐 平台公共模板 (Public)" : "Public Templates"}>
                      {publicTpls.map((t) => (
                        <option key={t.id} value={t.id}>
                          [公共] {t.name} ({t.category} · {(t.defaultCiIds ?? []).length} CIs)
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>

                {showTemplateBrowser && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1">
                    {templates.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => applyTemplate(t)}
                        className="rounded-xl bg-white p-3 text-left ring-1 ring-slate-200 hover:ring-indigo-400 transition cursor-pointer space-y-1"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-bold text-slate-900 truncate">{t.name}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[9px] font-bold shrink-0 ${
                              t.scope === "PERSONAL" ? "bg-amber-100 text-amber-800" : "bg-sky-100 text-sky-800"
                            }`}
                          >
                            {t.scope === "PERSONAL" ? (isZh ? "个人" : "Personal") : isZh ? "公共" : "Public"}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 line-clamp-2">{t.description}</div>
                        <div className="text-[10px] font-mono text-indigo-600">
                          {t.category} · 预关联 {(t.defaultCiIds ?? []).length} 条 CI
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="font-semibold text-slate-700">{isZh ? "变更归属公司 (Company)" : "Location Company"}</span>
                  {orgCompanies.length > 0 ? (
                    <select
                      value={locationCompany}
                      onChange={(e) => setLocationCompany(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                    >
                      {!orgCompanies.some((c) => (c.name[locale] || c.code) === locationCompany) && locationCompany && (
                        <option value={locationCompany}>{locationCompany}</option>
                      )}
                      {orgCompanies.map((c) => {
                        const label = c.name[locale] || c.code;
                        return (
                          <option key={c.id} value={label}>
                            {label} ({c.code})
                          </option>
                        );
                      })}
                    </select>
                  ) : (
                    <input
                      value={locationCompany}
                      onChange={(e) => setLocationCompany(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                    />
                  )}
                </label>
                <div className="block">
                  <span className="font-semibold text-slate-700">
                    {isZh ? "客户 / 需求发起人 (支持搜索)" : "Customer / Requester (Searchable)"}
                  </span>
                  <div className="mt-1">
                    <SearchableUserSelect
                      users={orgUsers.map((u) => ({
                        id: u.id,
                        name: u.displayName[locale] || u.username,
                        username: u.username,
                        email: u.email,
                        phone: u.phone,
                        subtitle: u.jobTitle,
                      }))}
                      selectedId={orgUsers.find((u) => (u.displayName[locale] || u.username) === customerName || u.username === customerName)?.id ?? 0}
                      selectedText={customerName}
                      allowFreeText
                      placeholder={isZh ? "搜索选择客户 / 发起人，或输入自定义姓名..." : "Search requester or type name..."}
                      onSelectUser={(u) => {
                        if (u) setCustomerName(u.name);
                        else setCustomerName("");
                      }}
                      onFreeTextChange={(txt) => setCustomerName(txt)}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                <div className="sm:col-span-8 space-y-3">
                  <label className="block">
                    <span className="font-semibold text-slate-700">
                      {isZh ? "变更摘要 (Summary)" : "Summary"} <span className="text-rose-600">*</span>
                    </span>
                    <input
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={isZh ? "简明描述变更目标，例如：核心数据库扩容至 128G 内存" : "Summary"}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                    />
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">{isZh ? "详细说明 (Description)" : "Description"}</span>
                    <textarea
                      rows={4}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={isZh ? "填写变更业务背景、范围及验证标准..." : "Description"}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-3"
                    />
                  </label>
                </div>

                <div className="sm:col-span-4 space-y-3">
                  <label className="block">
                    <span className="font-semibold text-slate-700">{isZh ? "影响度 (Impact)" : "Impact"}</span>
                    <select
                      value={impact}
                      onChange={(e) => setImpact(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                    >
                      <option value="1-Extensive/Widespread">1-Extensive/Widespread (全局影响)</option>
                      <option value="2-Significant/Large">2-Significant/Large (较大影响)</option>
                      <option value="3-Moderate">3-Moderate (中等影响)</option>
                      <option value="4-Minor/Localized">4-Minor/Localized (局部轻微)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">{isZh ? "紧急度 (Urgency)" : "Urgency"}</span>
                    <select
                      value={urgency}
                      onChange={(e) => setUrgency(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                    >
                      <option value="1-Critical">1-Critical (特急)</option>
                      <option value="2-High">2-High (高)</option>
                      <option value="3-Medium">3-Medium (中)</option>
                      <option value="4-Low">4-Low (低)</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="font-semibold text-slate-700">{isZh ? "优先级 (Priority)" : "Priority"}</span>
                    <select
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                    >
                      <option value="P1">P1 - Critical</option>
                      <option value="P2">P2 - High</option>
                      <option value="P3">P3 - Medium</option>
                      <option value="P4">P4 - Low</option>
                    </select>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="block">
                  <span className="font-semibold text-slate-700">
                    {isZh ? "变更分类 (Change Class)" : "Change Class"} <span className="text-rose-600">*</span>
                  </span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ChangeCategory)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 font-semibold"
                  >
                    <option value="NORMAL">{isZh ? "常规变更 (Normal)" : "Normal"}</option>
                    <option value="STANDARD">{isZh ? "标准变更 (Standard)" : "Standard"}</option>
                    <option value="EMERGENCY">{isZh ? "紧急变更 (Emergency)" : "Emergency"}</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">{isZh ? "变更原因 (Change Reason)" : "Change Reason"}</span>
                  <select
                    value={changeReason}
                    onChange={(e) => setChangeReason(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2"
                  >
                    <option value="Capacity Expansion / 容量扩容">Capacity Expansion / 容量扩容</option>
                    <option value="Security Patch / 合规基线加固">Security Patch / 合规基线加固</option>
                    <option value="Emergency Incident Fix / 故障应急止血">Emergency Incident Fix / 故障应急止血</option>
                    <option value="New Feature Release / 新版本发布">New Feature Release / 新版本发布</option>
                    <option value="Hardware Maintenance / 硬件维保">Hardware Maintenance / 硬件维保</option>
                  </select>
                </label>
                <label className="block">
                  <span className="font-semibold text-slate-700">{isZh ? "关联业务服务 (Service)" : "Service"}</span>
                  <input
                    value={serviceName}
                    onChange={(e) => setServiceName(e.target.value)}
                    placeholder={isZh ? "例如：在线支付核心服务" : "Business Service"}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                  />
                </label>
              </div>
            </section>

            {/* SECTION 2: CHANGE LOCATION */}
            <section id="chg-sec-location" className="rounded-xl bg-slate-50/90 p-4 ring-1 ring-slate-200/70 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <MapPin className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "变更地点 (Change location)" : "Change location"}</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-slate-600">{isZh ? "区域与站点（来自组织与时区配置）" : "Region / Site (from Org & Timezone)"}</span>
                  {orgSites.length > 0 ? (
                    <select
                      value={locationSite}
                      onChange={(e) => setLocationSite(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-medium"
                    >
                      {!orgSites.some((s) => `${s.regionCode} / ${s.name[locale]} (${s.timezone})` === locationSite) && locationSite && (
                        <option value={locationSite}>{locationSite}</option>
                      )}
                      {orgSites.map((s) => {
                        const val = `${s.regionCode} / ${s.name[locale]} (${s.timezone})`;
                        return (
                          <option key={s.id} value={val}>
                            {s.name[locale]} · {s.regionCode}{s.siteGroup ? ` / ${s.siteGroup}` : ""} ({s.timezone})
                          </option>
                        );
                      })}
                    </select>
                  ) : (
                    <input
                      value={locationSite}
                      onChange={(e) => setLocationSite(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                    />
                  )}
                </label>
                <div className="flex items-end text-[11px] text-slate-500 pb-2">
                  <Globe className="h-3.5 w-3.5 mr-1 text-indigo-500" />
                  <span>{isZh ? "计划时间窗将自动按 UTC 存储并与站点工作日历联动校验" : "Window stored in UTC"}</span>
                </div>
              </div>
            </section>

            {/* SECTION 3: ASSIGNMENT */}
            <section id="chg-sec-assignment" className="space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2 text-sm font-bold text-slate-800">
                <Users className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "指派与变更协调组 (Assignment)" : "Assignment"}</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-slate-600">{isZh ? "变更协调支持组 (Coordinator Group)" : "Coordinator Group"}</span>
                  {orgSupportGroups.length > 0 ? (
                    <select
                      value={coordinatorGroup}
                      onChange={(e) => setCoordinatorGroup(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                    >
                      {!orgSupportGroups.some((g) => (g.name[locale] || g.code) === coordinatorGroup) && coordinatorGroup && (
                        <option value={coordinatorGroup}>{coordinatorGroup}</option>
                      )}
                      {orgSupportGroups.map((g) => {
                        const label = g.name[locale] || g.code;
                        return (
                          <option key={g.id} value={label}>
                            {label} ({g.code})
                          </option>
                        );
                      })}
                    </select>
                  ) : (
                    <input
                      value={coordinatorGroup}
                      onChange={(e) => setCoordinatorGroup(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2"
                    />
                  )}
                </label>
                <div className="rounded-lg bg-slate-50 p-2.5 ring-1 ring-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
                  <User className="h-4 w-4 text-indigo-600 shrink-0" />
                  <span>
                    {isZh
                      ? `流程引擎将根据「${category}」分类自动绑定审批流 ${boundPolicy?.workflowKey ?? "-"}`
                      : `Workflow ${boundPolicy?.workflowKey ?? "-"} bound by ${category}`}
                  </span>
                </div>
              </div>
            </section>

            {/* SECTION 4: MULTI-CI PICKER (SELECT MULTIPLE CIs AT ONCE!) */}
            <section id="chg-sec-cis" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                  <Database className="h-4 w-4 text-indigo-600" />
                  <span>{isZh ? `关联配置项 CIs（支持勾选多条，已选 ${selectedCiIds.length} 条）` : `Associated CIs (${selectedCiIds.length})`}</span>
                </div>
                <div className="relative w-64">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={ciSearch}
                    onChange={(e) => setCiSearch(e.target.value)}
                    placeholder={isZh ? "搜索 CI 编码或名称..." : "Search CIs..."}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-7 pr-2.5 py-1.5 text-xs focus:bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 max-h-56 overflow-y-auto pr-1">
                {filteredCIs.map((n) => {
                  const checked = selectedCiIds.includes(n.id);
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => toggleCI(n.id)}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left transition ring-1 cursor-pointer ${
                        checked
                          ? "bg-indigo-50 ring-2 ring-indigo-600 text-indigo-950"
                          : "bg-slate-50/80 ring-slate-200 hover:bg-white text-slate-800"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <code className="font-mono text-[11px] font-bold text-indigo-700">{n.ciCode}</code>
                          <span className="rounded bg-white px-1.5 py-0.5 text-[9px] text-slate-500 ring-1 ring-slate-200">
                            {n.envTier}
                          </span>
                        </div>
                        <div className="truncate text-[11px] font-medium">{n.name[locale]}</div>
                      </div>
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-md border ${
                          checked ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-300 bg-white"
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-amber-700">
                {isZh
                  ? "🔒 勾选的所有 CI 将写入变更暂存表 (chg_ci_attr_staging)，创建后可在详情页逐条编辑属性，变更成功关闭后再原子写回生产 CMDB。"
                  : "All selected CIs are staged safely in chg_ci_attr_staging until Change closes."}
              </p>
            </section>

            {/* SECTION 5: DATES */}
            <section id="chg-sec-dates" className="space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2 text-sm font-bold text-slate-800">
                <Calendar className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "计划变更时间窗 (Dates)" : "Scheduled Dates"}</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-slate-600">{isZh ? "计划开始时间" : "Planned Start"}</span>
                  <input
                    type="datetime-local"
                    value={plannedStart}
                    onChange={(e) => setPlannedStart(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">{isZh ? "计划结束时间" : "Planned End"}</span>
                  <input
                    type="datetime-local"
                    value={plannedEnd}
                    onChange={(e) => setPlannedEnd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono"
                  />
                </label>
              </div>
            </section>

            {/* SECTION 6: IMPLEMENTATION & ROLLBACK PLANS */}
            <section id="chg-sec-risks" className="space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2 text-sm font-bold text-slate-800">
                <ShieldAlert className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "实施步骤与回退预案 (Plans & Risks)" : "Plans & Risks"}</span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-slate-600">{isZh ? "实施计划 (Implementation Plan)" : "Implementation Plan"}</span>
                  <textarea
                    rows={3}
                    value={implementationPlan}
                    onChange={(e) => setImplementationPlan(e.target.value)}
                    placeholder={isZh ? "1. 备份快照\n2. 分批变更\n3. 健康检查" : "Step-by-step plan"}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">{isZh ? "回退预案 (Backout / Rollback Plan)" : "Rollback Plan"}</span>
                  <textarea
                    rows={3}
                    value={rollbackPlan}
                    onChange={(e) => setRollbackPlan(e.target.value)}
                    placeholder={isZh ? "异常触发条件与回滚恢复步骤..." : "Rollback steps"}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2.5"
                  />
                </label>
              </div>
            </section>

            {/* SECTION 7: DOCUMENTS / ATTACHMENTS (MAX 5, <20MB) */}
            <section id="chg-sec-documents" className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 text-sm font-bold text-slate-800">
                <span className="inline-flex items-center gap-2">
                  <Paperclip className="h-4 w-4 text-indigo-600" />
                  <span>{isZh ? `变更方案附件 (${pendingFiles.length} / 5)` : `Documents (${pendingFiles.length} / 5)`}</span>
                </span>
                <label className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer">
                  <span>{isZh ? "选择文件 (< 20MB)" : "Choose Files (< 20MB)"}</span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv,.log,.json,.yaml,.yml,.xml,.png,.jpg,.jpeg,.gif,.webp,.svg,.zip,.tar,.gz"
                    className="hidden"
                    onChange={(e) => {
                      const list = Array.from(e.target.files ?? []);
                      setFileErr(null);
                      if (pendingFiles.length + list.length > 5) {
                        setFileErr(isZh ? "最多上传 5 个附件" : "Max 5 files");
                        return;
                      }
                      const tooBig = list.find((f) => f.size >= 20 * 1024 * 1024);
                      if (tooBig) {
                        setFileErr(isZh ? `文件 ${tooBig.name} 超过 20MB 限制` : `${tooBig.name} exceeds 20MB`);
                        return;
                      }
                      setPendingFiles((prev) => [...prev, ...list]);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
              {fileErr && <div className="rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700">{fileErr}</div>}
              {pendingFiles.length > 0 && (
                <div className="space-y-1.5">
                  {pendingFiles.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 ring-1 ring-slate-200">
                      <span className="truncate font-medium text-slate-700">
                        {f.name} <span className="text-slate-400">({(f.size / 1024).toFixed(1)} KB)</span>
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
            </section>

            {/* SECTION 8: WORK NOTE */}
            <section id="chg-sec-worknote" className="space-y-2 pb-4">
              <div className="flex items-center gap-2 border-b border-slate-100 pb-2 text-sm font-bold text-slate-800">
                <MessageSquare className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "初始工作备注 (Work note)" : "Initial Work Note"}</span>
              </div>
              <textarea
                rows={2}
                value={workNote}
                onChange={(e) => setWorkNote(e.target.value)}
                placeholder={isZh ? "可选：补充给 CAB 评审员或实施工程师的备注..." : "Optional work note..."}
                className="w-full rounded-lg border border-slate-200 bg-white p-2.5"
              />
            </section>
          </div>
        </div>

        {/* Sticky Bottom Footer Bar (Exact BMC Helix Cancel / Save) */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3 text-xs">
          <span className="text-slate-500">
            {isZh
              ? `已选 ${selectedCiIds.length} 条 CI · 类别 ${category} · 流程 ${boundPolicy?.workflowKey ?? "-"}`
              : `${selectedCiIds.length} CIs selected · ${category}`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
            >
              {isZh ? "取消 (Cancel)" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-5 py-2 font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (isZh ? "保存中..." : "Saving...") : isZh ? "保存变更单 (Save)" : "Save"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
