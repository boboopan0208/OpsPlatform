import { useEffect, useMemo, useState } from "react";
import {
  Building2,
  Check,
  Database,
  FileText,
  Layers,
  MapPin,
  Search,
  Sliders,
  Sparkles,
  X,
} from "lucide-react";
import {
  createCmdbCI,
  updateCmdbCI,
  type CMDBClassAttributeDTO,
  type CMDBClassMetaDTO,
  type CompanyDTO,
  type EnterpriseSiteDTO,
} from "@opsplatform/api-client";
import { CmdbClassIcon } from "./cmdbIcons";

function mergeClassAttributes(cls?: CMDBClassMetaDTO | null): Array<CMDBClassAttributeDTO & { isOwn: boolean }> {
  if (!cls) return [];
  const ownSet = new Set((cls.attributes ?? []).map((a) => a.name));
  const seen = new Set<string>();
  const out: Array<CMDBClassAttributeDTO & { isOwn: boolean }> = [];
  for (const attr of cls.inheritedAttributes ?? []) {
    if (seen.has(attr.name)) continue;
    seen.add(attr.name);
    out.push({ ...attr, isOwn: ownSet.has(attr.name) });
  }
  for (const attr of cls.attributes ?? []) {
    if (seen.has(attr.name)) continue;
    seen.add(attr.name);
    out.push({ ...attr, isOwn: true });
  }
  return out;
}

function suggestCiCode(classKey: string): string {
  const prefix = classKey
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 6) || "CI";
  const suffix = String(Math.floor(100 + Math.random() * 900));
  return `${prefix}-${suffix}`;
}

