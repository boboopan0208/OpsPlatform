import { useEffect, useRef } from "react";
import { Graph } from "@antv/g6";
import { resolveI18nText, type SupportedLocale } from "@opsplatform/formless-ui";
import type { CMDBTopologyEdgeDTO, CMDBTopologyNodeDTO } from "@opsplatform/api-client";

const LAYER_ORDER = ["BUSINESS_SERVICE", "APPLICATION", "MIDDLEWARE", "INFRASTRUCTURE"] as const;

const LAYER_COLORS: Record<string, { fill: string; stroke: string; badge: string }> = {
  BUSINESS_SERVICE: { fill: "#eef2ff", stroke: "#4f46e5", badge: "#4338ca" },
  APPLICATION: { fill: "#f0f9ff", stroke: "#0284c7", badge: "#0369a1" },
  MIDDLEWARE: { fill: "#ecfdf5", stroke: "#059669", badge: "#047857" },
  INFRASTRUCTURE: { fill: "#f8fafc", stroke: "#475569", badge: "#334155" },
};

export interface G6TopologyCanvasProps {
  nodes: CMDBTopologyNodeDTO[];
  edges: CMDBTopologyEdgeDTO[];
  locale: SupportedLocale;
  selectedNodeId: number | null;
  impactedNodeIds: Set<number>;
  impactedEdgeIds: Set<number>;
  onSelectNode: (ciId: number) => void;
  fitTrigger: number;
}

export function G6TopologyCanvas({
  nodes,
  edges,
  locale,
  selectedNodeId,
  impactedNodeIds,
  impactedEdgeIds,
  onSelectNode,
  fitTrigger,
}: G6TopologyCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const onSelectRef = useRef(onSelectNode);
  onSelectRef.current = onSelectNode;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const width = Math.max(el.clientWidth || 760, 320);
    const height = 470;

    // Group nodes into architectural swimlanes
    const byLayer: Record<string, CMDBTopologyNodeDTO[]> = {
      BUSINESS_SERVICE: [],
      APPLICATION: [],
      MIDDLEWARE: [],
      INFRASTRUCTURE: [],
    };
    for (const n of nodes) {
      const bucket = byLayer[n.layer] ?? byLayer.INFRASTRUCTURE;
      bucket.push(n);
    }

    const activeLayers = LAYER_ORDER.filter((l) => byLayer[l].length > 0);
    const rowSpacing = activeLayers.length > 1 ? (height - 96) / (activeLayers.length - 1) : 0;
    const hasImpactSelection = selectedNodeId !== null;

    const g6Nodes = activeLayers.flatMap((layer, rowIdx) => {
      const rowNodes = byLayer[layer];
      const y = activeLayers.length === 1 ? height / 2 : 52 + rowIdx * rowSpacing;
      const colStep = Math.min(220, (width - 100) / Math.max(rowNodes.length, 1));
      const startX = width / 2 - ((rowNodes.length - 1) * colStep) / 2;

      return rowNodes.map((n, colIdx) => {
        const isTarget = selectedNodeId === n.id;
        const isImpacted = impactedNodeIds.has(n.id);
        const palette = LAYER_COLORS[n.layer] ?? LAYER_COLORS.INFRASTRUCTURE;
        const labelName = resolveI18nText(n.name, locale, n.ciCode);
        const shortName = labelName.length > 16 ? `${labelName.slice(0, 15)}…` : labelName;

        let fill = palette.fill;
        let stroke = palette.stroke;
        let lineWidth = 1.6;
        let opacity = 1;

        if (isTarget) {
          fill = "#fff1f2";
          stroke = "#e11d48";
          lineWidth = 3;
        } else if (isImpacted) {
          fill = "#fffbeb";
          stroke = "#d97706";
          lineWidth = 2.6;
        } else if (hasImpactSelection) {
          opacity = 0.35;
        }

        return {
          id: String(n.id),
          style: {
            x: startX + colIdx * colStep,
            y,
            size: [176, 54] as [number, number],
            radius: 12,
            fill,
            stroke,
            lineWidth,
            opacity,
            cursor: "pointer" as const,
            shadowColor: isTarget ? "rgba(225,29,72,0.28)" : isImpacted ? "rgba(217,119,6,0.22)" : "rgba(15,23,42,0.06)",
            shadowBlur: isTarget || isImpacted ? 14 : 6,
            labelText: `${shortName}\n${n.ciCode}`,
            labelPlacement: "center" as const,
            labelFill: "#0f172a",
            labelFontSize: 11,
            labelFontWeight: isTarget || isImpacted ? 700 : 500,
            labelLineHeight: 15,
            labelTextAlign: "center" as const,
          },
        };
      });
    });

    const g6Edges = edges.map((e) => {
      const isImpactedEdge = impactedEdgeIds.has(e.id);
      const edgeLabel = resolveI18nText(e.forwardLabel, locale, e.relKey);
      return {
        id: `e-${e.id}`,
        source: String(e.sourceCiId),
        target: String(e.targetCiId),
        style: {
          stroke: isImpactedEdge ? "#e11d48" : "#94a3b8",
          lineWidth: isImpactedEdge ? 2.6 : 1.3,
          lineDash: isImpactedEdge ? [6, 3] : undefined,
          opacity: hasImpactSelection && !isImpactedEdge ? 0.25 : 0.95,
          endArrow: true,
          endArrowSize: 7,
          labelText: edgeLabel,
          labelFontSize: 10,
          labelFill: isImpactedEdge ? "#be123c" : "#64748b",
          labelBackground: true,
          labelBackgroundFill: "#ffffff",
          labelBackgroundOpacity: 0.9,
          labelPadding: [2, 5] as [number, number],
        },
      };
    });

    if (graphRef.current) {
      graphRef.current.destroy();
      graphRef.current = null;
    }

    const graph = new Graph({
      container: el,
      width,
      height,
      autoFit: "view",
      padding: [24, 24, 24, 24],
      data: {
        nodes: g6Nodes,
        edges: g6Edges,
      },
      node: {
        type: "rect",
      },
      edge: {
        type: "cubic-vertical",
      },
      behaviors: ["drag-canvas", "zoom-canvas", "drag-element"],
    });

    graph.on("node:click", (evt) => {
      const target = (evt as { target?: { id?: string } }).target;
      const rawId = target?.id;
      if (rawId) {
        const parsed = Number(rawId);
        if (!Number.isNaN(parsed)) {
          onSelectRef.current(parsed);
        }
      }
    });

    void graph.render();
    graphRef.current = graph;

    return () => {
      if (graphRef.current) {
        graphRef.current.destroy();
        graphRef.current = null;
      }
    };
  }, [nodes, edges, locale, selectedNodeId, impactedNodeIds, impactedEdgeIds, fitTrigger]);

  return (
    <div
      ref={containerRef}
      className="h-[470px] w-full rounded-2xl bg-gradient-to-b from-slate-50/90 to-white ring-1 ring-slate-200/80 overflow-hidden"
    />
  );
}
