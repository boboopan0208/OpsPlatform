import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Code2,
  GitCompare,
  Rocket,
  ShieldCheck,
  Sparkles,
  Wand2,
  XCircle,
} from "lucide-react";
import { FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  fetchVibeSessions,
  generateVibeBundle,
  publishVibeSession,
  type VibeSessionDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

const PRESET_PROMPTS = [
  {
    label: "SSL 证书到期自动巡检与续签",
    prompt: "构建企业 SSL 证书到期前 30 天自动巡检、风险分流审批并触发自动续签 Webhook 的声明式运维应用",
  },
  {
    label: "高危 CVE 漏洞闭环整改",
    prompt: "构建高危安全漏洞 (CVE) 关联 CMDB 主机资产、自动分配安全负责人审批与闭环验证应用",
  },
  {
    label: "机房硬件例行维保巡检",
    prompt: "构建数据中心机房硬件维保巡检应用，含异常自动派单与标准审批流",
  },
];

export function VibecodingStudioPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken, profile, setActiveSection } = useShellStore();
  const isZh = locale === "zh-CN";
  const isAdmin = Boolean(
    profile?.bindings?.some((b) => b.roleCode === "TENANT_ADMIN" || b.roleCode === "SUPER_ADMIN"),
  );

  const [prompt, setPrompt] = useState(PRESET_PROMPTS[0].prompt);
  const [simulateSelfHeal, setSimulateSelfHeal] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [activeSession, setActiveSession] = useState<VibeSessionDTO | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ["vibe-sessions", accessToken],
    queryFn: () => fetchVibeSessions(accessToken!),
    enabled: Boolean(accessToken) && isAdmin,
  });

  const sessions = sessionsQuery.data?.data.sessions ?? [];
  const current = activeSession ?? sessions[0] ?? null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !prompt.trim()) return;
    setGenerating(true);
    setBanner(null);
    try {
      const res = await generateVibeBundle(accessToken, {
        prompt: prompt.trim(),
        simulateSelfHeal,
      });
      setActiveSession(res.data.session);
      setBanner(
        isZh
          ? `五道闸门全线绿灯通过！（触发自愈轮次：${res.data.session.healingRounds}/3，DB 沙箱零脏数据）。请审阅下方 Diff 后一键热发布。`
          : `All 5 Gates passed (healing rounds: ${res.data.session.healingRounds}). Review Diff to publish.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["vibe-sessions"] });
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Generate failed");
    } finally {
      setGenerating(false);
    }
  };

  const handlePublish = async (id: string) => {
    if (!accessToken) return;
    setPublishing(true);
    setBanner(null);
    try {
      const res = await publishVibeSession(accessToken, id);
      setActiveSession(res.data.session);
      setBanner(
        isZh
          ? `🚀 Gate 5 热切换发布成功！新流程 ${res.data.session.artifact.workflowKey} 已实时写入生产流程引擎，可立即在「流程引擎」设计器中查看或绑定至变更分类！`
          : `Published ${res.data.session.artifact.workflowKey} live into Workflow Engine!`,
      );
      void queryClient.invalidateQueries({ queryKey: ["vibe-sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["workflow-definitions"] });
    } catch (err) {
      setBanner(err instanceof Error ? err.message : "Publish failed");
    } finally {
      setPublishing(false);
    }
  };

  if (!isAdmin) {
    return (
      <FormlessCard className="p-8 text-center text-xs text-slate-600">
        {isZh ? "五道闸门 Vibecoding 工厂仅对租户管理员或超级管理员开放。" : "Admin role required for Vibecoding Studio."}
      </FormlessCard>
    );
  }

  return (
    <div className="space-y-4">
      {banner && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900 ring-1 ring-emerald-200">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setActiveSection("workflow")}
            className="rounded-lg bg-emerald-600 px-3 py-1 text-white hover:bg-emerald-700 cursor-pointer"
          >
            {isZh ? "前往流程设计器查看新发布流程 →" : "Open Workflow Studio →"}
          </button>
        </div>
      )}

      {/* Prompt Studio Box */}
      <form onSubmit={handleGenerate}>
        <FormlessCard
          className="p-5 space-y-3.5 text-xs"
          title={isZh ? "五道闸门 Vibecoding 声明式低代码应用工厂" : "Five-Gate Vibecoding Declarative Factory"}
          subtitle={
            isZh
              ? "自然语言描述新运维模块 → 符号表注入 → Schema/DAG Linter → Expr/双语补齐 → DB Rollback 零脏数据沙箱 → Diff 热发布"
              : "Natural language -> 5 deterministic gates -> zero-dirty-data sandbox -> hot publish"
          }
        >
          <div className="flex flex-wrap gap-1.5">
            {PRESET_PROMPTS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setPrompt(p.prompt)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                <span>{p.label}</span>
              </button>
            ))}
          </div>

          <textarea
            rows={3}
            required
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={isZh ? "用自然语言描述您需要新建的运维业务应用、字段与审批流..." : "Describe your ops module..."}
            className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={simulateSelfHeal}
                onChange={(e) => setSimulateSelfHeal(e.target.checked)}
              />
              <span>
                {isZh ? "开启自动自愈演示（故意注入 1 处双语缺失与非法表达式，验证 Gate 2/3 自动修复）" : "Demonstrate auto-healing round"}
              </span>
            </label>
            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-5 py-2.5 font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              <Wand2 className="h-4 w-4" />
              <span>{generating ? (isZh ? "五道闸门校验中..." : "Running 5 Gates...") : isZh ? "启动五道闸门生成与沙箱推演" : "Generate & Verify (5 Gates)"}</span>
            </button>
          </div>
        </FormlessCard>
      </form>

      {/* Active Session 5-Gate Pipeline + Visual Diff & Hot-Switch Publish */}
      {current && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
          {/* Left 7 cols: Five Gates Pipeline Visualization */}
          <FormlessCard
            className="lg:col-span-7 p-5 space-y-3 text-xs"
            title={isZh ? `五道闸门执行诊断 (自愈轮次: ${current.healingRounds}/3)` : `Five-Gate Pipeline`}
            headerRight={
              <StatusBadge tone={current.status === "PUBLISHED" ? "ok" : current.status === "FAILED" ? "error" : "info"}>
                {current.status}
              </StatusBadge>
            }
          >
            <ol className="space-y-2.5">
              {(current.gates ?? []).map((g) => (
                <li
                  key={g.gateNumber}
                  className={`rounded-2xl p-3.5 ring-1 space-y-1 ${
                    g.passed ? "bg-emerald-50/70 ring-emerald-200" : "bg-rose-50 ring-rose-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-slate-900">
                      {g.passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 text-rose-600 shrink-0" />
                      )}
                      <span>{g.gateName}</span>
                    </div>
                    <span className="font-mono text-[10px] text-slate-500">{g.durationMs} ms</span>
                  </div>
                  <p className="text-[11px] text-slate-700 pl-6">{g.summary}</p>
                </li>
              ))}
            </ol>
          </FormlessCard>

          {/* Right 5 cols: Gate 5 Visual Diff & Hot-Switch Publish + History */}
          <div className="lg:col-span-5 space-y-4">
            <FormlessCard
              className="p-5 space-y-3.5 text-xs"
              title={isZh ? "Gate 5 · 可视化变更 Diff 与一键热发布" : "Gate 5 · Visual Diff & Hot Publish"}
            >
              <div className="space-y-2">
                {current.diffEntries.map((d, i) => (
                  <div key={i} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200 space-y-1">
                    <div className="flex items-center gap-1.5">
                      <GitCompare className="h-3.5 w-3.5 text-indigo-600" />
                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 font-mono text-[9px] font-bold text-white">
                        +{d.action}
                      </span>
                      <code className="font-mono font-bold text-slate-800">{d.target}</code>
                    </div>
                    <div className="text-[11px] text-slate-600 pl-5">{d.after}</div>
                  </div>
                ))}
              </div>

              <details className="rounded-xl bg-slate-950 p-3 text-[10px] text-sky-200 font-mono">
                <summary className="cursor-pointer font-bold inline-flex items-center gap-1">
                  <Code2 className="h-3.5 w-3.5" />
                  <span>查看生成的 Bundle & Workflow JSON 契约</span>
                </summary>
                <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap break-all">
                  {JSON.stringify(current.artifact, null, 2)}
                </pre>
              </details>

              {current.status === "READY_FOR_DIFF" ? (
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => void handlePublish(current.id)}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 font-semibold text-white shadow-sm hover:bg-emerald-700 cursor-pointer"
                >
                  <Rocket className="h-4 w-4" />
                  <span>{publishing ? "热发布中..." : "确认 Diff 并热切换发布至生产流程引擎"}</span>
                </button>
              ) : (
                <div className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 py-2.5 font-semibold text-emerald-800 ring-1 ring-emerald-200">
                  <ShieldCheck className="h-4 w-4" />
                  <span>已热发布 ({current.publishedAtUtc?.slice(0, 19).replace("T", " ")}Z)</span>
                </div>
              )}
            </FormlessCard>

            {sessions.length > 1 && (
              <FormlessCard className="p-4 space-y-2 text-xs" title={isZh ? `历史生成会话 (${sessions.length})` : "Recent Sessions"}>
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveSession(s)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left ring-1 cursor-pointer ${
                      current.id === s.id ? "bg-indigo-50 ring-indigo-400" : "bg-slate-50 ring-slate-200 hover:bg-white"
                    }`}
                  >
                    <span className="truncate font-semibold text-slate-800">{s.targetBundleId}</span>
                    <StatusBadge tone={s.status === "PUBLISHED" ? "ok" : "info"}>{s.status}</StatusBadge>
                  </button>
                ))}
              </FormlessCard>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
