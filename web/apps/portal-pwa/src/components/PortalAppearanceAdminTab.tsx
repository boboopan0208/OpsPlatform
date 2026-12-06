import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  ExternalLink,
  ImagePlus,
  Palette,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { FormlessCard } from "@opsplatform/formless-ui";
import {
  fetchPortalConfig,
  updateAdminPortalConfig,
  type PortalBannerSlideDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

const THEME_PRESETS = [
  {
    id: "DEEP_NAVY",
    nameZh: "深海蓝 (BMC 经典)",
    nameEn: "Deep Navy (Classic)",
    headerBg: "#0c233c",
    accent: "#2563eb",
    pageBg: "#f2f5f8",
    gradient: "from-[#0d2238] via-[#1c3d5e] to-[#2c4f70]",
  },
  {
    id: "ROYAL_INDIGO",
    nameZh: "皇家靛蓝 (现代科技)",
    nameEn: "Royal Indigo",
    headerBg: "#1e1b4b",
    accent: "#4f46e5",
    pageBg: "#eef2ff",
    gradient: "from-[#1e1b4b] via-[#3730a3] to-[#4f46e5]",
  },
  {
    id: "EMERALD_TECH",
    nameZh: "翡翠智绿 (清新运维)",
    nameEn: "Emerald Tech",
    headerBg: "#064e3b",
    accent: "#059669",
    pageBg: "#ecfdf5",
    gradient: "from-[#064e3b] via-[#047857] to-[#0f766e]",
  },
  {
    id: "SLATE_MINIMAL",
    nameZh: "极简石墨 (商务暗灰)",
    nameEn: "Slate Minimal",
    headerBg: "#18181b",
    accent: "#3f3f46",
    pageBg: "#f4f4f5",
    gradient: "from-[#18181b] via-[#27272a] to-[#3f3f46]",
  },
  {
    id: "WARM_SUNRISE",
    nameZh: "暖阳红橙 (活力品牌)",
    nameEn: "Warm Sunrise",
    headerBg: "#7c2d12",
    accent: "#ea580c",
    pageBg: "#fff7ed",
    gradient: "from-[#7c2d12] via-[#c2410c] to-[#ea580c]",
  },
];

const GRADIENT_OPTIONS = [
  { label: "深海科技蓝", value: "from-[#0d2238] via-[#1c3d5e] to-[#2c4f70]" },
  { label: "星际皇家蓝", value: "from-[#172554] via-[#1e3a8a] to-[#0f172a]" },
  { label: "青翠安全绿", value: "from-[#134e4a] via-[#115e59] to-[#0f172a]" },
  { label: "紫韵智能风", value: "from-[#3b0764] via-[#581c87] to-[#1e1b4b]" },
  { label: "暖橙品牌风", value: "from-[#7c2d12] via-[#c2410c] to-[#9a3412]" },
];

async function readAndCompressImage(file: File, maxWidth = 1440): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("读取图片失败"));
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      const img = new Image();
      img.onerror = () => resolve(dataUrl);
      img.onload = () => {
        if (img.width <= maxWidth && dataUrl.length < 700_000) {
          resolve(dataUrl);
          return;
        }
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.84));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function PortalAppearanceAdminTab() {
  const queryClient = useQueryClient();
  const { locale, accessToken } = useShellStore();
  const isZh = locale === "zh-CN";

  const cfgQuery = useQuery({
    queryKey: ["portal-runtime-config", accessToken],
    queryFn: () => fetchPortalConfig(accessToken!),
    enabled: Boolean(accessToken),
  });

  const [themePreset, setThemePreset] = useState("DEEP_NAVY");
  const [headerBgColor, setHeaderBgColor] = useState("#0c233c");
  const [accentColor, setAccentColor] = useState("#2563eb");
  const [pageBgColor, setPageBgColor] = useState("#f2f5f8");
  const [brandTitleZh, setBrandTitleZh] = useState("OpsPlatform");
  const [brandTitleEn, setBrandTitleEn] = useState("OpsPlatform");
  const [brandSubZh, setBrandSubZh] = useState("最终用户自助服务门户");
  const [brandSubEn, setBrandSubEn] = useState("Digital Workplace Self-Service");
  const [logoUrl, setLogoUrl] = useState("");
  const [searchPhZh, setSearchPhZh] = useState("搜索任何 IT 服务、软件安装、权限或故障支持...");
  const [searchPhEn, setSearchPhEn] = useState("Search for anything related to IT");
  const [slides, setSlides] = useState<PortalBannerSlideDTO[]>([]);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    const cfg = cfgQuery.data?.data.config;
    if (!cfg) return;
    setThemePreset(cfg.themePreset || "DEEP_NAVY");
    setHeaderBgColor(cfg.headerBgColor || "#0c233c");
    setAccentColor(cfg.accentColor || "#2563eb");
    setPageBgColor(cfg.pageBgColor || "#f2f5f8");
    setBrandTitleZh(cfg.brandTitle?.["zh-CN"] || "OpsPlatform");
    setBrandTitleEn(cfg.brandTitle?.["en-US"] || "OpsPlatform");
    setBrandSubZh(cfg.brandSubtitle?.["zh-CN"] || "");
    setBrandSubEn(cfg.brandSubtitle?.["en-US"] || "");
    setLogoUrl(cfg.logoUrl || "");
    setSearchPhZh(cfg.searchPlaceholder?.["zh-CN"] || "");
    setSearchPhEn(cfg.searchPlaceholder?.["en-US"] || "");
    setSlides(cfg.bannerSlides ?? []);
  }, [cfgQuery.data]);

  const applyPreset = (p: (typeof THEME_PRESETS)[number]) => {
    setThemePreset(p.id);
    setHeaderBgColor(p.headerBg);
    setAccentColor(p.accent);
    setPageBgColor(p.pageBg);
    setSlides((prev) =>
      prev.map((s, idx) => (idx === 0 && !s.imageUrl ? { ...s, gradient: p.gradient } : s)),
    );
  };

  const handleUploadBannerImage = async (idx: number, file?: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await readAndCompressImage(file, 1440);
      setSlides((prev) => prev.map((s, i) => (i === idx ? { ...s, imageUrl: dataUrl } : s)));
      setPreviewIdx(idx);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Image upload failed");
    }
  };

  const handleUploadLogo = async (file?: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await readAndCompressImage(file, 256);
      setLogoUrl(dataUrl);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Logo upload failed");
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setSaving(true);
    setBanner(null);
    try {
      await updateAdminPortalConfig(accessToken, {
        themePreset,
        headerBgColor,
        accentColor,
        pageBgColor,
        brandTitle: { "zh-CN": brandTitleZh.trim() || "OpsPlatform", "en-US": brandTitleEn.trim() || brandTitleZh.trim() || "OpsPlatform" },
        brandSubtitle: { "zh-CN": brandSubZh.trim(), "en-US": brandSubEn.trim() || brandSubZh.trim() },
        logoUrl: logoUrl.trim(),
        searchPlaceholder: { "zh-CN": searchPhZh.trim(), "en-US": searchPhEn.trim() || searchPhZh.trim() },
        bannerSlides: slides,
      });
      await queryClient.invalidateQueries({ queryKey: ["portal-runtime-config"] });
      setBanner(isZh ? "最终用户门户风格、品牌文案与横幅图片已保存并实时生效！" : "End-User Portal theme and banners saved!");
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const activePreview = slides[previewIdx] ?? slides[0];

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {banner && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {banner}
          </span>
          <a
            href="#/portal"
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-white hover:bg-emerald-700"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{isZh ? "立即打开最终用户门户查看" : "Open Portal"}</span>
          </a>
        </div>
      )}

      {/* Live WYSIWYG Preview Strip */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 shadow-xs" style={{ backgroundColor: pageBgColor }}>
        <div className="flex items-center justify-between px-5 py-3 text-white" style={{ backgroundColor: headerBgColor }}>
          <div className="flex items-center gap-2.5">
            {logoUrl ? (
              <img src={logoUrl} alt="Logo" className="h-8 w-8 rounded-full object-cover ring-1 ring-white/30" />
            ) : (
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-xs font-bold">
                {(brandTitleZh || "O").slice(0, 1)}
              </span>
            )}
            <div>
              <div className="text-sm font-bold">{isZh ? brandTitleZh : brandTitleEn}</div>
              <div className="text-[10px] opacity-80">{isZh ? brandSubZh : brandSubEn}</div>
            </div>
          </div>
          <span className="rounded-full px-3 py-1 text-[10px] font-semibold text-white" style={{ backgroundColor: accentColor }}>
            {isZh ? "实时效果预览 (Live Preview)" : "Live Preview"}
          </span>
        </div>

        {activePreview && (
          <div className="p-4">
            <div
              className={`relative overflow-hidden rounded-xl px-6 py-10 text-center text-white shadow-sm ${
                !activePreview.imageUrl ? `bg-gradient-to-r ${activePreview.gradient || "from-[#0d2238] via-[#1c3d5e] to-[#2c4f70]"}` : ""
              }`}
              style={
                activePreview.imageUrl
                  ? {
                      backgroundImage: `url(${activePreview.imageUrl})`,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                    }
                  : undefined
              }
            >
              <div
                className="pointer-events-none absolute inset-0 bg-slate-950"
                style={{ opacity: (activePreview.overlayOpacity ?? 45) / 100 }}
              />
              <div className="relative mx-auto max-w-2xl space-y-1.5">
                <div className="text-xl font-bold tracking-tight">
                  {isZh ? activePreview.title["zh-CN"] : activePreview.title["en-US"]}
                </div>
                <div className="text-xs opacity-90">
                  {isZh ? activePreview.subtitle["zh-CN"] : activePreview.subtitle["en-US"]}
                </div>
              </div>
            </div>
            {slides.length > 1 && (
              <div className="mt-2.5 flex justify-center gap-1.5">
                {slides.map((s, idx) => (
                  <button
                    key={s.id || idx}
                    type="button"
                    onClick={() => setPreviewIdx(idx)}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === previewIdx ? "w-10" : "w-6 bg-slate-300"
                    }`}
                    style={idx === previewIdx ? { backgroundColor: accentColor } : undefined}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Theme Preset & Custom Color Pickers */}
      <FormlessCard
        className="p-5 space-y-4 text-xs"
        title={isZh ? "1. 门户整体视觉风格与色彩配置" : "1. Portal Theme & Colors"}
        subtitle={isZh ? "一键切换内置企业风格，或精细微调顶栏色、强调色与页面背景色" : "Pick a preset or customize colors"}
      >
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          {THEME_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p)}
              className={`rounded-xl p-2.5 text-left transition cursor-pointer ring-1 ${
                themePreset === p.id
                  ? "ring-2 ring-indigo-600 bg-indigo-50/40"
                  : "ring-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <div className="flex items-center gap-1.5 mb-2">
                <span className="h-5 w-5 rounded-full ring-1 ring-black/10" style={{ backgroundColor: p.headerBg }} />
                <span className="h-5 w-5 rounded-full ring-1 ring-black/10" style={{ backgroundColor: p.accent }} />
                <span className="h-5 w-5 rounded-full ring-1 ring-black/10" style={{ backgroundColor: p.pageBg }} />
              </div>
              <div className="font-semibold text-slate-800 text-[11px]">{isZh ? p.nameZh : p.nameEn}</div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1">
          <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="font-medium text-slate-700">{isZh ? "顶部导航栏背景色" : "Header Color"}</span>
            <div className="flex items-center gap-2">
              <code className="font-mono text-[11px]">{headerBgColor}</code>
              <input
                type="color"
                value={headerBgColor}
                onChange={(e) => setHeaderBgColor(e.target.value)}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
              />
            </div>
          </label>
          <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="font-medium text-slate-700">{isZh ? "主题强调色 (按钮/高亮)" : "Accent Color"}</span>
            <div className="flex items-center gap-2">
              <code className="font-mono text-[11px]">{accentColor}</code>
              <input
                type="color"
                value={accentColor}
                onChange={(e) => setAccentColor(e.target.value)}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
              />
            </div>
          </label>
          <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
            <span className="font-medium text-slate-700">{isZh ? "门户底色" : "Page Background"}</span>
            <div className="flex items-center gap-2">
              <code className="font-mono text-[11px]">{pageBgColor}</code>
              <input
                type="color"
                value={pageBgColor}
                onChange={(e) => setPageBgColor(e.target.value)}
                className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent"
              />
            </div>
          </label>
        </div>
      </FormlessCard>

      {/* Brand Identity & Search Bar Text */}
      <FormlessCard
        className="p-5 space-y-3 text-xs"
        title={isZh ? "2. 品牌名称、Logo 与搜索栏文案" : "2. Brand Copy, Logo & Search Placeholder"}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-slate-600 font-medium">{isZh ? "门户品牌主标题 (中文)" : "Brand Title (ZH)"}</span>
            <input
              value={brandTitleZh}
              onChange={(e) => setBrandTitleZh(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">{isZh ? "门户品牌主标题 (English)" : "Brand Title (EN)"}</span>
            <input
              value={brandTitleEn}
              onChange={(e) => setBrandTitleEn(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">{isZh ? "门户副标题 (中文)" : "Brand Subtitle (ZH)"}</span>
            <input
              value={brandSubZh}
              onChange={(e) => setBrandSubZh(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">{isZh ? "门户副标题 (English)" : "Brand Subtitle (EN)"}</span>
            <input
              value={brandSubEn}
              onChange={(e) => setBrandSubEn(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">{isZh ? "搜索栏提示语 (中文)" : "Search Placeholder (ZH)"}</span>
            <input
              value={searchPhZh}
              onChange={(e) => setSearchPhZh(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
          </label>
          <label className="block">
            <span className="text-slate-600 font-medium">{isZh ? "搜索栏提示语 (English)" : "Search Placeholder (EN)"}</span>
            <input
              value={searchPhEn}
              onChange={(e) => setSearchPhEn(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <input
            value={logoUrl}
            onChange={(e) => setLogoUrl(e.target.value)}
            placeholder={isZh ? "可选：输入企业 Logo 图片链接，或点击右侧上传本地图片" : "Optional Logo URL or upload"}
            className="flex-1 min-w-[240px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-[11px]"
          />
          <label className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            <span>{isZh ? "上传 Logo" : "Upload Logo"}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleUploadLogo(e.target.files?.[0])}
            />
          </label>
          {logoUrl && (
            <button
              type="button"
              onClick={() => setLogoUrl("")}
              className="rounded-xl bg-rose-50 px-2.5 py-2 text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              {isZh ? "清除 Logo" : "Clear"}
            </button>
          )}
        </div>
      </FormlessCard>

      {/* Hero Banner Carousel Editor (Image Upload / URL + Text Editing) */}
      <FormlessCard
        className="p-5 space-y-3 text-xs"
        title={isZh ? `3. 门户横幅轮播图与文案编辑 (${slides.length} 张)` : `3. Hero Banner Slides (${slides.length})`}
        subtitle={isZh ? "支持替换本地横幅图片或外链图片 URL、编辑双语主/副标题与背景渐变遮罩" : "Replace banner images and edit bilingual headlines"}
      >
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              const next: PortalBannerSlideDTO = {
                id: `slide-${Date.now() % 10000}`,
                title: { "zh-CN": "新增企业 IT 横幅标题", "en-US": "New Enterprise IT Banner" },
                subtitle: { "zh-CN": "可上传专属背景图并自定义宣传文案", "en-US": "Upload a custom banner image and customize text" },
                gradient: "from-[#0d2238] via-[#1c3d5e] to-[#2c4f70]",
                overlayOpacity: 45,
              };
              setSlides((prev) => [...prev, next]);
              setPreviewIdx(slides.length);
            }}
            className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{isZh ? "新增一张横幅" : "Add Banner Slide"}</span>
          </button>
        </div>

        <div className="space-y-3">
          {slides.map((sl, idx) => (
            <div
              key={sl.id || idx}
              onClick={() => setPreviewIdx(idx)}
              className={`rounded-2xl p-4 ring-1 space-y-3 transition ${
                previewIdx === idx ? "bg-indigo-50/40 ring-indigo-300" : "bg-slate-50/80 ring-slate-200"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-slate-800">
                  <Palette className="h-4 w-4 text-indigo-600" />
                  <span>{isZh ? `横幅 #${idx + 1}` : `Banner #${idx + 1}`}</span>
                  {sl.imageUrl && (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                      {isZh ? "已配置自定义图片" : "Custom Image"}
                    </span>
                  )}
                </div>
                {slides.length > 1 && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSlides((prev) => prev.filter((_, i) => i !== idx));
                      setPreviewIdx(0);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{isZh ? "删除" : "Delete"}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="block">
                  <span className="text-slate-600">{isZh ? "横幅主标题 (中文)" : "Headline (ZH)"}</span>
                  <input
                    value={sl.title["zh-CN"]}
                    onChange={(e) =>
                      setSlides((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: { ...item.title, "zh-CN": e.target.value } } : item,
                        ),
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">{isZh ? "横幅主标题 (EN)" : "Headline (EN)"}</span>
                  <input
                    value={sl.title["en-US"]}
                    onChange={(e) =>
                      setSlides((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: { ...item.title, "en-US": e.target.value } } : item,
                        ),
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">{isZh ? "横幅副标题说明 (中文)" : "Subtitle (ZH)"}</span>
                  <input
                    value={sl.subtitle["zh-CN"]}
                    onChange={(e) =>
                      setSlides((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, subtitle: { ...item.subtitle, "zh-CN": e.target.value } } : item,
                        ),
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">{isZh ? "横幅副标题说明 (EN)" : "Subtitle (EN)"}</span>
                  <input
                    value={sl.subtitle["en-US"]}
                    onChange={(e) =>
                      setSlides((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, subtitle: { ...item.subtitle, "en-US": e.target.value } } : item,
                        ),
                      )
                    }
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12 items-end">
                <label className="sm:col-span-6 block">
                  <span className="text-slate-600">{isZh ? "横幅图片地址 (URL 或上传本地图)" : "Banner Image URL"}</span>
                  <input
                    value={sl.imageUrl ?? ""}
                    onChange={(e) =>
                      setSlides((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, imageUrl: e.target.value } : item)),
                      )
                    }
                    placeholder="https://... 或点击右侧上传本地图片"
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </label>
                <div className="sm:col-span-3 flex gap-1.5">
                  <label className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 font-semibold text-white hover:bg-slate-800 cursor-pointer">
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{isZh ? "上传图片" : "Upload"}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => void handleUploadBannerImage(idx, e.target.files?.[0])}
                    />
                  </label>
                  {sl.imageUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        setSlides((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, imageUrl: "" } : item)),
                        )
                      }
                      className="rounded-lg bg-rose-50 px-2 py-1.5 text-rose-700 hover:bg-rose-100 cursor-pointer"
                    >
                      {isZh ? "清图" : "Clear"}
                    </button>
                  )}
                </div>
                <label className="sm:col-span-3 block">
                  <span className="text-slate-600">
                    {sl.imageUrl
                      ? isZh
                        ? `深色遮罩 (${sl.overlayOpacity ?? 45}%)`
                        : `Overlay (${sl.overlayOpacity ?? 45}%)`
                      : isZh
                        ? "无图时渐变背景"
                        : "Gradient Fallback"}
                  </span>
                  {sl.imageUrl ? (
                    <input
                      type="range"
                      min={0}
                      max={85}
                      value={sl.overlayOpacity ?? 45}
                      onChange={(e) =>
                        setSlides((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, overlayOpacity: Number(e.target.value) } : item)),
                        )
                      }
                      className="mt-2 w-full"
                    />
                  ) : (
                    <select
                      value={sl.gradient || GRADIENT_OPTIONS[0].value}
                      onChange={(e) =>
                        setSlides((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, gradient: e.target.value } : item)),
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px]"
                    >
                      {GRADIENT_OPTIONS.map((g) => (
                        <option key={g.value} value={g.value}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  )}
                </label>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? (isZh ? "保存中..." : "Saving...") : isZh ? "保存门户风格与横幅配置" : "Save Portal Appearance"}</span>
          </button>
        </div>
      </FormlessCard>
    </form>
  );
}
