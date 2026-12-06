import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Play,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  XCircle,
} from "lucide-react";
import { FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  decideMCPApproval,
  fetchAIGatewayConfig,
  fetchCmdbTopology,
  fetchIncidents,
  fetchMCPApprovals,
  fetchMCPTools,
  invokeMCPTool,
  runAIGatewayComplete,
  runTopologyRCA,
  updateAIGatewayConfig,
  type AICompletionResultDTO,
  type MCPInvokeResultDTO,
  type TopologyRCAResultDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

export function AIOpsStudioPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken, profile } = useShellStore();
  const isZh = locale === "zh-CN";
  const isAdmin = Boolean(
    profile?.bindings?.some((b) => b.roleCode === "TENANT_ADMIN" || b.roleCode === "SUPER_ADMIN"),
  );

  const [tab, setTab] = useState<"rca" | "gateway" | "mcp">("rca");
  const [banner, setBanner] = useState<string | null>(null);

  // Tab 1: Two-Stage Hybrid Topology RCA state
  const [selectedCIID, setSelectedCIID] = useState<number>(3201);
  const [rcaLoading, setRcaLoading] = useState(false);
  const [rcaResult, setRcaResult] = useState<TopologyRCAResultDTO | null>(null);

  // Tab 2: Pure-Go AI Gateway & PII Redaction state
  const [providerMode, setProviderMode] = useState<"LOCAL_GROUNDED" | "OPENAI_COMPATIBLE">("LOCAL_GROUNDED");
  const [fastModel, setFastModel] = useState("ops-fast-local-v1");
  const [reasoningModel, setReasoningModel] = useState("ops-reasoning-rca-v1");
  const [codingModel, setCodingModel] = useState("ops-vibecoding-v1");
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [piiEnabled, setPiiEnabled] = useState(true);
  const [testTier, setTestTier] = useState<"FAST" | "REASONING" | "CODING">("REASONING");
  const [testPrompt, setTestPrompt] = useState(
    "请排查支付超时故障，客户联系人张三，手机 13812345678，邮箱 zhangsan@corp.cn，接口密钥 sk-live9876543210。",
  );
  const [compRes, setCompRes] = useState<AICompletionResultDTO | null>(null);
  const [compRunning, setCompRunning] = useState(false);

  // Tab 3: Zero-Privilege MCP & L2 HITL state
  const [selectedTool, setSelectedTool] = useState("cmdb.get_topology_impact");
  const [toolArgsStr, setToolArgsStr] = useState(`{"ciId":3210}`);
  const [mcpRes, setMcpRes] = useState<MCPInvokeResultDTO | null>(null);
  const [mcpRunning, setMcpRunning] = useState(false);

  const topoQuery = useQuery({
    queryKey: ["cmdb-topology", accessToken],
    queryFn: () => fetchCmdbTopology(accessToken!),
    enabled: Boolean(accessToken),
  });
  const incQuery = useQuery({
    queryKey: ["incidents-list", accessToken],
    queryFn: () => fetchIncidents(accessToken!),
    enabled: Boolean(accessToken),
  });
  const gwCfgQuery = useQuery({
    queryKey: ["ai-gateway-config", accessToken],
    queryFn: () => fetchAIGatewayConfig(accessToken!),
    enabled: Boolean(accessToken),
  });
  const toolsQuery = useQuery({
    queryKey: ["mcp-tools", accessToken],
    queryFn: () => fetchMCPTools(accessToken!),
    enabled: Boolean(accessToken),
  });
  const approvalsQuery = useQuery({
    queryKey: ["mcp-approvals", accessToken],
    queryFn: () => fetchMCPApprovals(accessToken!),
    enabled: Boolean(accessToken),
  });

  const nodes = topoQuery.data?.data.graph.nodes ?? [];
  const incidents = incQuery.data?.data.items ?? [];
  const tools = toolsQuery.data?.data.tools ?? [];
  const approvals = approvalsQuery.data?.data.approvals ?? [];

  useEffect(() => {
    const c = gwCfgQuery.data?.data.config;
    if (!c) return;
    setProviderMode(c.providerMode);
    setFastModel(c.fastModel);
    setReasoningModel(c.reasoningModel);
    setCodingModel(c.codingModel);
    setApiBaseUrl(c.apiBaseUrl || "");
    setPiiEnabled(c.piiRedactionEnabled);
  }, [gwCfgQuery.data]);

  const handleRunRCA = async (ciId?: number, incidentId?: number) => {
    if (!accessToken) return;
    setRcaLoading(true);
    setBanner(null);
    try {
      const res = await runTopologyRCA(accessToken, { ciId, incidentId, locale });
      setRcaResult(res.data.result);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "RCA failed");
    } finally {
      setRcaLoading(false);
    }
  };

  const handleSaveGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setBanner(null);
    try {
      await updateAIGatewayConfig(accessToken, {
        providerMode,
        fastModel,
        reasoningModel,
        codingModel,
        apiBaseUrl,
        apiKey: apiKey || undefined,
        piiRedactionEnabled: piiEnabled,
      });
      setApiKey("");
      void queryClient.invalidateQueries({ queryKey: ["ai-gateway-config"] });
      setBanner(isZh ? "三级模型路由与 PII 脱敏策略已保存。" : "AI Gateway configuration saved.");
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Save failed");
    }
  };

  const handleTestComplete = async () => {
    if (!accessToken || !testPrompt.trim()) return;
    setCompRunning(true);
    try {
      const res = await runAIGatewayComplete(accessToken, { tier: testTier, prompt: testPrompt, locale });
      setCompRes(res.data.result);
    } finally {
      setCompRunning(false);
    }
  };

  const handleInvokeMCP = async () => {
    if (!accessToken) return;
    setMcpRunning(true);
    setBanner(null);
    try {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(toolArgsStr || "{}");
      } catch {
        setBanner(isZh ? "参数不是合法 JSON" : "Invalid JSON arguments");
        setMcpRunning(false);
        return;
      }
      const res = await invokeMCPTool(accessToken, selectedTool, parsed);
      setMcpRes(res.data.result);
      void queryClient.invalidateQueries({ queryKey: ["mcp-approvals"] });
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "MCP invoke failed");
    } finally {
      setMcpRunning(false);
    }
  };

  const handleDecideHITL = async (id: string, approve: boolean) => {
    if (!accessToken) return;
    try {
      const res = await decideMCPApproval(accessToken, id, approve);
      setBanner(
        isZh
          ? `L2 HITL 审批 #${id} 已${approve ? "批准并执行" : "驳回"} (${res.data.approval.status})`
          : `HITL #${id} ${res.data.approval.status}`,
      );
      void queryClient.invalidateQueries({ queryKey: ["mcp-approvals"] });
      void queryClient.invalidateQueries({ queryKey: ["changes-list"] });
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "HITL decision failed");
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub-Nav Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3 shadow-xs ring-1 ring-slate-900/[0.06]">
        <div className="inline-flex flex-wrap rounded-xl bg-slate-100 p-1 text-xs font-semibold gap-1">
          <button
            type="button"
            onClick={() => setTab("rca")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              tab === "rca" ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>{isZh ? "两阶段混合拓扑根因分析 (RCA)" : "Two-Stage Topology RCA"}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("gateway")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              tab === "gateway" ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>{isZh ? "纯 Go AI Gateway 与 PII 脱敏" : "AI Gateway & PII"}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("mcp")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
              tab === "mcp" ? "bg-violet-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>
              {isZh
                ? `零特权 MCP 工具集 & HITL (${approvals.filter((a) => a.status === "PENDING").length})`
                : `Zero-Privilege MCP (${approvals.filter((a) => a.status === "PENDING").length})`}
            </span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            void queryClient.invalidateQueries({ queryKey: ["mcp-approvals"] });
            void queryClient.invalidateQueries({ queryKey: ["ai-gateway-config"] });
          }}
          className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>{isZh ? "刷新" : "Refresh"}</span>
        </button>
      </div>

      {banner && (
        <div className="rounded-2xl bg-indigo-50 px-4 py-3 text-xs font-semibold text-indigo-800 ring-1 ring-indigo-200">
          {banner}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1: TWO-STAGE HYBRID TOPOLOGY RCA + ANTI-HALLUCINATION VERIFIER    */}
      {/* ===================================================================== */}
      {tab === "rca" && (
        <div className="space-y-4">
          <FormlessCard
            className="p-5 space-y-4 text-xs"
            title={isZh ? "两阶段混合拓扑根因分析引擎" : "Two-Stage Hybrid Topology RCA"}
            subtitle={
              isZh
                ? "Stage 1：Go 毫秒级时空剪枝（CMDB 5 跳闭包 + 近期变更 + 并发事件） → Stage 2：置信度排序 + 数据库反幻觉硬核验"
                : "Stage 1 Go spatio-temporal pruning + Stage 2 grounded synthesis & hard citation verification"
            }
          >
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex-1 min-w-[240px]">
                <span className="font-semibold text-slate-700">{isZh ? "按异常配置项 (CI) 启动拓扑 RCA" : "Target CI"}</span>
                <select
                  value={selectedCIID}
                  onChange={(e) => setSelectedCIID(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-semibold"
                >
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.ciCode} · {n.name[locale]} ({n.layer})
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={rcaLoading}
                onClick={() => void handleRunRCA(selectedCIID)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-5 py-2.5 font-semibold text-white hover:bg-indigo-600 cursor-pointer"
              >
                <Sparkles className="h-4 w-4 text-sky-300" />
                <span>{rcaLoading ? (isZh ? "时空剪枝分析中..." : "Analyzing...") : isZh ? "一键执行拓扑根因分析" : "Run Topology RCA"}</span>
              </button>
            </div>

            {incidents.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-slate-500">{isZh ? "或直接从活跃事件发起：" : "Or from incident:"}</span>
                {incidents.slice(0, 3).map((inc) => (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => void handleRunRCA(inc.primaryCiId, Number(inc.id))}
                    className="rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                  >
                    {inc.ticketNo} · {inc.title.slice(0, 18)}
                  </button>
                ))}
              </div>
            )}
          </FormlessCard>

          {rcaResult && (
            <div className="space-y-4">
              {/* Stage 1 & Stage 2 Telemetry + Anti-Hallucination Badge */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 text-xs">
                <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                  <div className="text-[11px] text-slate-500">Stage 1 Go 时空剪枝耗时</div>
                  <div className="mt-1 text-xl font-bold font-mono text-indigo-700">{rcaResult.stage1PruningMs} ms</div>
                  <div className="text-[10px] text-slate-400">
                    锁定 {rcaResult.stage1PrunedNodes} 节点 · {rcaResult.stage1CorrelatedChanges} 变更 · {rcaResult.stage1CorrelatedIncidents} 事件
                  </div>
                </div>
                <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                  <div className="text-[11px] text-slate-500">Stage 2 综合研判耗时</div>
                  <div className="mt-1 text-xl font-bold font-mono text-slate-900">{rcaResult.stage2SynthesisMs} ms</div>
                  <div className="text-[10px] text-slate-400">目标主节点：{rcaResult.targetCiCode}</div>
                </div>
                <div className="sm:col-span-2 rounded-2xl bg-emerald-50 p-4 ring-1 ring-emerald-200 flex items-start gap-3">
                  <ShieldCheck className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold text-emerald-900">
                      {rcaResult.antiHallucination.passed
                        ? "✅ 反幻觉数据库硬核验 100% 通过 (Anti-Hallucination Verified)"
                        : "⚠ 存在未核验引用"}
                    </div>
                    <div className="text-[11px] text-emerald-800 font-mono">
                      已核验 CI ({(rcaResult.antiHallucination.verifiedCiCodes ?? []).length}) · 变更单 ({(rcaResult.antiHallucination.verifiedChangeNos ?? []).length}) · 事件单 ({(rcaResult.antiHallucination.verifiedTicketNos ?? []).length}) · 驳回幻觉: {(rcaResult.antiHallucination.rejectedCitations ?? []).length}
                    </div>
                  </div>
                </div>
              </div>

              {/* Executive Summary & Ranked Root-Cause Candidates */}
              <FormlessCard className="p-5 space-y-4 text-xs">
                <div className="rounded-xl bg-slate-900 p-4 text-white leading-relaxed">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300 mb-1">
                    AI 根因综合结论
                  </div>
                  <p className="text-sm font-medium">{isZh ? rcaResult.summaryZh : rcaResult.summaryEn}</p>
                </div>

                <div className="space-y-3">
                  {rcaResult.candidates.map((cand) => (
                    <div
                      key={cand.ciId}
                      className={`rounded-2xl p-4 ring-1 space-y-2 ${
                        cand.rank === 1 ? "bg-rose-50/60 ring-rose-300" : "bg-slate-50/70 ring-slate-200"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-bold ${
                              cand.rank === 1 ? "bg-rose-600 text-white" : "bg-slate-800 text-white"
                            }`}
                          >
                            #{cand.rank}
                          </span>
                          <code className="font-mono font-bold text-indigo-700">{cand.ciCode}</code>
                          <span className="font-bold text-slate-900">{cand.ciName}</span>
                          {cand.suspectChangeNo && (
                            <span className="rounded bg-amber-100 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                              嫌疑变更：{cand.suspectChangeNo} ({cand.suspectChangeState})
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-sm font-bold text-rose-700">
                          {Math.round(cand.confidence * 100)}% 置信度
                        </span>
                      </div>

                      <ul className="list-disc pl-5 text-[11px] text-slate-700 space-y-0.5">
                        {cand.evidenceChain.map((ev, i) => (
                          <li key={i}>{ev}</li>
                        ))}
                      </ul>
                      <div className="rounded-lg bg-white px-3 py-2 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200">
                        💡 {isZh ? cand.recommendedFixZh : cand.recommendedFixEn}
                      </div>
                    </div>
                  ))}
                </div>
              </FormlessCard>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: PURE-GO 3-TIER AI GATEWAY & PII REDACTION TESTER               */}
      {/* ===================================================================== */}
      {tab === "gateway" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          <form onSubmit={handleSaveGateway} className="lg:col-span-6">
            <FormlessCard
              className="p-5 space-y-3.5 text-xs"
              title={isZh ? "三级模型路由与 PII 脱敏配置" : "3-Tier Model Router & PII Policy"}
              subtitle={isZh ? "支持纯 Go 零依赖离线推理或外接 OpenAI 兼容大模型，出境前强制 PII 脱敏" : "Local grounded or OpenAI-compatible routing with PII scrubbing"}
            >
              <label className="block">
                <span className="font-semibold text-slate-700">{isZh ? "推理提供模式" : "Provider Mode"}</span>
                <select
                  disabled={!isAdmin}
                  value={providerMode}
                  onChange={(e) => setProviderMode(e.target.value as "LOCAL_GROUNDED" | "OPENAI_COMPATIBLE")}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2"
                >
                  <option value="LOCAL_GROUNDED">LOCAL_GROUNDED（纯 Go 内嵌零依赖安全引擎）</option>
                  <option value="OPENAI_COMPATIBLE">OPENAI_COMPATIBLE（对接外部 OpenAI/DeepSeek/Qwen API）</option>
                </select>
              </label>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="block">
                  <span className="text-slate-600">FAST 极速模型</span>
                  <input
                    disabled={!isAdmin}
                    value={fastModel}
                    onChange={(e) => setFastModel(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">REASONING 推理模型</span>
                  <input
                    disabled={!isAdmin}
                    value={reasoningModel}
                    onChange={(e) => setReasoningModel(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">CODING 代码模型</span>
                  <input
                    disabled={!isAdmin}
                    value={codingModel}
                    onChange={(e) => setCodingModel(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px]"
                  />
                </label>
              </div>

              {providerMode === "OPENAI_COMPATIBLE" && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-slate-600">API Base URL</span>
                    <input
                      disabled={!isAdmin}
                      value={apiBaseUrl}
                      onChange={(e) => setApiBaseUrl(e.target.value)}
                      placeholder="https://api.openai.com/v1"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[11px]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-600">API Key ({gwCfgQuery.data?.data.config.apiKeyMasked || "未设置"})</span>
                    <input
                      type="password"
                      disabled={!isAdmin}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder="sk-..."
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-[11px]"
                    />
                  </label>
                </div>
              )}

              <label className="flex items-center gap-2 font-semibold text-indigo-900 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={piiEnabled}
                  onChange={(e) => setPiiEnabled(e.target.checked)}
                />
                <span>{isZh ? "启用出境前 PII 实时脱敏（手机号 / 邮箱 / 身份证 / API 密钥）" : "Enable Real-Time PII Redaction"}</span>
              </label>

              {isAdmin && (
                <div className="flex justify-end pt-2 border-t border-slate-100">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>{isZh ? "保存网关配置" : "Save Gateway Config"}</span>
                  </button>
                </div>
              )}
            </FormlessCard>
          </form>

          <FormlessCard
            className="lg:col-span-6 p-5 space-y-3.5 text-xs"
            title={isZh ? "PII 实时脱敏与三级路由在线演练" : "Live PII Scrubbing & Tier Router Test"}
          >
            <div className="flex gap-2">
              {(["FAST", "REASONING", "CODING"] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTestTier(tier)}
                  className={`rounded-lg px-3 py-1.5 font-mono font-bold cursor-pointer ${
                    testTier === tier ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {tier}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={testPrompt}
              onChange={(e) => setTestPrompt(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
            />
            <button
              type="button"
              disabled={compRunning}
              onClick={() => void handleTestComplete()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white hover:bg-indigo-600 cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{compRunning ? "执行中..." : "执行脱敏路由推理"}</span>
            </button>

            {compRes && (
              <div className="space-y-2.5 rounded-xl bg-slate-50 p-3.5 ring-1 ring-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-mono font-bold text-indigo-700">
                    {compRes.tier} → {compRes.selectedModel} ({compRes.elapsedMs}ms)
                  </span>
                  <StatusBadge tone={compRes.piiAudit.redactionCount > 0 ? "ok" : "neutral"}>
                    已脱敏 {compRes.piiAudit.redactionCount} 项敏感信息
                  </StatusBadge>
                </div>
                <div className="rounded-lg bg-amber-50 p-2.5 font-mono text-[11px] text-amber-900 ring-1 ring-amber-200">
                  <div className="font-bold mb-0.5">出境前脱敏文本：</div>
                  {compRes.redactedPrompt}
                </div>
                <div className="rounded-lg bg-white p-2.5 text-slate-800 whitespace-pre-wrap ring-1 ring-slate-200">
                  {compRes.outputText}
                </div>
              </div>
            )}
          </FormlessCard>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: ZERO-PRIVILEGE MCP TOOLS & L2 HITL HUMAN APPROVAL QUEUE        */}
      {/* ===================================================================== */}
      {tab === "mcp" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          <FormlessCard
            className="lg:col-span-6 p-5 space-y-3 text-xs"
            title={isZh ? "零特权 MCP 工具目录 (透传 PermissionEnvelope)" : "Zero-Privilege MCP Tool Catalog"}
            subtitle={isZh ? "L0 只读直通 · L1 协同直通 · L2 高危操作强制拦截进入人工 HITL 二次确认" : "L0/L1 execute within caller RBAC; L2 requires HITL confirmation"}
          >
            <div className="space-y-2">
              {tools.map((tl) => (
                <button
                  key={tl.name}
                  type="button"
                  onClick={() => {
                    setSelectedTool(tl.name);
                    setToolArgsStr(tl.sampleArgsJson);
                    setMcpRes(null);
                  }}
                  className={`w-full rounded-xl p-3 text-left ring-1 transition cursor-pointer space-y-1 ${
                    selectedTool === tl.name ? "bg-violet-50 ring-2 ring-violet-600" : "bg-slate-50/80 ring-slate-200 hover:bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <code className="font-mono font-bold text-slate-900">{tl.name}</code>
                    <StatusBadge
                      tone={tl.riskTier === "L2_HITL" ? "error" : tl.riskTier === "L1_COLLAB" ? "warn" : "ok"}
                    >
                      {tl.riskTier}
                    </StatusBadge>
                  </div>
                  <div className="text-[11px] text-slate-600">{isZh ? tl.descriptionZh : tl.descriptionEn}</div>
                </button>
              ))}
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-3">
              <div className="font-bold text-slate-800">调用参数 JSON ({selectedTool})</div>
              <textarea
                rows={3}
                value={toolArgsStr}
                onChange={(e) => setToolArgsStr(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 font-mono text-[11px]"
              />
              <button
                type="button"
                disabled={mcpRunning}
                onClick={() => void handleInvokeMCP()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-4 py-2 font-semibold text-white hover:bg-violet-700 cursor-pointer"
              >
                <Bot className="h-4 w-4" />
                <span>{mcpRunning ? "执行中..." : "以当前用户权限信封调用 MCP 工具"}</span>
              </button>

              {mcpRes && (
                <div
                  className={`rounded-xl p-3 font-mono text-[11px] ring-1 space-y-1 ${
                    mcpRes.status === "AWAITING_HITL_APPROVAL"
                      ? "bg-amber-50 text-amber-950 ring-amber-200"
                      : "bg-emerald-50 text-emerald-950 ring-emerald-200"
                  }`}
                >
                  <div className="font-bold">
                    {mcpRes.status} · {mcpRes.auditNote}
                  </div>
                  <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-all text-[10px]">
                    {JSON.stringify(mcpRes.output ?? mcpRes.approvalRecord, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          </FormlessCard>

          <FormlessCard
            className="lg:col-span-6 p-5 space-y-3 text-xs"
            title={isZh ? `L2 高危工具 HITL 人工二次确认队列 (${approvals.length})` : `L2 HITL Approval Queue (${approvals.length})`}
            subtitle={isZh ? "AI 代理调用高危变更或 CMDB 暂存工具时自动挂起，等待运维人员审阅参数并批准执行" : "Mandatory human approval gate for L2 high-risk AI actions"}
          >
            {approvals.length === 0 ? (
              <div className="rounded-xl bg-slate-50 p-8 text-center text-slate-400">
                {isZh ? "暂无 HITL 审批记录；可在左侧选择 L2_HITL 工具点击调用体验人工拦截闭环。" : "No HITL approvals yet."}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-1">
                {approvals.map((ap) => (
                  <div key={ap.id} className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <ShieldAlert className="h-4 w-4 text-rose-600" />
                        <code className="font-mono font-bold text-slate-900">{ap.toolName}</code>
                      </div>
                      <StatusBadge
                        tone={ap.status === "EXECUTED" ? "ok" : ap.status === "REJECTED" ? "error" : "warn"}
                      >
                        {ap.status}
                      </StatusBadge>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      发起人：<strong>{ap.callerName}</strong> · {ap.createdAtUtc.slice(0, 19).replace("T", " ")}Z
                    </div>
                    <pre className="rounded-lg bg-white p-2 font-mono text-[10px] text-slate-700 whitespace-pre-wrap break-all ring-1 ring-slate-200">
                      {JSON.stringify(ap.args, null, 2)}
                    </pre>
                    {ap.status === "PENDING" && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleDecideHITL(ap.id, true)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{isZh ? "人工批准并执行 (Approve)" : "Approve & Execute"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDecideHITL(ap.id, false)}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>{isZh ? "驳回拦截" : "Reject"}</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </FormlessCard>
        </div>
      )}
    </div>
  );
}
