import { useEffect, useRef } from "react";
import { Graph } from "@antv/g6";
import { resolveI18nText, type SupportedLocale } from "@opsplatform/formless-ui";
import type { CMDBTopologyEdgeDTO, CMDBTopologyNodeDTO } from "@opsplatform/api-client";
import { getClassIconDataURI } from "./cmdbIcons";

export type TopologyLayoutKind = "impact" | "force" | "root-top";
export type TopologyDirection = "up" | "right" | "down" | "left";
export type TopologyRoutingKind = "direct" | "orthogonal" | "avoid-nodes";
export type TopologyDragMode = "select" | "pan";

const LAYER_ORDER_TOP_DOWN = ["BUSINESS_SERVICE", "APPLICATION", "MIDDLEWARE", "INFRASTRUCTURE"] as const;

const LAYER_STYLES: Record<string, { stroke: string; halo: string; icon: string }> = {
  BUSINESS_SERVICE: { stroke: "#0f766e", halo: "rgba(13, 148, 136, 0.16)", icon: "#0f766e" },
  APPLICATION: { stroke: "#2563eb", halo: "rgba(37, 99, 235, 0.14)", icon: "#1d4ed8" },
  MIDDLEWARE: { stroke: "#65a30d", halo: "rgba(101, 163, 13, 0.17)", icon: "#4d7c0f" },
  INFRASTRUCTURE: { stroke: "#475569", halo: "rgba(100, 116, 139, 0.16)", icon: "#334155" },
};

export interface G6TopologyCanvasProps {
  nodes: CMDBTopologyNodeDTO[];
  edges: CMDBTopologyEdgeDTO[];
  locale: SupportedLocale;
  selectedNodeId: number | null;
  impactedNodeIds: Set<number>;
  impactedEdgeIds: Set<number>;
  hiddenClassKeys: Set<string>;
  layoutKind: TopologyLayoutKind;
  direction: TopologyDirection;
  routingKind: TopologyRoutingKind;
  dragMode: TopologyDragMode;
  onSelectNode: (ciId: number) => void;
  onDoubleClickNode?: (ciId: number) => void;
  centerNodeId?: number | null;
  fitTrigger: number;
}

