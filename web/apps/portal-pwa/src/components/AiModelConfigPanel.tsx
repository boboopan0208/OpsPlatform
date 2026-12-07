import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CheckCircle2,
  Cloud,
  Cpu,
  Edit3,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Star,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import { FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createAIModel,
  deleteAIModel,
  fetchAIModels,
  testAIModel,
  updateAIModel,
  type AIModelConfigDTO,
  type UpsertAIModelConfigInput,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

interface ModelPreset {
  key: string;
  label: string;
  badge: string;
  deploymentType: "PUBLIC" | "LOCAL";
  provider: string;
  modelId: string;
  tier: "FAST" | "REASONING" | "CODING";
  baseUrl: string;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  inputPricePer1k: number;
  outputPricePer1k: number;
  currency: "CNY" | "USD";
  description: string;
}

const MAINSTREAM_PRESETS: ModelPreset[] = [
  // 公网云端主流模型
  {
    key: "deepseek-v3",
    label: "DeepSeek-V3",
    badge: "公网 · 推荐",
    deploymentType: "PUBLIC",
    provider: "DEEPSEEK",
    modelId: "deepseek-chat",
    tier: "REASONING",
    baseUrl: "https://api.deepseek.com/v1",
    maxTokens: 8192,
    temperature: 0.2,
    timeoutMs: 45000,
    inputPricePer1k: 0.002,
    outputPricePer1k: 0.008,
    currency: "CNY",
    description: "DeepSeek 官方公网 API，兼顾强推理与高性价比。",
  },
  {
    key: "deepseek-r1",
    label: "DeepSeek-R1 深度推理",
    badge: "公网 · 深度推理",
    deploymentType: "PUBLIC",
    provider: "DEEPSEEK",
    modelId: "deepseek-reasoner",
    tier: "REASONING",
    baseUrl: "https://api.deepseek.com/v1",
    maxTokens: 8192,
    temperature: 0.1,
    timeoutMs: 60000,
    inputPricePer1k: 0.004,
    outputPricePer1k: 0.016,
    currency: "CNY",
    description: "深度思维链推理模型，适用于复杂拓扑根因分析（RCA）。",
  },
  {
    key: "qwen-plus",
    label: "通义千问 Qwen-Plus",
    badge: "公网 · 阿里云百炼",
    deploymentType: "PUBLIC",
    provider: "QWEN",
    modelId: "qwen-plus",
    tier: "FAST",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    maxTokens: 8192,
    temperature: 0.2,
    timeoutMs: 30000,
    inputPricePer1k: 0.0008,
    outputPricePer1k: 0.002,
    currency: "CNY",
    description: "阿里云百炼 OpenAI 兼容接口，中文运维工单摘要与润色响应极快。",
  },
  {
    key: "qwen-max",
    label: "通义千问 Qwen-Max",
    badge: "公网 · 旗舰",
    deploymentType: "PUBLIC",
    provider: "QWEN",
    modelId: "qwen-max",
    tier: "REASONING",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    maxTokens: 8192,
    temperature: 0.2,
    timeoutMs: 45000,
    inputPricePer1k: 0.0024,
    outputPricePer1k: 0.0096,
    currency: "CNY",
    description: "通义千问旗舰大模型，适合变更风险评估与复杂规则编排。",
  },
  {
    key: "openai-gpt4o",
    label: "OpenAI GPT-4o",
    badge: "公网 · OpenAI",
    deploymentType: "PUBLIC",
    provider: "OPENAI",
    modelId: "gpt-4o",
    tier: "REASONING",
    baseUrl: "https://api.openai.com/v1",
    maxTokens: 8192,
    temperature: 0.2,
    timeoutMs: 45000,
    inputPricePer1k: 0.018,
    outputPricePer1k: 0.072,
    currency: "CNY",
    description: "OpenAI 旗舰多模态模型（支持自定义企业代理 Base URL）。",
  },
  {
    key: "gemini-25-pro",
    label: "Google Gemini 2.5 Pro",
    badge: "公网 · Google",
    deploymentType: "PUBLIC",
    provider: "GEMINI",
    modelId: "gemini-2.5-pro",
    tier: "CODING",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    maxTokens: 16384,
    temperature: 0.2,
    timeoutMs: 60000,
    inputPricePer1k: 0.009,
    outputPricePer1k: 0.072,
    currency: "CNY",
    description: "超长上下文推理与代码生成旗舰，适合 Vibecoding 五道闸门生成。",
  },
  {
    key: "claude-37-sonnet",
    label: "Anthropic Claude 3.7 Sonnet",
    badge: "公网 · Anthropic",
    deploymentType: "PUBLIC",
    provider: "ANTHROPIC",
    modelId: "claude-3-7-sonnet-20250219",
    tier: "CODING",
    baseUrl: "https://api.anthropic.com/v1",
    maxTokens: 8192,
    temperature: 0.2,
    timeoutMs: 60000,
    inputPricePer1k: 0.022,
    outputPricePer1k: 0.108,
    currency: "CNY",
    description: "工程架构与声明式 Schema/代码生成能力极强。",
  },
  {
    key: "zhipu-glm4-plus",
    label: "智谱 GLM-4-Plus",
    badge: "公网 · 智谱 AI",
    deploymentType: "PUBLIC",
    provider: "ZHIPU",
    modelId: "glm-4-plus",
    tier: "FAST",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    maxTokens: 4096,
    temperature: 0.2,
    timeoutMs: 30000,
    inputPricePer1k: 0.005,
    outputPricePer1k: 0.005,
    currency: "CNY",
    description: "智谱开放平台通用旗舰模型，原生兼容 OpenAI 协议。",
  },
  {
    key: "doubao-pro",
    label: "火山方舟 Doubao-1.5-Pro",
    badge: "公网 · 字节跳动",
    deploymentType: "PUBLIC",
    provider: "DOUBAO",
    modelId: "doubao-1-5-pro-32k-250115",
    tier: "FAST",
    baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
    maxTokens: 8192,
    temperature: 0.2,
    timeoutMs: 30000,
    inputPricePer1k: 0.0008,
    outputPricePer1k: 0.002,
    currency: "CNY",
    description: "字节火山方舟大模型推理接入点。",
  },
  // 本地私有化主流模型
  {
    key: "ollama-qwen25",
    label: "Ollama Qwen2.5-14B",
    badge: "本地私有化 · Ollama",
    deploymentType: "LOCAL",
    provider: "OLLAMA",
    modelId: "qwen2.5:14b-instruct",
    tier: "CODING",
    baseUrl: "http://127.0.0.1:11434/v1",
    maxTokens: 8192,
    temperature: 0.2,
    timeoutMs: 60000,
    inputPricePer1k: 0,
    outputPricePer1k: 0,
    currency: "CNY",
    description: "本地 Ollama OpenAI 兼容端点，零数据出网，免 API 费用。",
  },
  {
    key: "ollama-deepseek-r1",
    label: "Ollama DeepSeek-R1:32B",
    badge: "本地私有化 · Ollama",
    deploymentType: "LOCAL",
    provider: "OLLAMA",
    modelId: "deepseek-r1:32b",
    tier: "REASONING",
    baseUrl: "http://127.0.0.1:11434/v1",
    maxTokens: 8192,
    temperature: 0.1,
    timeoutMs: 90000,
    inputPricePer1k: 0,
    outputPricePer1k: 0,
    currency: "CNY",
    description: "内网私有化部署深度推理模型，满足信创/金融数据零出域要求。",
  },
  {
    key: "vllm-local",
    label: "vLLM 企业内网集群",
    badge: "本地私有化 · vLLM",
    deploymentType: "LOCAL",
    provider: "VLLM",
    modelId: "Qwen/Qwen2.5-72B-Instruct",
    tier: "REASONING",
    baseUrl: "http://10.0.0.50:8000/v1",
    maxTokens: 16384,
    temperature: 0.2,
    timeoutMs: 60000,
    inputPricePer1k: 0,
    outputPricePer1k: 0,
    currency: "CNY",
    description: "高并发 GPU 内网 vLLM 推理服务，支持 OpenAI 标准协议。",
  },
];

export function AiModelConfigPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken } = useShellStore();
  const isZh = locale === "zh-CN";

  const [showStats, setShowStats] = useState(true);
  const [depFilter, setDepFilter] = useState<"ALL" | "PUBLIC" | "LOCAL">("ALL");
  const [searchText, setSearchText] = useState("");
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Create / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<AIModelConfigDTO | null>(null);
  const [presetTab, setPresetTab] = useState<"PUBLIC" | "LOCAL">("PUBLIC");
  const [formName, setFormName] = useState("");
  const [formProvider, setFormProvider] = useState("DEEPSEEK");
  const [formDeployment, setFormDeployment] = useState<"PUBLIC" | "LOCAL">("PUBLIC");
  const [formModelId, setFormModelId] = useState("");
  const [formTier, setFormTier] = useState("REASONING");
  const [formBaseUrl, setFormBaseUrl] = useState("");
  const [formApiKey, setFormApiKey] = useState("");
  const [formMaxTokens, setFormMaxTokens] = useState(8192);
  const [formTemp, setFormTemp] = useState(0.2);
  const [formTimeoutMs, setFormTimeoutMs] = useState(30000);
  const [formInPrice, setFormInPrice] = useState(0.002);
  const [formOutPrice, setFormOutPrice] = useState(0.008);
  const [formCurrency, setFormCurrency] = useState("CNY");
  const [formIsDefault, setFormIsDefault] = useState(false);
  const [formEnabled, setFormEnabled] = useState(true);
  const [formDesc, setFormDesc] = useState("");
  const [saving, setSaving] = useState(false);

  const modelsQuery = useQuery({
    queryKey: ["admin-ai-models", accessToken],
    queryFn: () => fetchAIModels(accessToken!),
    enabled: Boolean(accessToken),
  });

  const models = modelsQuery.data?.data.models ?? [];

  const filteredModels = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return models.filter((m) => {
      if (depFilter !== "ALL" && m.deploymentType !== depFilter) return false;
      if (!q) return true;
      const depZh = m.deploymentType === "LOCAL" ? "本地 私有化 local" : "公网 云端 public";
      return `${m.name} ${m.provider} ${m.modelId} ${m.baseUrl} ${m.tier} ${m.description} ${depZh}`
        .toLowerCase()
        .includes(q);
    });
  }, [models, depFilter, searchText]);

  const applyPreset = (p: ModelPreset) => {
    setFormName(p.label);
    setFormProvider(p.provider);
    setFormDeployment(p.deploymentType);
    setFormModelId(p.modelId);
    setFormTier(p.tier);
    setFormBaseUrl(p.baseUrl);
    setFormMaxTokens(p.maxTokens);
    setFormTemp(p.temperature);
    setFormTimeoutMs(p.timeoutMs);
    setFormInPrice(p.inputPricePer1k);
    setFormOutPrice(p.outputPricePer1k);
    setFormCurrency(p.currency);
    setFormDesc(p.description);
  };

  const openCreateModal = () => {
    setEditingModel(null);
    setPresetTab("PUBLIC");
    setFormApiKey("");
    setFormIsDefault(models.length === 0);
    setFormEnabled(true);
    applyPreset(MAINSTREAM_PRESETS[0]);
    setModalOpen(true);
  };

  const openEditModal = (m: AIModelConfigDTO) => {
    setEditingModel(m);
    setPresetTab(m.deploymentType);
    setFormName(m.name);
    setFormProvider(m.provider);
    setFormDeployment(m.deploymentType);
    setFormModelId(m.modelId);
    setFormTier(m.tier);
    setFormBaseUrl(m.baseUrl);
    setFormApiKey(""); // Leave blank to retain existing secret
    setFormMaxTokens(m.maxTokens);
    setFormTemp(m.temperature);
    setFormTimeoutMs(m.timeoutMs);
    setFormInPrice(m.inputPricePer1k);
    setFormOutPrice(m.outputPricePer1k);
    setFormCurrency(m.currency);
    setFormIsDefault(m.isDefault);
    setFormEnabled(m.enabled);
    setFormDesc(m.description);
    setModalOpen(true);
  };

  const refreshModels = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-ai-models"] });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !formName.trim() || !formModelId.trim()) return;
    setSaving(true);
    setBanner(null);
    const payload: UpsertAIModelConfigInput = {
      name: formName.trim(),
      provider: formProvider,
      deploymentType: formDeployment,
      modelId: formModelId.trim(),
      tier: formTier,
      baseUrl: formBaseUrl.trim(),
      apiKey: formApiKey.trim() || undefined,
      maxTokens: Number(formMaxTokens) || 4096,
      temperature: Number(formTemp),
      timeoutMs: Number(formTimeoutMs) || 30000,
      inputPricePer1k: Number(formInPrice) || 0,
      outputPricePer1k: Number(formOutPrice) || 0,
      currency: formCurrency,
      isDefault: formIsDefault,
      enabled: formEnabled,
      description: formDesc.trim(),
    };
    try {
      if (editingModel) {
        await updateAIModel(accessToken, editingModel.id, payload);
        setBanner({ ok: true, msg: isZh ? `已更新模型配置「${payload.name}」。` : `Updated model ${payload.name}.` });
      } else {
        await createAIModel(accessToken, payload);
        setBanner({ ok: true, msg: isZh ? `已新增模型接入「${payload.name}」。` : `Created model ${payload.name}.` });
      }
      setModalOpen(false);
      refreshModels();
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Save model failed" });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (m: AIModelConfigDTO) => {
    if (!accessToken) return;
    if (!window.confirm(isZh ? `确认删除模型配置「${m.name}」吗？` : `Delete model ${m.name}?`)) return;
    try {
      await deleteAIModel(accessToken, m.id);
      setBanner({ ok: true, msg: isZh ? `已删除模型配置「${m.name}」。` : `Deleted model ${m.name}.` });
      refreshModels();
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Delete failed" });
    }
  };

  const handleTest = async (m: AIModelConfigDTO) => {
    if (!accessToken) return;
    setTestingId(m.id);
    try {
      const res = await testAIModel(accessToken, m.id);
      setBanner({
        ok: res.data.result.reachable,
        msg: `${res.data.result.message} (${res.data.result.latencyMs}ms)`,
      });
    } catch (err) {
      setBanner({ ok: false, msg: err instanceof Error ? err.message : "Test failed" });
    } finally {
      setTestingId(null);
    }
  };

  const enabledCount = models.filter((m) => m.enabled).length;
  const publicCount = models.filter((m) => m.deploymentType === "PUBLIC").length;
  const localCount = models.filter((m) => m.deploymentType === "LOCAL").length;

  return (
    <div className="space-y-4">
      <FormlessCard
        title={
          <div className="flex flex-wrap items-center gap-2">
            <Cpu className="h-4 w-4 text-indigo-600" />
            <span>{isZh ? "AI 大模型接入配置（本地私有化 & 公网云端）" : "AI Model Configuration"}</span>
            <button
              type="button"
              onClick={() => setShowStats((v) => !v)}
              className="ml-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 transition cursor-pointer"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>{showStats ? (isZh ? "隐藏统计信息" : "Hide Stats") : isZh ? "显示统计信息" : "Show Stats"}</span>
            </button>
          </div>
        }
        subtitle={
          isZh
            ? "统一纳管企业公网 API 模型（DeepSeek / 通义千问 / OpenAI / Gemini / Claude / 智谱 / 火山方舟）与内网私有化模型（Ollama / vLLM），支持一键套用主流预置参数、在线编辑与删除。"
            : "Manage public cloud & on-premise local LLM endpoints with mainstream presets, editing, and deletion."
        }
        headerRight={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={refreshModels}
              className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${modelsQuery.isFetching ? "animate-spin" : ""}`} />
              <span>{isZh ? "刷新" : "Refresh"}</span>
            </button>
            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? "接入新模型" : "Add Model"}</span>
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {banner && (
            <div
              className={`flex items-center justify-between rounded-xl px-4 py-2.5 font-medium ring-1 ${
                banner.ok ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200"
              }`}
            >
              <span>{banner.msg}</span>
              <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Collapsible KPI Stats */}
          {showStats && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  { key: "ALL", label: isZh ? "已纳管模型总数" : "Total Models", val: models.length, cls: "text-slate-900" },
                  { key: "ENABLED", label: isZh ? "已启用可用模型" : "Enabled Models", val: enabledCount, cls: "text-emerald-700" },
                  { key: "PUBLIC", label: isZh ? "公网云端模型 (PUBLIC)" : "Public Cloud", val: publicCount, cls: "text-indigo-700" },
                  { key: "LOCAL", label: isZh ? "本地私有化模型 (LOCAL)" : "On-Prem Local", val: localCount, cls: "text-teal-700" },
                ] as const
              ).map((c) => (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => {
                    if (c.key === "PUBLIC" || c.key === "LOCAL") setDepFilter((p) => (p === c.key ? "ALL" : c.key));
                    else setDepFilter("ALL");
                  }}
                  className={`rounded-2xl p-3.5 text-left transition cursor-pointer ring-1 ${
                    depFilter === c.key
                      ? "bg-indigo-50/50 ring-2 ring-indigo-500 shadow-xs"
                      : "bg-white ring-slate-200/80 hover:ring-indigo-300"
                  }`}
                >
                  <div className="text-slate-500">{c.label}</div>
                  <div className={`mt-1 font-mono text-xl font-bold ${c.cls}`}>{c.val}</div>
                </button>
              ))}
            </div>
          )}

          {/* Filter & Search Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-slate-50/90 p-3 ring-1 ring-slate-200/70">
            <div className="inline-flex rounded-xl bg-white p-1 ring-1 ring-slate-200/80">
              {(
                [
                  { key: "ALL", label: isZh ? "全部部署方式" : "All" },
                  { key: "PUBLIC", label: isZh ? "公网云端" : "Public" },
                  { key: "LOCAL", label: isZh ? "本地私有化" : "Local" },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setDepFilter(t.key)}
                  className={`rounded-lg px-3 py-1 font-medium transition cursor-pointer ${
                    depFilter === t.key ? "bg-indigo-600 text-white" : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={isZh ? "按模型名称、厂商、Model ID 或接入地址搜索..." : "Search model name, provider, endpoint..."}
                className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <span className="text-slate-500 font-medium">
              {isZh ? `共 ${filteredModels.length} 个模型` : `${filteredModels.length} models`}
            </span>
          </div>

          {/* Model Cards Grid (100% Zero Horizontal Scrollbar!) */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {filteredModels.map((m) => (
              <div
                key={m.id}
                className="flex flex-col justify-between rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 hover:ring-indigo-300 transition space-y-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          m.deploymentType === "LOCAL"
                            ? "bg-teal-50 text-teal-700 ring-1 ring-teal-200"
                            : "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                        }`}
                      >
                        {m.deploymentType === "LOCAL" ? <Server className="h-4 w-4" /> : <Cloud className="h-4 w-4" />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="truncate font-bold text-sm text-slate-900">{m.name}</span>
                          {m.isDefault && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-200">
                              <Star className="h-2.5 w-2.5 fill-amber-500 text-amber-500" />
                              {isZh ? "默认" : "Default"}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span
                            className={`rounded px-1.5 py-0.5 font-semibold ${
                              m.deploymentType === "LOCAL"
                                ? "bg-teal-50 text-teal-700"
                                : "bg-sky-50 text-sky-700"
                            }`}
                          >
                            {m.deploymentType === "LOCAL" ? (isZh ? "本地私有化" : "LOCAL") : isZh ? "公网云端" : "PUBLIC"}
                          </span>
                          <span className="font-mono font-semibold text-slate-700">{m.provider}</span>
                          <span>·</span>
                          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700">
                            {m.modelId}
                          </code>
                        </div>
                      </div>
                    </div>
                    <StatusBadge tone={m.enabled ? "ok" : "neutral"}>
                      {m.enabled ? (isZh ? "已启用" : "Enabled") : isZh ? "已停用" : "Disabled"}
                    </StatusBadge>
                  </div>

                  <p className="text-[11px] text-slate-600 line-clamp-2">{m.description || "—"}</p>

                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50/80 p-2.5 text-[11px] ring-1 ring-slate-200/60">
                    <div className="min-w-0">
                      <span className="text-slate-400">Endpoint: </span>
                      <span className="block truncate font-mono text-slate-700" title={m.baseUrl}>
                        {m.baseUrl}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">API Key: </span>
                      <span className="block font-mono text-slate-700">
                        {m.hasApiKey ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700">
                            <KeyRound className="h-3 w-3" />
                            {m.apiKeyMasked}
                          </span>
                        ) : m.deploymentType === "LOCAL" ? (
                          isZh ? "本地免密钥" : "No key needed"
                        ) : (
                          <span className="text-amber-600">{isZh ? "未配置" : "Not set"}</span>
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">{isZh ? "路由分层 / 上下文:" : "Tier / MaxTokens:"} </span>
                      <span className="font-mono font-semibold text-slate-700">
                        {m.tier} · {m.maxTokens} tok · T={m.temperature}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400">{isZh ? "参考单价 (/1K):" : "Pricing (/1K):"} </span>
                      <span className="font-mono font-semibold text-slate-700">
                        {m.inputPricePer1k === 0 && m.outputPricePer1k === 0
                          ? isZh ? "免费 (自建算力)" : "Free (Local)"
                          : `${m.currency === "USD" ? "$" : "¥"}${m.inputPricePer1k} / ${m.outputPricePer1k}`}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    disabled={testingId === m.id}
                    onClick={() => void handleTest(m)}
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    <Wifi className="h-3.5 w-3.5 text-teal-600" />
                    <span>{testingId === m.id ? (isZh ? "检测中..." : "Testing...") : isZh ? "校验连接" : "Test"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditModal(m)}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span>{isZh ? "编辑" : "Edit"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(m)}
                    className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{isZh ? "删除" : "Delete"}</span>
                  </button>
                </div>
              </div>
            ))}
            {filteredModels.length === 0 && (
              <div className="col-span-full rounded-2xl bg-slate-50 p-10 text-center text-slate-400">
                {isZh ? "暂无符合条件的模型配置，请点击右上角「接入新模型」添加。" : "No AI models found."}
              </div>
            )}
          </div>
        </div>
      </FormlessCard>

      {/* Create / Edit Model Modal with Mainstream Model Presets */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
          <form
            onSubmit={handleSave}
            className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {editingModel
                      ? isZh ? `编辑模型配置：${editingModel.name}` : `Edit Model: ${editingModel.name}`
                      : isZh ? "新增 AI 模型接入（预置主流模型参数）" : "Add AI Model Endpoint"}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {isZh
                      ? "支持一键套用公网云端或本地私有化主流模型模板，所有参数均可按需微调"
                      : "Select a mainstream public or local preset to auto-populate endpoint parameters"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Mainstream Model Preset Selector */}
              <div className="rounded-2xl bg-slate-50/90 p-3.5 ring-1 ring-slate-200/80 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                    {isZh ? "一键套用主流模型预置参数" : "Mainstream Model Presets"}
                  </span>
                  <div className="inline-flex rounded-lg bg-white p-0.5 ring-1 ring-slate-200">
                    <button
                      type="button"
                      onClick={() => setPresetTab("PUBLIC")}
                      className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                        presetTab === "PUBLIC" ? "bg-indigo-600 text-white" : "text-slate-600"
                      }`}
                    >
                      {isZh ? "公网云端模型" : "Public Cloud"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPresetTab("LOCAL")}
                      className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                        presetTab === "LOCAL" ? "bg-teal-600 text-white" : "text-slate-600"
                      }`}
                    >
                      {isZh ? "本地私有化模型" : "On-Prem Local"}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {MAINSTREAM_PRESETS.filter((p) => p.deploymentType === presetTab).map((p) => {
                    const matched = formModelId === p.modelId && formProvider === p.provider;
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className={`rounded-xl p-2.5 text-left transition cursor-pointer ring-1 ${
                          matched
                            ? "bg-indigo-50 ring-2 ring-indigo-600"
                            : "bg-white ring-slate-200 hover:ring-indigo-300"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-bold text-slate-900">{p.label}</span>
                          {matched && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-indigo-600" />}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500 truncate">{p.badge} · {p.modelId}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Form Fields */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "配置名称 *" : "Display Name *"}</span>
                  <input
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="如：DeepSeek-V3 生产推理节点"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "部署模式 *" : "Deployment Mode *"}</span>
                  <select
                    value={formDeployment}
                    onChange={(e) => setFormDeployment(e.target.value as "PUBLIC" | "LOCAL")}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="PUBLIC">{isZh ? "PUBLIC（公网云端 API 接入）" : "PUBLIC (Cloud API)"}</option>
                    <option value="LOCAL">{isZh ? "LOCAL（本地 / 内网私有化部署）" : "LOCAL (On-Premise)"}</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "模型厂商 / 引擎" : "Provider"}</span>
                  <select
                    value={formProvider}
                    onChange={(e) => setFormProvider(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2"
                  >
                    <option value="DEEPSEEK">DeepSeek</option>
                    <option value="QWEN">通义千问 (Qwen / DashScope)</option>
                    <option value="OPENAI">OpenAI</option>
                    <option value="GEMINI">Google Gemini</option>
                    <option value="ANTHROPIC">Anthropic Claude</option>
                    <option value="ZHIPU">智谱 AI (GLM)</option>
                    <option value="DOUBAO">火山方舟 (Doubao)</option>
                    <option value="OLLAMA">Ollama (本地)</option>
                    <option value="VLLM">vLLM (本地)</option>
                    <option value="OPENAI_COMPATIBLE">其他 OpenAI 兼容服务</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "模型标识 (Model ID) *" : "Model ID *"}</span>
                  <input
                    required
                    value={formModelId}
                    onChange={(e) => setFormModelId(e.target.value)}
                    placeholder="deepseek-chat / qwen2.5:14b-instruct"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
                <label className="sm:col-span-2 space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "接口地址 (Endpoint Base URL) *" : "Base URL *"}</span>
                  <input
                    required
                    value={formBaseUrl}
                    onChange={(e) => setFormBaseUrl(e.target.value)}
                    placeholder="https://api.deepseek.com/v1 或 http://127.0.0.1:11434/v1"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
                <label className="sm:col-span-2 space-y-1">
                  <span className="font-semibold text-slate-700">
                    API Key{" "}
                    {editingModel?.hasApiKey && (
                      <span className="font-normal text-emerald-700">
                        （已保存密钥 {editingModel.apiKeyMasked}，留空表示保持不变）
                      </span>
                    )}
                    {formDeployment === "LOCAL" && (
                      <span className="font-normal text-slate-400">（本地 Ollama / vLLM 可留空）</span>
                    )}
                  </span>
                  <input
                    type="password"
                    value={formApiKey}
                    onChange={(e) => setFormApiKey(e.target.value)}
                    placeholder={formDeployment === "LOCAL" ? "可选（本地部署通常无需密钥）" : "sk-..."}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </label>
              </div>

              {/* Advanced Parameters & Pricing */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "路由分层" : "Routing Tier"}</span>
                  <select
                    value={formTier}
                    onChange={(e) => setFormTier(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                  >
                    <option value="FAST">FAST (极速摘要)</option>
                    <option value="REASONING">REASONING (推理分析)</option>
                    <option value="CODING">CODING (代码/编排)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Max Tokens</span>
                  <input
                    type="number"
                    min={256}
                    max={200000}
                    value={formMaxTokens}
                    onChange={(e) => setFormMaxTokens(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">Temperature</span>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={2}
                    value={formTemp}
                    onChange={(e) => setFormTemp(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "超时 (ms)" : "Timeout (ms)"}</span>
                  <input
                    type="number"
                    min={1000}
                    max={300000}
                    value={formTimeoutMs}
                    onChange={(e) => setFormTimeoutMs(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "输入单价 (/1K)" : "Input /1K"}</span>
                  <input
                    type="number"
                    step="0.0001"
                    min={0}
                    value={formInPrice}
                    onChange={(e) => setFormInPrice(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "输出单价 (/1K)" : "Output /1K"}</span>
                  <input
                    type="number"
                    step="0.0001"
                    min={0}
                    value={formOutPrice}
                    onChange={(e) => setFormOutPrice(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">{isZh ? "计价币种" : "Currency"}</span>
                  <select
                    value={formCurrency}
                    onChange={(e) => setFormCurrency(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2"
                  >
                    <option value="CNY">CNY (¥)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </label>
                <div className="flex flex-col justify-center gap-1.5 pt-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={formEnabled} onChange={(e) => setFormEnabled(e.target.checked)} />
                    <span className="font-medium text-slate-700">{isZh ? "启用此模型" : "Enabled"}</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={formIsDefault} onChange={(e) => setFormIsDefault(e.target.checked)} />
                    <span className="font-medium text-slate-700">{isZh ? "设为默认模型" : "Set Default"}</span>
                  </label>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="font-semibold text-slate-700">{isZh ? "用途说明" : "Description"}</span>
                <textarea
                  rows={2}
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 p-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/80 px-6 py-3.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl bg-white px-4 py-2 font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 cursor-pointer"
              >
                {isZh ? "取消" : "Cancel"}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white shadow-xs hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                {saving ? (isZh ? "保存中..." : "Saving...") : editingModel ? (isZh ? "保存修改" : "Save Changes") : isZh ? "确认接入模型" : "Create Model"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