export function CmdbCreateCIModal({
  open,
  token,
  locale,
  classes,
  orgCompanies = [],
  orgSites = [],
  initialClassKey,
  onClose,
  onCreated,
}: {
  open: boolean;
  token: string;
  locale: "zh-CN" | "en-US";
  classes: CMDBClassMetaDTO[];
  orgCompanies?: CompanyDTO[];
  orgSites?: EnterpriseSiteDTO[];
  initialClassKey?: string;
  onClose: () => void;
  onCreated: (ciId: number, ciCode: string) => void;
}) {
  const isZh = locale === "zh-CN";
  const concreteClasses = useMemo(() => classes.filter((c) => !c.isAbstract), [classes]);

  const [activeNav, setActiveNav] = useState<"class" | "general" | "location" | "attributes">("class");
  const [classSearch, setClassSearch] = useState("");
  const [selectedClassKey, setSelectedClassKey] = useState("");
  const [ciCode, setCiCode] = useState("");
  const [nameZh, setNameZh] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [lifecycleStatus, setLifecycleStatus] = useState("ACTIVE");
  const [envTier, setEnvTier] = useState("PROD");
  const [impact, setImpact] = useState("3-Moderate/Limited");
  const [urgency, setUrgency] = useState("3-Medium");
  const [description, setDescription] = useState("");

  const [companyName, setCompanyName] = useState("");
  const [siteRegion, setSiteRegion] = useState("CN-East");
  const [siteName, setSiteName] = useState("");
  const [tagNumber, setTagNumber] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [manufacturer, setManufacturer] = useState("");

  const [attrValues, setAttrValues] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const selectedClass = useMemo(
    () => concreteClasses.find((c) => c.classKey === selectedClassKey) ?? null,
    [concreteClasses, selectedClassKey],
  );

  const dynamicAttrs = useMemo(() => mergeClassAttributes(selectedClass), [selectedClass]);

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    if (!q) return concreteClasses;
    return concreteClasses.filter((c) =>
      `${c.classKey} ${c.displayName["zh-CN"]} ${c.displayName["en-US"]} ${c.classPath} ${c.layer}`
        .toLowerCase()
        .includes(q),
    );
  }, [concreteClasses, classSearch]);

  // Reset modal when opened
  useEffect(() => {
    if (!open) return;
    setErrMsg(null);
    setClassSearch("");
    setActiveNav("class");
    const defaultCls =
      concreteClasses.find((c) => c.classKey === initialClassKey) ?? concreteClasses[0] ?? null;
    if (defaultCls) {
      setSelectedClassKey(defaultCls.classKey);
      setCiCode(suggestCiCode(defaultCls.classKey));
    } else {
      setSelectedClassKey("");
      setCiCode("");
    }
    setNameZh("");
    setNameEn("");
    setLifecycleStatus("ACTIVE");
    setEnvTier("PROD");
    setImpact("3-Moderate/Limited");
    setUrgency("3-Medium");
    setDescription("");
    setCompanyName(orgCompanies[0]?.name[locale] || orgCompanies[0]?.code || "");
    if (orgSites[0]) {
      setSiteRegion(orgSites[0].regionCode || "CN-East");
      setSiteName(`${orgSites[0].regionCode} / ${orgSites[0].name[locale]}`);
    } else {
      setSiteRegion("CN-East");
      setSiteName("CN-East / Shanghai");
    }
    setTagNumber("");
    setSerialNumber("");
    setManufacturer("");
    setAttrValues({});
  }, [open, initialClassKey]);

  const handleSelectClass = (cls: CMDBClassMetaDTO) => {
    setSelectedClassKey(cls.classKey);
    setCiCode(suggestCiCode(cls.classKey));
    setAttrValues({});
    setErrMsg(null);
  };

  if (!open) return null;

  const scrollToSection = (id: "class" | "general" | "location" | "attributes") => {
    setActiveNav(id);
    const el = document.getElementById(`cmdb-create-sec-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg(null);
    if (!selectedClass) {
      setErrMsg(isZh ? "请先选择一个配置项类别 (CI Class)。" : "Please select a CI Class first.");
      scrollToSection("class");
      return;
    }
    if (!ciCode.trim() || !nameZh.trim()) {
      setErrMsg(isZh ? "请填写 CI 编号和配置项名称。" : "CI Code and Name are required.");
      scrollToSection("general");
      return;
    }

    // Build typed customFields from dynamic class attributes
    const customFields: Record<string, unknown> = {};
    for (const attr of dynamicAttrs) {
      const raw = (attrValues[attr.name] ?? "").trim();
      if (attr.required && !raw) {
        setErrMsg(
          isZh
            ? `请填写该类必填属性：「${attr.label[locale] || attr.name}」`
            : `Required attribute missing: ${attr.label[locale] || attr.name}`,
        );
        scrollToSection("attributes");
        return;
      }
      if (!raw) continue;
      if (attr.type === "number" || attr.type === "integer") {
        const parsed = Number(raw);
        if (Number.isNaN(parsed)) {
          setErrMsg(
            isZh
              ? `属性「${attr.label[locale] || attr.name}」必须为有效数字。`
              : `Attribute ${attr.name} must be a valid number.`,
          );
          scrollToSection("attributes");
          return;
        }
        customFields[attr.name] = parsed;
      } else if (attr.type === "boolean") {
        customFields[attr.name] = raw === "true";
      } else {
        customFields[attr.name] = raw;
      }
    }

    setSubmitting(true);
    try {
      const created = await createCmdbCI(token, {
        ciCode: ciCode.trim(),
        classKey: selectedClass.classKey,
        name: {
          "zh-CN": nameZh.trim(),
          "en-US": nameEn.trim() || nameZh.trim(),
        },
        envTier,
        siteRegion,
        customFields,
      });

      const createdCi = created.data.item;
      // Persist extended profile fields & lifecycle status in one follow-up PATCH
      await updateCmdbCI(token, createdCi.id, {
        lifecycleStatus,
        envTier,
        siteRegion,
        companyName: companyName || undefined,
        siteName: siteName || undefined,
        description: description.trim() || undefined,
        impact,
        urgency,
        productCategory: selectedClass.classPath,
        tagNumber: tagNumber.trim() || undefined,
        serialNumber: serialNumber.trim() || undefined,
        manufacturer: manufacturer.trim() || undefined,
        customFields,
      });

      onCreated(createdCi.id, createdCi.ciCode);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : isZh ? "创建配置项失败" : "Failed to create CI");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
      <form
        onSubmit={handleSubmit}
        className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10"
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200/70">
              {selectedClass ? (
                <CmdbClassIcon iconKey={selectedClass.iconKey} className="h-5 w-5" />
              ) : (
                <Database className="h-5 w-5" />
              )}
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {isZh ? "新建配置项 CI（按类属性动态驱动）" : "Create Configuration Item"}
              </h2>
              <p className="text-[11px] text-slate-500">
                {selectedClass
                  ? `${isZh ? "当前所选类别：" : "Selected class: "}cmdb.core:${selectedClass.classKey} · ${
                      selectedClass.displayName[locale]
                    }（${dynamicAttrs.length} ${isZh ? "个动态属性" : "attributes"}）`
                  : isZh
                    ? "请先选择 CI 类别，系统将自动加载该类的继承属性与专属属性表单"
                    : "Select a CI class to dynamically load its inherited & own attributes"}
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

        {/* Body: Left Anchor Nav + Right Scrollable Sections */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <nav className="hidden sm:flex w-52 shrink-0 flex-col gap-1 border-r border-slate-200 bg-slate-50/70 p-3 text-xs">
            {(
              [
                { key: "class", label: isZh ? "1. 选择 CI 类别" : "1. Select CI Class", icon: <Layers className="h-3.5 w-3.5" /> },
                { key: "general", label: isZh ? "2. 基本标识信息" : "2. General Profile", icon: <FileText className="h-3.5 w-3.5" /> },
                { key: "location", label: isZh ? "3. 归属与站点" : "3. Company & Site", icon: <MapPin className="h-3.5 w-3.5" /> },
                {
                  key: "attributes",
                  label: isZh ? `4. 类动态属性 (${dynamicAttrs.length})` : `4. Class Attributes (${dynamicAttrs.length})`,
                  icon: <Sliders className="h-3.5 w-3.5" />,
                },
              ] as const
            ).map((nav) => (
              <button
                key={nav.key}
                type="button"
                onClick={() => scrollToSection(nav.key)}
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

            {selectedClass && (
              <div className="mt-auto rounded-xl bg-white p-3 ring-1 ring-slate-200/80 space-y-1.5 text-[11px]">
                <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  <span>{isZh ? "类 Schema 摘要" : "Class Summary"}</span>
                </div>
                <div className="font-mono text-[10px] text-indigo-700 break-all">{selectedClass.classPath}</div>
                <div className="text-slate-500">
                  {isZh ? "架构层：" : "Layer: "}
                  <span className="font-mono text-slate-700">{selectedClass.layer}</span>
                </div>
                <div className="text-slate-500">
                  {isZh ? "混入特性：" : "Traits: "}
                  {(selectedClass.inheritedTraits ?? []).length > 0
                    ? selectedClass.inheritedTraits.join(", ")
                    : "—"}
                </div>
              </div>
            )}
          </nav>

          {/* Right Form Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
            {errMsg && (
              <div className="rounded-xl bg-rose-50 px-4 py-2.5 text-rose-700 ring-1 ring-rose-200 font-medium">
                {errMsg}
              </div>
            )}

            {/* Section 1: Select CI Class */}
            <section id="cmdb-create-sec-class" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Layers className="h-4 w-4 text-indigo-600" />
                  <span>{isZh ? "1. 选择配置项类别（CI Class）" : "1. Select CI Class"}</span>
                  <span className="text-rose-500">*</span>
                </h3>
                <div className="relative w-56">
                  <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    value={classSearch}
                    onChange={(e) => setClassSearch(e.target.value)}
                    placeholder={isZh ? "搜索 CI 类别..." : "Search CI class..."}
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2.5 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {filteredClasses.map((cls) => {
                  const selected = cls.classKey === selectedClassKey;
                  const attrs = mergeClassAttributes(cls);
                  return (
                    <button
                      key={cls.id}
                      type="button"
                      onClick={() => handleSelectClass(cls)}
                      className={`flex items-start gap-2.5 rounded-xl p-3 text-left transition cursor-pointer ring-1 ${
                        selected
                          ? "bg-indigo-50/70 ring-2 ring-indigo-600 shadow-xs"
                          : "bg-white ring-slate-200 hover:bg-slate-50 hover:ring-indigo-300"
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          selected ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        <CmdbClassIcon iconKey={cls.iconKey} className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-bold text-slate-900">
                            {cls.displayName[locale] || cls.classKey}
                          </span>
                          {selected && <Check className="h-3.5 w-3.5 shrink-0 text-indigo-600" />}
                        </div>
                        <div className="truncate font-mono text-[10px] text-indigo-600">
                          cmdb.core:{cls.classKey}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono">{cls.layer}</span>
                          <span>
                            {attrs.length} {isZh ? "项属性" : "attrs"}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
                {filteredClasses.length === 0 && (
                  <div className="col-span-full rounded-xl bg-slate-50 p-6 text-center text-slate-400">
                    {isZh ? "未找到匹配的 CI 类别，可前往「流程与目录编排 > CMDB 管理后台」新建类。" : "No matching CI class."}
                  </div>
                )}
              </div>
            </section>

            {/* Section 2: General Profile */}
            <section id="cmdb-create-sec-general" className="space-y-3">
              <h3 className="flex items-center gap-1.5 border-b border-slate-100 pb-2 text-sm font-bold text-slate-900">
                <FileText className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "2. 基本标识信息" : "2. General Profile"}</span>
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">
                    {isZh ? "CI 唯一编号" : "CI Code"} <span className="text-rose-500">*</span>
                  </span>
                  <input
                    required
                    value={ciCode}
                    onChange={(e) => setCiCode(e.target.value)}
                    placeholder="SRV-SH-APP-01"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">
                    {isZh ? "配置项中文名称" : "Name (zh-CN)"} <span className="text-rose-500">*</span>
                  </span>
                  <input
                    required
                    value={nameZh}
                    onChange={(e) => setNameZh(e.target.value)}
                    placeholder={isZh ? "例如：上海核心交易数据库主节点" : "Chinese display name"}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "英文名称 (可选)" : "Name (en-US)"}</span>
                  <input
                    value={nameEn}
                    onChange={(e) => setNameEn(e.target.value)}
                    placeholder="Shanghai Core Payment DB Primary"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "生命周期状态" : "Lifecycle Status"}</span>
                  <select
                    value={lifecycleStatus}
                    onChange={(e) => setLifecycleStatus(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="ACTIVE">{isZh ? "ACTIVE (运行中)" : "ACTIVE"}</option>
                    <option value="IN_MAINTENANCE">{isZh ? "IN_MAINTENANCE (维护中)" : "IN_MAINTENANCE"}</option>
                    <option value="PROVISIONING">{isZh ? "PROVISIONING (交付中)" : "PROVISIONING"}</option>
                    <option value="RETIRED">{isZh ? "RETIRED (已退役)" : "RETIRED"}</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "部署环境" : "Environment Tier"}</span>
                  <select
                    value={envTier}
                    onChange={(e) => setEnvTier(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="PROD">PROD (生产)</option>
                    <option value="STAGING">STAGING (预发)</option>
                    <option value="DEV">DEV (开发测试)</option>
                    <option value="DR">DR (灾备)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "业务影响度" : "Impact"}</span>
                  <select
                    value={impact}
                    onChange={(e) => setImpact(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="1-Extensive/Widespread">1-Extensive/Widespread</option>
                    <option value="2-Significant/Large">2-Significant/Large</option>
                    <option value="3-Moderate/Limited">3-Moderate/Limited</option>
                    <option value="4-Minor/Localized">4-Minor/Localized</option>
                  </select>
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "配置项描述" : "Description"}</span>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={isZh ? "填写配置项用途、所属业务系统及关键运维说明..." : "Describe purpose and operational notes..."}
                  className="w-full rounded-xl border border-slate-200 p-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
            </section>

            {/* Section 3: Company, Site & Asset Tag */}
            <section id="cmdb-create-sec-location" className="space-y-3 rounded-2xl bg-slate-50/80 p-4 ring-1 ring-slate-200/70">
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Building2 className="h-4 w-4 text-indigo-600" />
                <span>{isZh ? "3. 归属公司、站点与实物资产标识" : "3. Company, Site & Asset Identity"}</span>
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "归属公司" : "Company"}</span>
                  <select
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="">{isZh ? "请选择公司..." : "Select company..."}</option>
                    {orgCompanies.map((c) => (
                      <option key={c.id} value={c.name[locale] || c.code}>
                        {c.name[locale] || c.code}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "所在地点 (来自组织与时区)" : "Site"}</span>
                  <select
                    value={siteName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSiteName(val);
                      const matched = orgSites.find((s) => `${s.regionCode} / ${s.name[locale]}` === val);
                      if (matched) setSiteRegion(matched.regionCode);
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    {orgSites.length === 0 && <option value="CN-East / Shanghai">CN-East / Shanghai</option>}
                    {orgSites.map((s) => {
                      const label = `${s.regionCode} / ${s.name[locale]}`;
                      return (
                        <option key={s.id} value={label}>
                          {label} ({s.timezone})
                        </option>
                      );
                    })}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "紧迫度" : "Urgency"}</span>
                  <select
                    value={urgency}
                    onChange={(e) => setUrgency(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="1-Critical">1-Critical</option>
                    <option value="2-High">2-High</option>
                    <option value="3-Medium">3-Medium</option>
                    <option value="4-Low">4-Low</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "资产标签号 (Tag)" : "Tag Number"}</span>
                  <input
                    value={tagNumber}
                    onChange={(e) => setTagNumber(e.target.value)}
                    placeholder="AST-2026-0088"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "设备序列号 (S/N)" : "Serial Number"}</span>
                  <input
                    value={serialNumber}
                    onChange={(e) => setSerialNumber(e.target.value)}
                    placeholder="SN-9910-X86"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "厂商 / 供应商" : "Manufacturer"}</span>
                  <input
                    value={manufacturer}
                    onChange={(e) => setManufacturer(e.target.value)}
                    placeholder="Huawei / Dell / Alibaba Cloud"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  />
                </label>
              </div>
            </section>

            {/* Section 4: Dynamic Class Attributes (Auto-synced from CMDB Class Manager!) */}
            <section id="cmdb-create-sec-attributes" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Sliders className="h-4 w-4 text-indigo-600" />
                  <span>
                    {isZh
                      ? `4. 「${selectedClass?.displayName[locale] ?? "未选择"}」类专属与继承属性`
                      : `4. Dynamic Attributes for ${selectedClass?.classKey ?? "Class"}`}
                  </span>
                </h3>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-medium text-indigo-700">
                  {isZh ? "随 CMDB 管理后台类定义自动更新" : "Auto-synced with CMDB Class Manager"}
                </span>
              </div>

              {dynamicAttrs.length === 0 ? (
                <div className="rounded-xl bg-slate-50 p-6 text-center text-slate-400">
                  {isZh
                    ? "当前 CI 类暂未配置额外自定义属性，您可在「流程与目录编排 > CMDB 管理后台」中随时添加属性，新建表单将自动呈现。"
                    : "No custom schema attributes defined for this class yet."}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {dynamicAttrs.map((attr) => {
                    const val = attrValues[attr.name] ?? "";
                    const displayLabel = attr.label?.[locale] || attr.label?.["zh-CN"] || attr.name;
                    return (
                      <label
                        key={attr.name}
                        className="rounded-xl border border-slate-200/80 bg-white p-3 space-y-1.5 shadow-2xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800">
                            {displayLabel}
                            {attr.required && <span className="ml-0.5 text-rose-500">*</span>}
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                              {attr.name} · {attr.type}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                attr.isOwn
                                  ? "bg-indigo-50 text-indigo-700"
                                  : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              {attr.isOwn ? (isZh ? "本类" : "Own") : isZh ? "继承" : "Inherited"}
                            </span>
                          </div>
                        </div>

                        {attr.type === "boolean" ? (
                          <select
                            required={Boolean(attr.required)}
                            value={val}
                            onChange={(e) =>
                              setAttrValues((prev) => ({ ...prev, [attr.name]: e.target.value }))
                            }
                            className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          >
                            <option value="">{isZh ? "请选择..." : "Select..."}</option>
                            <option value="true">{isZh ? "是 (true)" : "Yes (true)"}</option>
                            <option value="false">{isZh ? "否 (false)" : "No (false)"}</option>
                          </select>
                        ) : (
                          <input
                            type={
                              attr.type === "number" || attr.type === "integer"
                                ? "number"
                                : attr.type === "date"
                                  ? "date"
                                  : "text"
                            }
                            required={Boolean(attr.required)}
                            value={val}
                            onChange={(e) =>
                              setAttrValues((prev) => ({ ...prev, [attr.name]: e.target.value }))
                            }
                            placeholder={
                              isZh
                                ? `请输入 ${displayLabel} (${attr.type})`
                                : `Enter ${displayLabel} (${attr.type})`
                            }
                            className="w-full rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        )}
                      </label>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>

        {/* Sticky Modal Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-6 py-3.5 text-xs">
          <div className="text-slate-500">
            {selectedClass ? (
              <span>
                {isZh ? "将创建至类路径：" : "Target Class Path: "}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono text-indigo-700 ring-1 ring-slate-200">
                  {selectedClass.classPath}
                </code>
              </span>
            ) : (
              <span>{isZh ? "尚未选择 CI 类别" : "No class selected"}</span>
            )}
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
              disabled={submitting || !selectedClass}
              className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (isZh ? "正在保存..." : "Saving...") : isZh ? "创建配置项 CI" : "Create CI"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