export function G6TopologyCanvas({
  nodes,
  edges,
  locale,
  selectedNodeId,
  impactedNodeIds,
  impactedEdgeIds,
  hiddenClassKeys,
  layoutKind,
  direction,
  routingKind,
  dragMode,
  onSelectNode,
  onDoubleClickNode,
  centerNodeId,
  fitTrigger,
}: G6TopologyCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const graphRef = useRef<Graph | null>(null);
  const onSelectRef = useRef(onSelectNode);
  onSelectRef.current = onSelectNode;
  const onDoubleClickRef = useRef(onDoubleClickNode);
  onDoubleClickRef.current = onDoubleClickNode;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Apply Show/Hide class filter
    const visibleNodes = nodes.filter((n) => !hiddenClassKeys.has(n.classKey));
    const visibleNodeIDSet = new Set(visibleNodes.map((n) => n.id));
    const visibleEdges = edges.filter(
      (e) => visibleNodeIDSet.has(e.sourceCiId) && visibleNodeIDSet.has(e.targetCiId),
    );

    const width = Math.max(el.clientWidth || 760, 320);
    const height = 520;
    const hasImpactSelection = selectedNodeId !== null;

    // Group visible nodes by swimlane layer
    const byLayer: Record<string, CMDBTopologyNodeDTO[]> = {
      BUSINESS_SERVICE: [],
      APPLICATION: [],
      MIDDLEWARE: [],
      INFRASTRUCTURE: [],
    };
    for (const n of visibleNodes) {
      const bucket = byLayer[n.layer] ?? byLayer.INFRASTRUCTURE;
      bucket.push(n);
    }

    // Determine tier order based on LayoutKind & Impact Direction (matching BMC Discovery screenshots!)
    // Impact UP: Infra at bottom -> Business Service at top (so impact flows UPWARD, like Screenshot 3)
    // Impact DOWN / Root-at-top: Business Service at top -> Infra at bottom
    // Impact RIGHT: Infra on left -> Business Service on right
    // Impact LEFT: Business Service on left -> Infra on right
    const isHorizontal = layoutKind === "impact" && (direction === "left" || direction === "right");
    let orderedLayers: string[] = [...LAYER_ORDER_TOP_DOWN];
    if (layoutKind === "impact") {
      if (direction === "down") {
        orderedLayers = [...LAYER_ORDER_TOP_DOWN].reverse();
      } else if (direction === "right") {
        orderedLayers = [...LAYER_ORDER_TOP_DOWN].reverse(); // Infra left -> Biz right
      }
      // direction === "up" keeps Business Service at top (y small), Infra at bottom (y large) so upward impact arrows point UP!
      // direction === "left" keeps Business Service on left (x small), Infra on right (x large) so leftward impact arrows point LEFT!
    }

    const activeLayers = orderedLayers.filter((l) => byLayer[l].length > 0);
    const posMap = new Map<number, { x: number; y: number }>();

    if (layoutKind !== "force") {
      if (!isHorizontal) {
        const yPad = 68;
        const rowSpacing =
          activeLayers.length > 1 ? (height - yPad * 2) / (activeLayers.length - 1) : 0;
        activeLayers.forEach((layer, rowIdx) => {
          const rowNodes = byLayer[layer];
          const y = activeLayers.length === 1 ? height / 2 : yPad + rowIdx * rowSpacing;
          const colStep = Math.min(205, (width - 110) / Math.max(rowNodes.length, 1));
          const startX = width / 2 - ((rowNodes.length - 1) * colStep) / 2;
          rowNodes.forEach((n, colIdx) => {
            posMap.set(n.id, { x: startX + colIdx * colStep, y });
          });
        });
      } else {
        const xPad = 92;
        const colSpacing =
          activeLayers.length > 1 ? (width - xPad * 2) / (activeLayers.length - 1) : 0;
        activeLayers.forEach((layer, colIdx) => {
          const colNodes = byLayer[layer];
          const x = activeLayers.length === 1 ? width / 2 : xPad + colIdx * colSpacing;
          const rowStep = Math.min(126, (height - 96) / Math.max(colNodes.length, 1));
          const startY = height / 2 - ((colNodes.length - 1) * rowStep) / 2;
          colNodes.forEach((n, rowIdx) => {
            posMap.set(n.id, { x, y: startY + rowIdx * rowStep });
          });
        });
      }
    }

    // Build AntV G6 v5 circular icon nodes with configured CI Class SVG icon on canvas!
    const g6Nodes = visibleNodes.map((n) => {
      const pos = posMap.get(n.id);
      const isTarget = selectedNodeId === n.id;
      const isImpacted = impactedNodeIds.has(n.id);
      const palette = LAYER_STYLES[n.layer] ?? LAYER_STYLES.INFRASTRUCTURE;
      const labelName = resolveI18nText(n.name, locale, n.ciCode);
      const shortName = labelName.length > 16 ? `${labelName.slice(0, 15)}…` : labelName;

      let stroke = palette.stroke;
      let haloColor = palette.halo;
      let iconColor = palette.icon;
      let lineWidth = 2;
      let opacity = 1;

      if (isTarget) {
        stroke = "#e11d48";
        haloColor = "rgba(225, 29, 72, 0.24)";
        iconColor = "#e11d48";
        lineWidth = 3;
      } else if (centerNodeId === n.id) {
        stroke = "#4f46e5";
        haloColor = "rgba(79, 70, 229, 0.24)";
        iconColor = "#4f46e5";
        lineWidth = 3;
      } else if (isImpacted) {
        stroke = "#d97706";
        haloColor = "rgba(217, 119, 6, 0.22)";
        iconColor = "#b45309";
        lineWidth = 2.6;
      } else if (hasImpactSelection) {
        opacity = 0.35;
      }

      const baseStyle: Record<string, unknown> = {
        size: 46,
        fill: "#ffffff",
        stroke,
        lineWidth,
        opacity,
        cursor: "pointer" as const,
        halo: true,
        haloStroke: haloColor,
        haloLineWidth: isTarget || isImpacted ? 22 : 16,
        haloStrokeOpacity: 1,
        iconSrc: getClassIconDataURI(n.iconKey, iconColor),
        iconWidth: 24,
        iconHeight: 24,
        labelText: `${shortName}\n${n.ciCode}`,
        labelPlacement: "bottom" as const,
        labelOffsetY: 10,
        labelFill: "#0f172a",
        labelFontSize: 11,
        labelFontWeight: isTarget || isImpacted ? 700 : 500,
        labelLineHeight: 14,
        labelTextAlign: "center" as const,
        labelBackground: true,
        labelBackgroundFill: "rgba(255,255,255,0.88)",
        labelBackgroundRadius: 6,
        labelPadding: [2, 6] as [number, number],
      };

      if (pos && layoutKind !== "force") {
        baseStyle.x = pos.x;
        baseStyle.y = pos.y;
      }

      return {
        id: String(n.id),
        style: baseStyle,
      };
    });

    // Edge type based on Relationship Routing setting (Direct / Orthogonal / Avoid nodes)
    let edgeType = "cubic-vertical";
    if (routingKind === "direct") {
      edgeType = "line";
    } else if (routingKind === "orthogonal") {
      edgeType = "polyline";
    } else {
      // avoid-nodes: smooth bezier curves tailored to flow orientation
      edgeType = layoutKind === "force" ? "quadratic" : isHorizontal ? "cubic-horizontal" : "cubic-vertical";
    }

    // Orient visual arrows along Impact Propagation flow (target -> source when Impact layout points upstream,
    // or standard dependency arrow when Root-at-top)
    const g6Edges = visibleEdges.map((e) => {
      const isImpactedEdge = impactedEdgeIds.has(e.id);
      const useReverseImpactArrow = layoutKind === "impact";
      const visualSource = useReverseImpactArrow ? String(e.targetCiId) : String(e.sourceCiId);
      const visualTarget = useReverseImpactArrow ? String(e.sourceCiId) : String(e.targetCiId);
      const edgeLabel = useReverseImpactArrow
        ? resolveI18nText(e.reverseLabel, locale, e.relKey)
        : resolveI18nText(e.forwardLabel, locale, e.relKey);

      const defaultStroke =
        e.relKey === "RUNS_ON" || e.relKey === "HOSTED_ON"
          ? "#2563eb"
          : e.relKey === "CONNECTS_TO"
            ? "#0d9488"
            : "#65a30d";

      return {
        id: `e-${e.id}`,
        source: visualSource,
        target: visualTarget,
        style: {
          stroke: isImpactedEdge ? "#e11d48" : defaultStroke,
          lineWidth: isImpactedEdge ? 2.6 : 1.4,
          lineDash: isImpactedEdge ? [6, 3] : undefined,
          opacity: hasImpactSelection && !isImpactedEdge ? 0.22 : 0.9,
          endArrow: true,
          endArrowSize: 7,
          router: routingKind === "orthogonal" ? { type: "orth" } : undefined,
          labelText: edgeLabel,
          labelFontSize: 10,
          labelFill: isImpactedEdge ? "#be123c" : "#475569",
          labelBackground: true,
          labelBackgroundFill: "#ffffff",
          labelBackgroundOpacity: 0.92,
          labelPadding: [1, 4] as [number, number],
        },
      };
    });

    if (graphRef.current) {
      graphRef.current.destroy();
      graphRef.current = null;
    }

    const behaviors =
      dragMode === "pan"
        ? ["drag-canvas", "zoom-canvas"]
        : ["drag-canvas", "zoom-canvas", "drag-element"];

    const graph = new Graph({
      container: el,
      width,
      height,
      autoFit: "view",
      padding: [36, 40, 44, 40],
      data: {
        nodes: g6Nodes,
        edges: g6Edges,
      },
      layout:
        layoutKind === "force"
          ? {
              type: "d3-force",
              preventOverlap: true,
              nodeSize: 82,
              link: { distance: 145 },
              manyBody: { strength: -420 },
            }
          : undefined,
      node: {
        type: "circle",
      },
      edge: {
        type: edgeType,
      },
      behaviors,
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

    graph.on("node:dblclick", (evt) => {
      const target = (evt as { target?: { id?: string } }).target;
      const rawId = target?.id;
      if (rawId) {
        const parsed = Number(rawId);
        if (!Number.isNaN(parsed) && onDoubleClickRef.current) {
          onDoubleClickRef.current(parsed);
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
  }, [
    nodes,
    edges,
    locale,
    selectedNodeId,
    impactedNodeIds,
    impactedEdgeIds,
    hiddenClassKeys,
    layoutKind,
    direction,
    routingKind,
    dragMode,
    centerNodeId,
    fitTrigger,
  ]);

  return (
    <div
      ref={containerRef}
      className="h-[520px] w-full bg-gradient-to-b from-slate-50/70 to-white overflow-hidden"
    />
  );
}
