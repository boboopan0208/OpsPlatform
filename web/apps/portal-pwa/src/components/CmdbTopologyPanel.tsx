import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Flame,
  GitBranch,
  Layers,
  Maximize2,
  Network,
  PlusCircle,
  RotateCcw,
  ShieldAlert,
} from "lucide-react";
import { BilingualText, FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createCmdbCI,
  createCmdbRelation,
  fetchCmdbClasses,
  fetchCmdbImpact,
  fetchCmdbRelClasses,
  fetchCmdbTopology,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";
import { G6TopologyCanvas } from "./G6TopologyCanvas";

type CmdbSubTab = "canvas" | "model" | "create";

export function CmdbTopologyPanel() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { locale, accessToken } = useShellStore();

  const [subTab, setSubTab] = useState<CmdbSubTab>("canvas");
  const [selectedCI, setSelectedCI] = useState<number | null>(null);
  const [fitTrigger, setFitTrigger] = useState(0);

  // Create CI & Relation form states
  const [newCICode, setNewCICode] = useState("APP-NOTIFY-01");
  const [newClassKey, setNewClassKey] = useState("Application");
  const [newNameZh, setNewNameZh] = useState("告警通知微服务");
  const [newNameEn, setNewNameEn] = useState("Alert Notification Service");
  const [newCustomJson, setNewCustomJson] = useState('{"runtime_lang":"Go 1.24","replicas":3}');
  const [relKey, setRelKey] = useState("DEPENDS_ON");
  const [srcCI, setSrcCI] = useState<number>(3210);
  const [dstCI, setDstCI] = useState<number>(3201);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const topoQuery = useQuery({
    queryKey: ["cmdb-topology", accessToken],
    queryFn: () => fetchCmdbTopology(accessToken!),
    enabled: Boolean(accessToken),
  });

  const classesQuery = useQuery({
    queryKey: ["cmdb-classes", accessToken],
    queryFn: () => fetchCmdbClasses(accessToken!),
    enabled: Boolean(accessToken),
  });

  const relClassesQuery = useQuery({
    queryKey: ["cmdb-rel-classes", accessToken],
    queryFn: () => fetchCmdbRelClasses(accessToken!),
    enabled: Boolean(accessToken),
  });

  const impactQuery = useQuery({
    queryKey: ["cmdb-impact", accessToken, selectedCI],
    queryFn: () => fetchCmdbImpact(accessToken!, selectedCI!, 5),
    enabled: Boolean(accessToken) && selectedCI !== null,
  });

  const graph = topoQuery.data?.data.graph;
  const impact = impactQuery.data?.data.result;
  const classes = classesQuery.data?.data.classes ?? [];
  const relClasses = relClassesQuery.data?.data.relClasses ?? [];

  const impactedNodeIds = useMemo(
    () => new Set((impact?.impactedNodes ?? []).map((n) => n.ciId)),
    [impact],
  );
  const impactedEdgeIds = useMemo(
    () => new Set(impact?.impactedEdgeIds ?? []),
    [impact],
  );

  const handleCreateCI = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setFeedback(null);
    try {
      const parsedCustom = JSON.parse(newCustomJson || "{}") as Record<string, unknown>;
      const res = await createCmdbCI(accessToken, {
        ciCode: newCICode,
        classKey: newClassKey,
        name: { "zh-CN": newNameZh, "en-US": newNameEn },
        customFields: parsedCustom,
      });
      setFeedback({ ok: true, msg: `Created CI ${res.data.item.ciCode} (#${res.data.item.id})` });
      void queryClient.invalidateQueries({ queryKey: ["cmdb-topology"] });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : "Failed" });
    }
  };

  const handleCreateRelation = async (overrideRel?: { relKey: string; sourceCiId: number; targetCiId: number }) => {
    if (!accessToken) return;
    setFeedback(null);
    try {
      const payload = overrideRel ?? { relKey, sourceCiId: srcCI, targetCiId: dstCI };
      const res = await createCmdbRelation(accessToken, payload);
      setFeedback({ ok: true, msg: `Created relation ${res.data.relation.relKey} (#${res.data.relation.id}) & refreshed 5-hop closure.` });
      void queryClient.invalidateQueries({ queryKey: ["cmdb-topology"] });
      void queryClient.invalidateQueries({ queryKey: ["cmdb-impact"] });
    } catch (err) {
      setFeedback({ ok: false, msg: err instanceof Error ? err.message : "Relation rejected" });
    }
  };

  const dbNode = graph?.nodes.find((n) => n.ciCode === "DB-PG-CORE");
  const vmNode = graph?.nodes.find((n) => n.ciCode === "VM-SH-DB-01");

  return (
    <div className="space-y-5">
      {/* Header + Sub-tabs */}
      <FormlessCard
        title={
          <div className="flex flex-wrap items-center gap-2">
            <Network className="h-4 w-4 text-indigo-600" />
            <span>{t("cmdb.title")}</span>
          </div>
        }
        subtitle={t("cmdb.subtitle")}
        headerRight={
          graph && (
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusBadge tone="info">{t("cmdb.nodesCount", { count: graph.nodes.length })}</StatusBadge>
              <StatusBadge tone="neutral">{t("cmdb.edgesCount", { count: graph.edges.length })}</StatusBadge>
              <StatusBadge tone="ok">{t("cmdb.closureCount", { count: graph.closureCount })}</StatusBadge>
            </div>
          )
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            {(
              [
                { key: "canvas", label: t("cmdb.tabCanvas"), icon: <Network className="h-3.5 w-3.5" /> },
                { key: "model", label: t("cmdb.tabModel"), icon: <GitBranch className="h-3.5 w-3.5" /> },
                { key: "create", label: t("cmdb.tabCreate"), icon: <PlusCircle className="h-3.5 w-3.5" /> },
              ] as const
            ).map((tb) => (
              <button
                key={tb.key}
                type="button"
                onClick={() => setSubTab(tb.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  subTab === tb.key ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tb.icon}
                <span>{tb.label}</span>
              </button>
            ))}
          </div>

          {subTab === "canvas" && (
            <div className="flex flex-wrap items-center gap-2">
              {dbNode && (
                <button
                  type="button"
                  onClick={() => setSelectedCI(dbNode.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 cursor-pointer"
                >
                  <Flame className="h-3.5 w-3.5 text-amber-600" />
                  <span>{t("cmdb.quickImpactDb")}</span>
                </button>
              )}
              {vmNode && (
                <button
                  type="button"
                  onClick={() => setSelectedCI(vmNode.id)}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-800 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                >
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-600" />
                  <span>{t("cmdb.quickImpactVm")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setFitTrigger((v) => v + 1)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span>{t("cmdb.fitView")}</span>
              </button>
              {selectedCI !== null && (
                <button
                  type="button"
                  onClick={() => setSelectedCI(null)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t("cmdb.clearHighlight")}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Sub-tab 1: AntV G6 v5 Layered Canvas + Impact Analysis */}
        {subTab === "canvas" && graph && (
          <div className="mt-4 space-y-4">
            {/* Swimlane Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />{t("cmdb.layers.BUSINESS_SERVICE")}</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />{t("cmdb.layers.APPLICATION")}</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />{t("cmdb.layers.MIDDLEWARE")}</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-500" />{t("cmdb.layers.INFRASTRUCTURE")}</span>
              </div>
              <span>{t("cmdb.clickNodeHint")}</span>
            </div>

            <G6TopologyCanvas
              nodes={graph.nodes}
              edges={graph.edges}
              locale={locale}
              selectedNodeId={selectedCI}
              impactedNodeIds={impactedNodeIds}
              impactedEdgeIds={impactedEdgeIds}
              onSelectNode={(id) => setSelectedCI(id)}
              fitTrigger={fitTrigger}
            />

            {/* Live Impact Analysis & Hybrid CI Inspector */}
            {impact && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 rounded-2xl bg-slate-50/90 p-4 ring-1 ring-slate-200/70">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold text-slate-900">{t("cmdb.impactTitle")}</h3>
                      <p className="text-[11px] text-slate-500">
                        {t("cmdb.impactSubtitle", {
                          code: impact.targetCi.ciCode,
                          ms: impact.closureQueryLatencyMs.toFixed(2),
                          rec: impact.recursiveVerifiedCount,
                        })}
                      </p>
                    </div>
                    <StatusBadge tone={impact.impactedNodes.length > 0 ? "warn" : "ok"}>
                      {impact.impactedNodes.length} Upstream
                    </StatusBadge>
                  </div>

                  {impact.impactedNodes.length === 0 ? (
                    <div className="rounded-xl bg-white p-3 text-xs text-slate-500 ring-1 ring-slate-200/60">
                      {t("cmdb.noUpstream")}
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {impact.impactedNodes.map((n) => (
                        <div
                          key={n.ciId}
                          className="flex items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-amber-200/70"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <BilingualText value={n.name} locale={locale} className="font-semibold text-slate-900 truncate" />
                              <code className="text-[10px] text-slate-500">{n.ciCode}</code>
                            </div>
                            <div className="font-mono text-[10px] text-slate-400">{n.classPath}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                              {t("cmdb.hopLabel", { depth: n.depth })}
                            </span>
                            <span className="rounded bg-rose-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-rose-700">
                              {t("cmdb.scoreLabel", { score: n.impactScore.toFixed(2) })}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900">{t("cmdb.hybridAttrs")}</h3>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                      <code className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-indigo-700">
                        {impact.targetCi.classPath}
                      </code>
                      <span className="rounded bg-white px-2 py-0.5 text-slate-600 ring-1 ring-slate-200">
                        {impact.targetCi.envTier} · {impact.targetCi.siteRegion}
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-slate-500">{t("cmdb.inheritedTraits")}</div>
                    <div className="flex flex-wrap gap-1.5">
                      {impact.targetCi.traits.map((tr) => (
                        <span key={tr} className="rounded-lg bg-emerald-50 px-2 py-0.5 font-mono text-[11px] text-emerald-700 ring-1 ring-emerald-200/70">
                          +{tr}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white p-3 ring-1 ring-slate-200/70">
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {Object.entries(impact.targetCi.customFields ?? {}).map(([k, v]) => (
                        <div key={k} className="rounded-lg bg-slate-50 px-2.5 py-1.5">
                          <div className="font-mono text-[10px] text-slate-400">{k}</div>
                          <div className="font-semibold text-slate-800 truncate">{String(v)}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sub-tab 2: OO Class Hierarchy & First-Class Relationship Rules */}
        {subTab === "model" && (
          <div className="mt-4 space-y-5">
            <div>
              <h3 className="mb-2.5 text-xs font-bold text-slate-800">{t("cmdb.classesTitle")}</h3>
              <div className="space-y-2">
                {classes.map((cls) => {
                  const depth = Math.max(0, cls.classPath.split("/").filter(Boolean).length - 1);
                  return (
                    <div
                      key={cls.id}
                      style={{ marginLeft: `${depth * 16}px` }}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50/90 px-3.5 py-2.5 text-xs ring-1 ring-slate-200/70"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Layers className="h-3.5 w-3.5 text-indigo-600" />
                        <BilingualText value={cls.displayName} locale={locale} className="font-semibold text-slate-900" />
                        <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] text-indigo-700 ring-1 ring-slate-200">
                          {cls.classPath}
                        </code>
                        <StatusBadge tone={cls.isAbstract ? "neutral" : "ok"}>
                          {cls.isAbstract ? t("cmdb.abstractTag") : t("cmdb.concreteTag")}
                        </StatusBadge>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {cls.inheritedTraits.map((tr) => (
                          <span key={tr} className="rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700">
                            {tr}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="mb-2.5 text-xs font-bold text-slate-800">{t("cmdb.relClassesTitle")}</h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {relClasses.map((rc) => (
                  <div key={rc.id} className="rounded-xl bg-slate-50/90 p-3.5 text-xs ring-1 ring-slate-200/70 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-900">{rc.relKey}</span>
                      <StatusBadge tone="info">{rc.cardinality} · w={rc.impactWeight}</StatusBadge>
                    </div>
                    <div className="text-slate-600">
                      <BilingualText value={rc.forwardLabel} locale={locale} /> / <BilingualText value={rc.reverseLabel} locale={locale} /> ({rc.faultPropagation})
                    </div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {rc.sourceClassPath} → {rc.targetClassPath}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Sub-tab 3: Create CI & Test Relationship / Anti-Cycle Guard */}
        {subTab === "create" && (
          <div className="mt-4 space-y-4">
            {feedback && (
              <div
                className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs ring-1 ${
                  feedback.ok
                    ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
                    : "bg-rose-50 text-rose-800 ring-rose-200"
                }`}
              >
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span className="font-mono">{feedback.msg}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <form onSubmit={handleCreateCI} className="rounded-2xl bg-slate-50/90 p-4 ring-1 ring-slate-200/70 space-y-3">
                <h3 className="text-xs font-bold text-slate-900">{t("cmdb.createCiTitle")}</h3>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="text-xs">
                    <span className="text-slate-500">{t("cmdb.ciCode")}</span>
                    <input value={newCICode} onChange={(e) => setNewCICode(e.target.value)} className="mt-1 w-full rounded-xl bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200" />
                  </label>
                  <label className="text-xs">
                    <span className="text-slate-500">{t("cmdb.classKey")}</span>
                    <select value={newClassKey} onChange={(e) => setNewClassKey(e.target.value)} className="mt-1 w-full rounded-xl bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200">
                      {classes.filter((c) => !c.isAbstract).map((c) => (
                        <option key={c.classKey} value={c.classKey}>{c.classKey}</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-xs">
                    <span className="text-slate-500">{t("cmdb.nameZh")}</span>
                    <input value={newNameZh} onChange={(e) => setNewNameZh(e.target.value)} className="mt-1 w-full rounded-xl bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200" />
                  </label>
                  <label className="text-xs">
                    <span className="text-slate-500">{t("cmdb.nameEn")}</span>
                    <input value={newNameEn} onChange={(e) => setNewNameEn(e.target.value)} className="mt-1 w-full rounded-xl bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200" />
                  </label>
                </div>
                <label className="block text-xs">
                  <span className="text-slate-500">{t("cmdb.customJson")}</span>
                  <input value={newCustomJson} onChange={(e) => setNewCustomJson(e.target.value)} className="mt-1 w-full rounded-xl bg-white px-3 py-1.5 font-mono text-xs ring-1 ring-slate-200" />
                </label>
                <button type="submit" className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer">
                  {t("cmdb.createCiBtn")}
                </button>
              </form>

              <div className="rounded-2xl bg-slate-50/90 p-4 ring-1 ring-slate-200/70 space-y-3">
                <h3 className="text-xs font-bold text-slate-900">{t("cmdb.createRelTitle")}</h3>
                <div className="space-y-2.5">
                  <label className="block text-xs">
                    <span className="text-slate-500">{t("cmdb.relType")}</span>
                    <select value={relKey} onChange={(e) => setRelKey(e.target.value)} className="mt-1 w-full rounded-xl bg-white px-3 py-1.5 text-xs ring-1 ring-slate-200">
                      {relClasses.map((rc) => (
                        <option key={rc.relKey} value={rc.relKey}>{rc.relKey} ({rc.cardinality})</option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="text-xs">
                      <span className="text-slate-500">{t("cmdb.sourceCi")}</span>
                      <select value={srcCI} onChange={(e) => setSrcCI(Number(e.target.value))} className="mt-1 w-full rounded-xl bg-white px-2.5 py-1.5 text-xs ring-1 ring-slate-200">
                        {(graph?.nodes ?? []).map((n) => (
                          <option key={n.id} value={n.id}>{n.ciCode}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs">
                      <span className="text-slate-500">{t("cmdb.targetCi")}</span>
                      <select value={dstCI} onChange={(e) => setDstCI(Number(e.target.value))} className="mt-1 w-full rounded-xl bg-white px-2.5 py-1.5 text-xs ring-1 ring-slate-200">
                        {(graph?.nodes ?? []).map((n) => (
                          <option key={n.id} value={n.id}>{n.ciCode}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCreateRelation()}
                    className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
                  >
                    {t("cmdb.createRelBtn")}
                  </button>
                  {vmNode && graph?.nodes[0] && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleCreateRelation({
                          relKey: "DEPENDS_ON",
                          sourceCiId: vmNode.id,
                          targetCiId: graph.nodes[0].id,
                        })
                      }
                      className="rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                    >
                      {t("cmdb.testCycleBtn")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </FormlessCard>
    </div>
  );
}
