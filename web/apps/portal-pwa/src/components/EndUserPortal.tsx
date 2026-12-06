import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Globe,
  LayoutDashboard,
  MessageSquare,
  Search,
  Send,
  Sparkles,
  UserCircle2,
  X,
} from "lucide-react";
import { BilingualText, StatusBadge } from "@opsplatform/formless-ui";
import {
  addCatalogRequestActivity,
  fetchCatalogItems,
  fetchCatalogRequestDetail,
  fetchCatalogRequests,
  fetchCmdbTopology,
  polishCatalogField,
  submitCatalogRequest,
  type CatalogAIPolishResultDTO,
  type CatalogItemDTO,
  type CatalogQuestionSpecDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { CatalogIcon } from "./catalogIcons";
import { RichTextEditor, RichTextViewer } from "./RichTextEditor";

function isQuestionVisible(q: CatalogQuestionSpecDTO, answers: Record<string, unknown>): boolean {
  if (!q.showWhen) return true;
  const val = answers[q.showWhen.field];
  if (val === undefined || val === null) return false;
  return String(val) === String(q.showWhen.equals);
}

const HERO_SLIDES = [
  {
    zhTitle: "7×24 智能运维服务，触手可及",
    enTitle: "24/7 IT Support at Your Fingertips",
    zhSub: "一键提交软件申请、权限开通、资产借用与故障报修，全流程透明追踪",
    enSub: "Submit software, access, asset loans, and IT help requests with full real-time tracking",
    gradient: "from-[#0d2238] via-[#1c3d5e] to-[#2c4f70]",
  },
  {
    zhTitle: "自助服务目录 · 极速自动履约",
    enTitle: "Self-Service Catalog · Automated Fulfillment",
    zhSub: "系统自动匹配您的组织信息、IT 支持组与 SLA 承诺，无需反复沟通",
    enSub: "Automatically enriched with your profile, support group routing, and SLA commitment",
    gradient: "from-[#172554] via-[#1e3a8a] to-[#0f172a]",
  },
  {
    zhTitle: "随时查看您的每一笔服务请求进度",
    enTitle: "Track Every IT Request in Real Time",
    zhSub: "审批节点、处理工程师与公开回复实时同步至您的个人门户",
    enSub: "Approval milestones, assigned IT engineers, and public updates synced directly to you",
    gradient: "from-[#134e4a] via-[#115e59] to-[#0f172a]",
  },
];

export function EndUserPortal({
  isStrictEndUser,
  onExitPreview,
  onToggleLocale,
}: {
  isStrictEndUser: boolean;
  onExitPreview?: () => void;
  onToggleLocale: () => void;
}) {
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, setAuthModalOpen } = useShellStore();
  const isZh = locale === "zh-CN";

  const [portalView, setPortalView] = useState<"catalog" | "my_requests">("catalog");
  const [heroIdx, setHeroIdx] = useState(0);
  const [searchText, setSearchText] = useState("");

  // Request submission modal state
  const [activeItem, setActiveItem] = useState<CatalogItemDTO | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [selectedCiId, setSelectedCiId] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [successNo, setSuccessNo] = useState<string | null>(null);
  const [polishingKey, setPolishingKey] = useState<string | null>(null);
  const [polishResults, setPolishResults] = useState<Record<string, CatalogAIPolishResultDTO>>({});

  // My Request Detail tracker state
  const [selectedReqId, setSelectedReqId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");

  const itemsQuery = useQuery({
    queryKey: ["dwp-catalog-items", accessToken],
    queryFn: () => fetchCatalogItems(accessToken!),
    enabled: Boolean(accessToken),
  });

  const myReqsQuery = useQuery({
    queryKey: ["dwp-my-requests", accessToken],
    queryFn: () => fetchCatalogRequests(accessToken!),
    enabled: Boolean(accessToken),
  });

  const reqDetailQuery = useQuery({
    queryKey: ["dwp-request-detail", accessToken, selectedReqId],
    queryFn: () => fetchCatalogRequestDetail(accessToken!, selectedReqId!),
    enabled: Boolean(accessToken) && Boolean(selectedReqId),
  });

  const topoQuery = useQuery({
    queryKey: ["cmdb-topology", accessToken],
    queryFn: () => fetchCmdbTopology(accessToken!),
    enabled: Boolean(accessToken) && Boolean(activeItem?.questions.some((q) => q.type === "ci_picker")),
  });

  const allItems = itemsQuery.data?.data.items ?? [];
  const myRequests = useMemo(() => {
    const list = myReqsQuery.data?.data.requests ?? [];
    if (!profile) return list;
    // In End User Portal view, always show only the current user's own requests
    return list.filter((r) => r.requesterUserId === profile.userId);
  }, [myReqsQuery.data, profile]);

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (it) =>
        it.name["zh-CN"].toLowerCase().includes(q) ||
        it.name["en-US"].toLowerCase().includes(q) ||
        it.description["zh-CN"].toLowerCase().includes(q) ||
        it.description["en-US"].toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q),
    );
  }, [allItems, searchText]);

  const quickActions = filteredItems.filter((i) => i.sectionGroup === "QUICK_ACTION");
  const favoriteItems = filteredItems.filter((i) => i.sectionGroup === "FAVORITE");
  const trendingItems = filteredItems.filter((i) => i.sectionGroup === "TRENDING");
  const assetItems = filteredItems.filter((i) => i.sectionGroup === "ASSET");
  const otherItems = filteredItems.filter(
    (i) => !["QUICK_ACTION", "FAVORITE", "TRENDING", "ASSET"].includes(i.sectionGroup),
  );

  const openItemForm = (item: CatalogItemDTO) => {
    const init: Record<string, unknown> = {};
    for (const q of item.questions) {
      if (q.defaultValue !== undefined) init[q.key] = q.defaultValue;
    }
    setAnswers(init);
    setSelectedCiId(0);
    setSubmitErr(null);
    setPolishingKey(null);
    setPolishResults({});
    setActiveItem(item);
  };

  const handleAIPolishField = async (q: CatalogQuestionSpecDTO) => {
    if (!accessToken || !activeItem) return;
    if (q.type !== "richtext" && q.type !== "textarea" && q.type !== "text") return;
    setPolishingKey(q.key);
    setSubmitErr(null);
    try {
      const res = await polishCatalogField(accessToken, {
        catalogName: activeItem.name[locale] || activeItem.name["zh-CN"],
        fieldLabel: q.label[locale] || q.label["zh-CN"],
        fieldType: q.type,
        text: String(answers[q.key] ?? ""),
        locale,
      });
      setPolishResults((prev) => ({ ...prev, [q.key]: res.data.result }));
    } catch (err) {
      setSubmitErr(err instanceof Error ? err.message : "AI Polish failed");
    } finally {
      setPolishingKey(null);
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !activeItem) return;
    setSubmitting(true);
    setSubmitErr(null);
    try {
      const res = await submitCatalogRequest(accessToken, {
        catalogItemId: activeItem.id,
        primaryCiId: selectedCiId,
        answers,
      });
      setActiveItem(null);
      setSuccessNo(res.data.result.request.requestNo);
      setSelectedReqId(res.data.result.request.id);
      void queryClient.invalidateQueries({ queryKey: ["dwp-my-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["catalog-requests"] });
      void queryClient.invalidateQueries({ queryKey: ["workflow-instances"] });
      void queryClient.invalidateQueries({ queryKey: ["workflow-tasks"] });
      void queryClient.invalidateQueries({ queryKey: ["incidents-list"] });
    } catch (err) {
      setSubmitErr(err instanceof Error ? err.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendPublicReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !selectedReqId || !replyText.trim()) return;
    await addCatalogRequestActivity(accessToken, selectedReqId, "PUBLIC", replyText.trim());
    setReplyText("");
    void queryClient.invalidateQueries({ queryKey: ["dwp-request-detail"] });
  };

  const hero = HERO_SLIDES[heroIdx];
  const reqDetail = reqDetailQuery.data?.data.detail;

  const renderShelf = (titleZh: string, titleEn: string, items: CatalogItemDTO[]) => {
    if (items.length === 0) return null;
    return (
      <section className="rounded-xl bg-white p-5 shadow-xs ring-1 ring-slate-200/80 space-y-3.5">
        <h3 className="text-sm font-semibold text-slate-700">{isZh ? titleZh : titleEn}</h3>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => openItemForm(item)}
              className="group flex items-center gap-3.5 rounded-lg border border-slate-200/90 bg-white px-4 py-3.5 text-left transition hover:border-indigo-400 hover:bg-indigo-50/30 hover:shadow-xs cursor-pointer"
            >
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-[#1d4e89] ring-1 ring-slate-200/70 group-hover:bg-white group-hover:text-indigo-700">
                <CatalogIcon iconKey={item.iconKey} className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-800 group-hover:text-indigo-800 line-clamp-2 leading-snug">
                  <BilingualText value={item.name} locale={locale} />
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400 truncate">
                  <BilingualText value={item.slaHint} locale={locale} />
                </div>
              </div>
            </button>
          ))}
        </div>
      </section>
    );
  };

  return (
    <div className="min-h-screen bg-[#f2f5f8]">
      {/* BMC DWP Dark Navy Top Portal Bar (Exact Screenshot Header) */}
      <header className="sticky top-0 z-30 bg-[#0c233c] text-white shadow-md">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setPortalView("catalog");
                setSelectedReqId(null);
              }}
              className="flex items-center gap-2.5 cursor-pointer"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-sky-400/20 text-sky-300 ring-1 ring-sky-300/40">
                <Globe className="h-4 w-4" />
              </span>
              <div className="text-left">
                <div className="text-sm font-bold tracking-wide">OpsPlatform</div>
                <div className="text-[10px] text-sky-200/80">
                  {isZh ? "最终用户自助服务门户" : "Digital Workplace Self-Service"}
                </div>
              </div>
            </button>

            <nav className="hidden sm:flex items-center gap-1 ml-4 text-xs">
              <button
                type="button"
                onClick={() => {
                  setPortalView("catalog");
                  setSelectedReqId(null);
                }}
                className={`rounded-lg px-3 py-1.5 font-medium transition cursor-pointer ${
                  portalView === "catalog" ? "bg-white/15 text-white" : "text-slate-300 hover:bg-white/10"
                }`}
              >
                {isZh ? "服务目录首页" : "Service Catalog"}
              </button>
              <button
                type="button"
                onClick={() => setPortalView("my_requests")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium transition cursor-pointer ${
                  portalView === "my_requests" ? "bg-white/15 text-white" : "text-slate-300 hover:bg-white/10"
                }`}
              >
                <span>{isZh ? "我的服务请求" : "My Requests"}</span>
                <span className="rounded-full bg-sky-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {myRequests.length}
                </span>
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {!isStrictEndUser && onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400/20 px-3 py-1.5 text-xs font-semibold text-amber-200 ring-1 ring-amber-300/40 hover:bg-amber-400/30 cursor-pointer"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                <span>{isZh ? "返回 IT 运维工作台" : "Back to IT Console"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setPortalView("my_requests")}
              className="relative rounded-lg p-2 text-slate-200 hover:bg-white/10 cursor-pointer"
              title={isZh ? "我的服务请求" : "My Requests"}
            >
              <Bell className="h-4 w-4" />
              {myRequests.length > 0 && (
                <span className="absolute right-1 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-rose-500 text-[9px] font-bold">
                  {myRequests.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleLocale}
              className="rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
            >
              {isZh ? "EN" : "中文"}
            </button>

            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
            >
              <UserCircle2 className="h-4 w-4 text-sky-300" />
              <span className="max-w-[140px] truncate">
                {profile ? <BilingualText value={profile.displayName} locale={locale} /> : "Sign In"}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1260px] px-4 py-6 sm:px-6 space-y-5">
        {/* Strict End User Isolation Notice */}
        {isStrictEndUser && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sky-50 px-4 py-2 text-xs text-sky-900 ring-1 ring-sky-200">
            <span>
              {isZh
                ? "您当前以「最终用户 (REQUESTER)」身份访问自助服务门户，仅可见授权服务目录与您本人提交的服务请求。"
                : "Signed in as End User (REQUESTER): restricted to authorized Self-Service Catalog & your own requests."}
            </span>
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="font-semibold text-sky-700 underline cursor-pointer"
            >
              {isZh ? "切换为 IT 工程师 / 管理员查看后台" : "Switch to IT Engineer / Admin"}
            </button>
          </div>
        )}

        {/* Confirmation Banner after Request Submission */}
        {successNo && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 px-5 py-3.5 text-xs text-emerald-900 ring-1 ring-emerald-200">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <span className="font-bold">
                  {isZh
                    ? `您的服务请求 ${successNo} 已成功提交！`
                    : `Your service request ${successNo} has been submitted!`}
                </span>{" "}
                <span>
                  {isZh
                    ? "系统已自动为您匹配 IT 支持团队与 SLA 时效承诺，您可随时追踪处理进度。"
                    : "Your request has been automatically enriched and routed to IT Support."}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setPortalView("my_requests");
                  setSuccessNo(null);
                }}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                {isZh ? "查看我的请求进度" : "Track My Request"}
              </button>
              <button
                type="button"
                onClick={() => setSuccessNo(null)}
                className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* VIEW 1: BMC DWP SELF-SERVICE CATALOG HOME (EXACT SCREENSHOT)      */}
        {/* ================================================================= */}
        {portalView === "catalog" && (
          <div className="space-y-5">
            {/* Hero Carousel Banner */}
            <div className="space-y-2.5">
              <div
                className={`relative overflow-hidden rounded-xl bg-gradient-to-r ${hero.gradient} px-8 py-14 text-white shadow-md`}
              >
                <div className="pointer-events-none absolute inset-0 opacity-15 bg-[radial-gradient(circle_at_25%_30%,#38bdf8,transparent_45%),radial-gradient(circle_at_80%_70%,#818cf8,transparent_45%)]" />
                <button
                  type="button"
                  onClick={() => setHeroIdx((i) => (i - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)}
                  className="absolute left-4 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow hover:bg-white cursor-pointer"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  onClick={() => setHeroIdx((i) => (i + 1) % HERO_SLIDES.length)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow hover:bg-white cursor-pointer"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>

                <div className="relative mx-auto max-w-3xl text-center space-y-2">
                  <div className="inline-block rounded-lg bg-slate-950/45 px-6 py-2.5 backdrop-blur-xs">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                      {isZh ? hero.zhTitle : hero.enTitle}
                    </h1>
                  </div>
                  <p className="text-xs sm:text-sm text-sky-100/90">
                    {isZh ? hero.zhSub : hero.enSub}
                  </p>
                </div>
              </div>

              {/* Carousel Progress Bars */}
              <div className="flex items-center justify-center gap-2">
                {HERO_SLIDES.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setHeroIdx(idx)}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === heroIdx ? "w-14 bg-[#0c233c]" : "w-10 bg-slate-300 hover:bg-slate-400"
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Full-Width Search Input (Exact Screenshot Search Strip) */}
            <div className="flex items-center overflow-hidden rounded-lg border border-slate-300 bg-white shadow-2xs focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-200">
              <div className="flex flex-1 items-center px-4">
                <Search className="h-4 w-4 text-slate-400 mr-2.5 shrink-0" />
                <input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={isZh ? "搜索任何 IT 服务、软件安装、权限或故障支持..." : "Search for anything related to IT"}
                  className="w-full py-3 text-sm text-slate-800 focus:outline-none"
                />
                {searchText && (
                  <button
                    type="button"
                    onClick={() => setSearchText("")}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="border-l border-slate-200 px-4 py-3 text-slate-600">
                <ArrowRight className="h-4 w-4" />
              </div>
            </div>

            {/* 4 Quick Action Dark Slate-Blue Gradient Tiles (Exact Screenshot Row) */}
            {quickActions.length > 0 && (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {quickActions.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openItemForm(item)}
                    className="group flex items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-[#5a7696] via-[#2b4d70] to-[#0f2b48] px-5 py-4 text-left text-white shadow-sm transition hover:scale-[1.01] hover:shadow-md cursor-pointer"
                  >
                    <span className="text-sm font-semibold leading-snug">
                      <BilingualText value={item.name} locale={locale} />
                    </span>
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-sky-100 group-hover:bg-white/20">
                      <CatalogIcon iconKey={item.iconKey} className="h-6 w-6" />
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Grouped Horizontal Service Shelves */}
            {renderShelf("常用 IT 服务请求", "Favorite IT Requests", favoriteItems)}
            {renderShelf("热门趋势 IT 服务", "Top Trending IT Requests", trendingItems)}
            {renderShelf("IT 资产借用与申领", "Loan / Order IT Asset", assetItems)}
            {renderShelf("更多自助服务", "More Self-Service Offerings", otherItems)}

            {filteredItems.length === 0 && (
              <div className="rounded-xl bg-white p-12 text-center text-sm text-slate-400 ring-1 ring-slate-200">
                {isZh ? "未找到匹配的服务目录项，请尝试更换搜索关键词。" : "No matching catalog offerings found."}
              </div>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* VIEW 2: END USER "MY REQUESTS" SELF-SERVICE TRACKER               */}
        {/* ================================================================= */}
        {portalView === "my_requests" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setPortalView("catalog");
                    setSelectedReqId(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>{isZh ? "返回服务目录" : "Back to Catalog"}</span>
                </button>
                <h2 className="text-base font-bold text-slate-900">
                  {isZh ? `我的服务请求追踪 (${myRequests.length})` : `My Service Requests (${myRequests.length})`}
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
              {/* Left: End User's Own Requests List */}
              <div className="lg:col-span-5 space-y-2.5">
                {myRequests.length === 0 ? (
                  <div className="rounded-2xl bg-white p-8 text-center text-xs text-slate-400 ring-1 ring-slate-200">
                    {isZh ? "您尚未提交任何服务请求，请前往服务目录发起申请。" : "You have not submitted any requests yet."}
                  </div>
                ) : (
                  myRequests.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setSelectedReqId(r.id)}
                      className={`w-full rounded-2xl bg-white p-4 text-left transition ring-1 cursor-pointer space-y-2 ${
                        selectedReqId === r.id
                          ? "ring-2 ring-indigo-600 shadow-sm"
                          : "ring-slate-200 hover:ring-indigo-300"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <code className="font-mono text-xs font-bold text-indigo-700">{r.requestNo}</code>
                        <StatusBadge
                          tone={
                            r.state === "FULFILLED" || r.state === "CLOSED"
                              ? "ok"
                              : r.state === "REJECTED"
                                ? "error"
                                : r.state === "PENDING"
                                  ? "warn"
                                  : "info"
                          }
                        >
                          {r.state}
                        </StatusBadge>
                      </div>
                      <div className="text-sm font-bold text-slate-900 line-clamp-1">{r.title}</div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <BilingualText value={r.catalogItemName} locale={locale} />
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {r.createdAtUtc.slice(0, 10)}
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>

              {/* Right: Clean End-User Request Progress & Public Updates */}
              <div className="lg:col-span-7">
                {reqDetail ? (
                  <div className="rounded-2xl bg-white p-6 shadow-xs ring-1 ring-slate-200 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                      <div>
                        <code className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">
                          {reqDetail.request.requestNo}
                        </code>
                        <h3 className="mt-1.5 text-lg font-bold text-slate-900">{reqDetail.request.title}</h3>
                        <div className="mt-1 text-xs text-slate-500">
                          {isZh ? "受理支持组" : "Support Team"}:{" "}
                          <strong className="text-slate-800">
                            <BilingualText value={reqDetail.request.supportGroupName} locale={locale} />
                          </strong>
                          {" · "}
                          {isZh ? "处理工程师" : "Assigned Engineer"}:{" "}
                          <strong className="text-slate-800">
                            <BilingualText value={reqDetail.request.assigneeName} locale={locale} />
                          </strong>
                        </div>
                      </div>
                      <StatusBadge
                        tone={
                          reqDetail.request.state === "FULFILLED" || reqDetail.request.state === "CLOSED"
                            ? "ok"
                            : "info"
                        }
                      >
                        {reqDetail.request.state}
                      </StatusBadge>
                    </div>

                    {/* Visual 3-Step Self-Service Progress */}
                    <div className="grid grid-cols-3 gap-2 text-center text-xs">
                      {[
                        [isZh ? "1. 已提交" : "1. Submitted", true],
                        [isZh ? "2. 审批与 IT 处理中" : "2. In Fulfillment", reqDetail.request.state !== "SUBMITTED"],
                        [
                          isZh ? "3. 已完成交付" : "3. Fulfilled",
                          reqDetail.request.state === "FULFILLED" || reqDetail.request.state === "CLOSED",
                        ],
                      ].map(([lbl, done], idx) => (
                        <div
                          key={idx}
                          className={`rounded-xl py-2.5 font-semibold ${
                            done
                              ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                              : "bg-slate-50 text-slate-400 ring-1 ring-slate-200"
                          }`}
                        >
                          {lbl}
                        </div>
                      ))}
                    </div>

                    {/* Submitted Content Preview (renders Rich Text cleanly!) */}
                    <div className="rounded-xl bg-slate-50 p-4 space-y-2.5 ring-1 ring-slate-200/70">
                      <div className="text-xs font-bold text-slate-700">
                        {isZh ? "我提交的请求内容" : "Submitted Request Content"}
                      </div>
                      {Object.entries(reqDetail.request.answers ?? {}).map(([k, v]) => {
                        const str = String(v ?? "");
                        const isHtml = str.includes("<") && str.includes(">");
                        return (
                          <div key={k} className="text-xs">
                            <span className="font-mono text-[10px] text-slate-400">{k}</span>
                            {isHtml ? (
                              <RichTextViewer html={str} className="mt-1 rounded-lg bg-white p-2.5 ring-1 ring-slate-200/70" />
                            ) : (
                              <div className="mt-0.5 font-medium text-slate-800">{str}</div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {reqDetail.request.resolutionNote && (
                      <div className="rounded-xl bg-emerald-50 p-3.5 text-xs text-emerald-900 ring-1 ring-emerald-200">
                        <div className="font-bold">{isZh ? "IT 交付结论" : "Resolution Summary"}</div>
                        <div className="mt-1">{reqDetail.request.resolutionNote}</div>
                      </div>
                    )}

                    {/* Public Communication Stream with IT Support */}
                    <div className="space-y-3 border-t border-slate-100 pt-4">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                        <MessageSquare className="h-4 w-4 text-indigo-600" />
                        <span>{isZh ? "进度更新与沟通记录" : "Updates & Messages"}</span>
                      </div>
                      <form onSubmit={handleSendPublicReply} className="flex gap-2">
                        <input
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder={isZh ? "向 IT 工程师补充信息或留言..." : "Add a comment for IT support..."}
                          className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        <button
                          type="submit"
                          disabled={!replyText.trim()}
                          className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>{isZh ? "发送" : "Send"}</span>
                        </button>
                      </form>
                      <ol className="space-y-2 max-h-56 overflow-y-auto">
                        {reqDetail.activities.map((a) => (
                          <li key={a.id} className="rounded-xl bg-slate-50 p-3 text-xs ring-1 ring-slate-200/60">
                            <div className="flex justify-between text-[11px] text-slate-500">
                              <span className="font-semibold text-slate-800">{a.actorName}</span>
                              <span className="font-mono">{a.createdAtUtc.slice(0, 19).replace("T", " ")}</span>
                            </div>
                            <p className="mt-1 text-slate-700">{a.content}</p>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-white p-12 text-center text-xs text-slate-400 ring-1 ring-slate-200">
                    {isZh ? "点击左侧任意服务请求，查看实时处理进度与 IT 回复。" : "Select a request on the left to inspect its progress."}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Self-Service Request Form Modal (with Dynamic showWhen & RichTextEditor!) */}
      {activeItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitRequest}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl ring-1 ring-slate-900/10 space-y-4"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-3">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-[#0c233c] ring-1 ring-indigo-200">
                  <CatalogIcon iconKey={activeItem.iconKey} className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    <BilingualText value={activeItem.name} locale={locale} />
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    <BilingualText value={activeItem.description} locale={locale} />
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveItem(null)}
                className="rounded-xl p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {submitErr && (
              <div className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 ring-1 ring-rose-200">
                {submitErr}
              </div>
            )}

            <div className="space-y-3.5 text-xs">
              {activeItem.questions.map((q) => {
                if (!isQuestionVisible(q, answers)) return null;
                const val = answers[q.key] ?? "";
                return (
                  <div
                    key={q.key}
                    className={`rounded-2xl p-3.5 ring-1 ${
                      q.showWhen ? "bg-indigo-50/40 ring-indigo-200" : "bg-slate-50/70 ring-slate-200/70"
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        <BilingualText value={q.label} locale={locale} />
                        {q.required && <span className="text-rose-600 ml-1">*</span>}
                      </span>
                      {(q.type === "richtext" || q.type === "textarea" || q.type === "text") && (
                        <button
                          type="button"
                          disabled={polishingKey === q.key}
                          onClick={() => void handleAIPolishField(q)}
                          className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-indigo-50 to-violet-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:from-indigo-100 hover:to-violet-100 disabled:opacity-50 transition cursor-pointer"
                        >
                          <Sparkles className="h-3 w-3 text-indigo-600" />
                          <span>
                            {polishingKey === q.key
                              ? isZh
                                ? "AI 润色中..."
                                : "Polishing..."
                              : isZh
                                ? "AI 润色"
                                : "AI Polish"}
                          </span>
                        </button>
                      )}
                    </div>

                    {q.type === "richtext" ? (
                      <RichTextEditor
                        value={String(val)}
                        onChange={(html) => setAnswers((prev) => ({ ...prev, [q.key]: html }))}
                        placeholder={q.placeholder?.[locale]}
                      />
                    ) : q.type === "select" ? (
                      <select
                        required={q.required}
                        value={String(val)}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      >
                        {(q.options ?? []).map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label[locale]}
                          </option>
                        ))}
                      </select>
                    ) : q.type === "textarea" ? (
                      <textarea
                        rows={3}
                        required={q.required}
                        value={String(val)}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                        placeholder={q.placeholder?.[locale]}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    ) : q.type === "number" ? (
                      <input
                        type="number"
                        required={q.required}
                        value={String(val)}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: Number(e.target.value) }))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono"
                      />
                    ) : q.type === "boolean" ? (
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(val)}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.checked }))}
                        />
                        <span>{isZh ? "是 / 确认勾选" : "Yes / Confirm"}</span>
                      </label>
                    ) : q.type === "ci_picker" ? (
                      <select
                        value={selectedCiId}
                        onChange={(e) => {
                          const n = Number(e.target.value);
                          setSelectedCiId(n);
                          setAnswers((prev) => ({ ...prev, [q.key]: n }));
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      >
                        <option value={0}>— {isZh ? "选择关联系统/配置项" : "Select CI"} —</option>
                        {(topoQuery.data?.data.graph.nodes ?? []).map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.ciCode} · {n.name[locale]}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        required={q.required}
                        value={String(val)}
                        onChange={(e) => setAnswers((prev) => ({ ...prev, [q.key]: e.target.value }))}
                        placeholder={q.placeholder?.[locale]}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                      />
                    )}

                    {/* Inline AI Polish Preview & One-Click Apply Card */}
                    {polishResults[q.key] && (
                      <div className="mt-2.5 rounded-xl bg-gradient-to-br from-indigo-50/90 to-violet-50/80 p-3 ring-1 ring-indigo-200 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-900">
                            <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                            <span>{isZh ? "AI 润色与格式标准化建议" : "AI Polished Suggestion"}</span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setAnswers((prev) => ({ ...prev, [q.key]: polishResults[q.key].polishedText }));
                                setPolishResults((prev) => {
                                  const next = { ...prev };
                                  delete next[q.key];
                                  return next;
                                });
                              }}
                              className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                            >
                              {isZh ? "一键应用润色结果" : "Apply Polished"}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPolishResults((prev) => {
                                  const next = { ...prev };
                                  delete next[q.key];
                                  return next;
                                })
                              }
                              className="rounded-lg bg-white px-2 py-1 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"
                            >
                              {isZh ? "取消" : "Dismiss"}
                            </button>
                          </div>
                        </div>
                        <div className="text-[10px] text-indigo-700">{polishResults[q.key].changesSummary}</div>
                        <div className="rounded-lg bg-white p-2.5 ring-1 ring-indigo-100">
                          {q.type === "richtext" ? (
                            <RichTextViewer html={polishResults[q.key].polishedText} />
                          ) : (
                            <div className="whitespace-pre-wrap text-xs text-slate-800 leading-relaxed">
                              {polishResults[q.key].polishedText}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs">
              <span className="text-slate-500">
                <BilingualText value={activeItem.slaHint} locale={locale} />
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveItem(null)}
                  className="rounded-xl bg-slate-100 px-4 py-2 font-medium text-slate-700 cursor-pointer"
                >
                  {isZh ? "取消" : "Cancel"}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-[#0c233c] px-5 py-2 font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? isZh ? "正在提交..." : "Submitting..."
                    : isZh ? "提交服务请求" : "Submit Request"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
