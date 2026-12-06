import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import dagre from "@dagrejs/dagre";
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Code2,
  CornerUpLeft,
  Forward,
  GitBranch,
  GitFork,
  GitMerge,
  LayoutGrid,
  ListChecks,
  Play,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  UserPlus,
  Webhook,
  XCircle,
  Zap,
} from "lucide-react";
import { FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  actOnWorkflowTask,
  fetchIncidentAssignees,
  fetchWorkflowDefinitions,
  fetchWorkflowInstanceDetail,
  fetchWorkflowInstances,
  fetchWorkflowTasks,
  publishWorkflowDefinition,
  resumeWorkflowCallback,
  testGojaSandbox,
  type GojaSandboxResultDTO,
  type WorkflowDAGDTO,
  type WorkflowDefinitionDTO,
  type WorkflowNodeSpecDTO,
  type WorkflowNodeType,
  type WorkflowUILayoutDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

interface StudioNodeData extends Record<string, unknown> {
  spec: WorkflowNodeSpecDTO;
  locale: "zh-CN" | "en-US";
  runtimeStatus?: "COMPLETED" | "ACTIVE" | "WAITING_CALLBACK" | "IDLE";
}

const NODE_STYLE_MAP: Record<
  WorkflowNodeType,
  { badge: string; border: string; bg: string; labelZh: string; labelEn: string }
> = {
  START: { badge: "bg-emerald-600 text-white", border: "border-emerald-400", bg: "bg-emerald-50", labelZh: "开始", labelEn: "START" },
  END: { badge: "bg-slate-800 text-white", border: "border-slate-400", bg: "bg-slate-100", labelZh: "结束", labelEn: "END" },
  APPROVAL: { badge: "bg-indigo-600 text-white", border: "border-indigo-400", bg: "bg-indigo-50", labelZh: "审批会签", labelEn: "APPROVAL" },
  CONDITION: { badge: "bg-amber-500 text-white", border: "border-amber-400", bg: "bg-amber-50", labelZh: "条件分流", labelEn: "CONDITION" },
  PARALLEL_SPLIT: { badge: "bg-sky-600 text-white", border: "border-sky-400", bg: "bg-sky-50", labelZh: "并行拆分", labelEn: "SPLIT" },
  PARALLEL_JOIN: { badge: "bg-cyan-600 text-white", border: "border-cyan-400", bg: "bg-cyan-50", labelZh: "并行汇聚", labelEn: "JOIN" },
  SUB_TASK: { badge: "bg-teal-600 text-white", border: "border-teal-400", bg: "bg-teal-50", labelZh: "拆分子任务", labelEn: "SUB_TASK" },
  CONNECTOR: { badge: "bg-violet-600 text-white", border: "border-violet-400", bg: "bg-violet-50", labelZh: "Webhook/Goja", labelEn: "CONNECTOR" },
  AI_AGENT: { badge: "bg-rose-600 text-white", border: "border-rose-400", bg: "bg-rose-50", labelZh: "AI 节点", labelEn: "AI_AGENT" },
};

function WorkflowNodeCard({ data, selected }: NodeProps<Node<StudioNodeData>>) {
  const { spec, locale, runtimeStatus } = data;
  const st = NODE_STYLE_MAP[spec.type] ?? NODE_STYLE_MAP.APPROVAL;
  const ringClass =
    runtimeStatus === "ACTIVE" || runtimeStatus === "WAITING_CALLBACK"
      ? "ring-4 ring-amber-400/70 border-amber-500 shadow-lg"
      : runtimeStatus === "COMPLETED"
        ? "ring-2 ring-emerald-400 border-emerald-500"
        : selected
          ? "ring-2 ring-indigo-500 border-indigo-600 shadow-md"
          : `${st.border} shadow-xs`;

  return (
    <div className={`min-w-[168px] max-w-[210px] rounded-2xl border-2 px-3 py-2.5 transition ${st.bg} ${ringClass}`}>
      <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !bg-slate-600" />
      <div className="flex items-center justify-between gap-1.5">
        <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold tracking-wide ${st.badge}`}>
          {locale === "zh-CN" ? st.labelZh : st.labelEn}
        </span>
        {runtimeStatus && runtimeStatus !== "IDLE" && (
          <span
            className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
              runtimeStatus === "COMPLETED"
                ? "bg-emerald-600 text-white"
                : "bg-amber-500 text-white animate-pulse"
            }`}
          >
            {runtimeStatus === "COMPLETED" ? "✓" : runtimeStatus === "WAITING_CALLBACK" ? "CB" : "●"}
          </span>
        )}
      </div>
      <div className="mt-1.5 text-xs font-bold text-slate-900 leading-snug truncate">
        {spec.label?.[locale] || spec.id}
      </div>
      {spec.type === "APPROVAL" && (
        <div className="mt-1 text-[10px] text-indigo-700 font-mono truncate">
          {spec.config?.approvalMode ?? "ANY_ONE"}
          {spec.config?.approvalMode === "PERCENTAGE" ? ` (${spec.config.quorumPercent ?? 60}%)` : ""}
          {spec.config?.topologyOwnerTraversal ? " · CMDB" : ""}
        </div>
      )}
      {spec.type === "CONNECTOR" && (
        <div className="mt-1 text-[10px] text-violet-700 font-mono truncate">
          Goja ≤{spec.config?.gojaTransformTimeoutMs ?? 200}ms {spec.config?.asyncCallback ? "· Async" : "· Sync"}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !bg-indigo-600" />
    </div>
  );
}

const NODE_TYPES = { wfNode: WorkflowNodeCard };

function runDagreLayout(nodes: Node<StudioNodeData>[], edges: Edge[], direction: "LR" | "TB") {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: direction, ranksep: 75, nodesep: 45 });
  nodes.forEach((n) => g.setNode(n.id, { width: 195, height: 82 }));
  edges.forEach((e) => g.setEdge(e.source, e.target));
  dagre.layout(g);
  return nodes.map((n) => {
    const pos = g.node(n.id);
    return {
      ...n,
      position: { x: Math.round(pos.x - 95), y: Math.round(pos.y - 40) },
    };
  });
}

function defToFlow(
  def: WorkflowDefinitionDTO,
  locale: "zh-CN" | "en-US",
  runtimeMap?: Record<string, "COMPLETED" | "ACTIVE" | "WAITING_CALLBACK" | "IDLE">,
): { nodes: Node<StudioNodeData>[]; edges: Edge[] } {
  const nodes: Node<StudioNodeData>[] = def.dag.nodes.map((spec, idx) => ({
    id: spec.id,
    type: "wfNode",
    position: def.uiLayout?.positions?.[spec.id] ?? { x: idx * 210, y: 120 },
    data: {
      spec,
      locale,
      runtimeStatus: runtimeMap?.[spec.id] ?? "IDLE",
    },
  }));
  const edges: Edge[] = def.dag.edges.map((ed) => ({
    id: ed.id,
    source: ed.source,
    target: ed.target,
    label: ed.label?.[locale] || ed.conditionExpr || "",
    animated: runtimeMap?.[ed.source] === "COMPLETED" && runtimeMap?.[ed.target] === "ACTIVE",
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
    data: { conditionExpr: ed.conditionExpr ?? "", isDefault: Boolean(ed.isDefault), label: ed.label },
    style: { stroke: "#6366f1", strokeWidth: 2 },
  }));
  return { nodes, edges };
}

export function WorkflowStudioPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken, focusedWorkflowInstanceId } = useShellStore();
  const isZh = locale === "zh-CN";

  const [tab, setTab] = useState<"runtime" | "designer">("runtime");
  const [selectedInstId, setSelectedInstId] = useState<string | null>(focusedWorkflowInstanceId);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [actionComment, setActionComment] = useState("");
  const [targetUserId, setTargetUserId] = useState<number>(1501);
  const [returnNodeId, setReturnNodeId] = useState<string>("");
  const [runtimeBanner, setRuntimeBanner] = useState<string | null>(null);

  // Designer state
  const [selectedDefId, setSelectedDefId] = useState<string | null>(null);
  const [designerDir, setDesignerDir] = useState<"LR" | "TB">("LR");
  const [designerNameZh, setDesignerNameZh] = useState("");
  const [designerNameEn, setDesignerNameEn] = useState("");
  const [designerDefKey, setDesignerDefKey] = useState("itsm.emergency_fulfillment");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<StudioNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [designerBanner, setDesignerBanner] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [sandboxResult, setSandboxResult] = useState<GojaSandboxResultDTO | null>(null);
  const [sandboxRunning, setSandboxRunning] = useState(false);

  const defsQuery = useQuery({
    queryKey: ["workflow-definitions", accessToken],
    queryFn: () => fetchWorkflowDefinitions(accessToken!),
    enabled: Boolean(accessToken),
  });
  const instsQuery = useQuery({
    queryKey: ["workflow-instances", accessToken],
    queryFn: () => fetchWorkflowInstances(accessToken!),
    enabled: Boolean(accessToken),
  });
  const tasksQuery = useQuery({
    queryKey: ["workflow-tasks", accessToken],
    queryFn: () => fetchWorkflowTasks(accessToken!, "PENDING"),
    enabled: Boolean(accessToken),
  });
  const assigneesQuery = useQuery({
    queryKey: ["incident-assignees", accessToken],
    queryFn: () => fetchIncidentAssignees(accessToken!),
    enabled: Boolean(accessToken),
  });

  const defs = defsQuery.data?.data.definitions ?? [];
  const insts = instsQuery.data?.data.instances ?? [];
  const pendingTasks = tasksQuery.data?.data.tasks ?? [];
  const users = assigneesQuery.data?.data.users ?? [];

  useEffect(() => {
    if (focusedWorkflowInstanceId) {
      setSelectedInstId(focusedWorkflowInstanceId);
      setTab("runtime");
    }
  }, [focusedWorkflowInstanceId]);

  useEffect(() => {
    if (!selectedInstId && insts.length > 0) {
      setSelectedInstId(insts[0].id);
    }
  }, [insts, selectedInstId]);

  const instDetailQuery = useQuery({
    queryKey: ["workflow-instance-detail", accessToken, selectedInstId],
    queryFn: () => fetchWorkflowInstanceDetail(accessToken!, selectedInstId!),
    enabled: Boolean(accessToken) && Boolean(selectedInstId),
  });

  const instDetail = instDetailQuery.data?.data.detail;

  // Load definition into React Flow Designer when selectedDefId changes
  const activeDef = useMemo(() => {
    if (selectedDefId) return defs.find((d) => d.id === selectedDefId) ?? defs[0];
    return defs.find((d) => d.status === "ACTIVE") ?? defs[0];
  }, [defs, selectedDefId]);

  useEffect(() => {
    if (activeDef && tab === "designer") {
      const flow = defToFlow(activeDef, locale);
      setNodes(flow.nodes);
      setEdges(flow.edges);
      setDesignerDir(activeDef.uiLayout?.direction ?? "LR");
      setDesignerDefKey(activeDef.defKey);
      setDesignerNameZh(activeDef.name["zh-CN"]);
      setDesignerNameEn(activeDef.name["en-US"]);
    }
  }, [activeDef, tab, locale, setNodes, setEdges]);

  const refreshWorkflow = () => {
    void queryClient.invalidateQueries({ queryKey: ["workflow-definitions"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-instances"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-instance-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-tasks"] });
    void queryClient.invalidateQueries({ queryKey: ["catalog-requests"] });
  };

  // Runtime Flow graph nodes/edges derived from live tokens & visited nodes
  const runtimeGraph = useMemo(() => {
    if (!instDetail) return { nodes: [] as Node<StudioNodeData>[], edges: [] as Edge[] };
    const statusMap: Record<string, "COMPLETED" | "ACTIVE" | "WAITING_CALLBACK" | "IDLE"> = {};
    for (const v of instDetail.visitedNodeIds) {
      statusMap[v] = "COMPLETED";
    }
    for (const tok of instDetail.tokens) {
      if (tok.status === "WAITING" || tok.status === "ACTIVE") {
        statusMap[tok.nodeId] = "ACTIVE";
      } else if (tok.status === "WAITING_CALLBACK") {
        statusMap[tok.nodeId] = "WAITING_CALLBACK";
      }
    }
    return defToFlow(instDetail.definition, locale, statusMap);
  }, [instDetail, locale]);

  const waitingCallbackToken = instDetail?.tokens.find((t) => t.status === "WAITING_CALLBACK");

  const returnableNodes = useMemo(() => {
    if (!instDetail) return [];
    const visited = new Set(instDetail.visitedNodeIds);
    return instDetail.definition.dag.nodes.filter(
      (n) => visited.has(n.id) && n.type !== "START" && n.type !== "END",
    );
  }, [instDetail]);

  const handleTaskAction = async (
    taskId: string,
    action: "APPROVE" | "REJECT" | "RETURN" | "ADD_BEFORE" | "ADD_AFTER" | "DELEGATE",
  ) => {
    if (!accessToken) return;
    setRuntimeBanner(null);
    try {
      const res = await actOnWorkflowTask(accessToken, taskId, {
        action,
        comment: actionComment.trim() || `${action} via Workflow Console`,
        targetUserId: action === "DELEGATE" || action === "ADD_BEFORE" || action === "ADD_AFTER" ? targetUserId : undefined,
        targetNodeId: action === "RETURN" ? returnNodeId || returnableNodes[0]?.id : undefined,
      });
      setActionComment("");
      setSelectedTaskId(null);
      setSelectedInstId(res.data.detail.instance.id);
      setRuntimeBanner(
        isZh
          ? `操作 ${action} 执行成功！当前流程实例状态：${res.data.detail.instance.state}`
          : `Action ${action} executed. Instance state: ${res.data.detail.instance.state}`,
      );
      refreshWorkflow();
    } catch (err) {
      setRuntimeBanner(err instanceof Error ? err.message : "Task action failed");
    }
  };

  const handleResumeCallback = async () => {
    if (!accessToken || !instDetail || !waitingCallbackToken) return;
    const res = await resumeWorkflowCallback(accessToken, instDetail.instance.id, waitingCallbackToken.nodeId, {
      webhookStatus: "200 OK",
      provisionedAtUtc: new Date().toISOString(),
      executor: "External-Ansible-Runner",
    });
    setRuntimeBanner(
      isZh
        ? `异步 Webhook 回调已恢复节点 ${waitingCallbackToken.nodeId}，流程状态：${res.data.detail.instance.state}`
        : `Async Webhook callback resumed ${waitingCallbackToken.nodeId}; state: ${res.data.detail.instance.state}`,
    );
    refreshWorkflow();
  };

  // --- Designer Handlers ---
  const onConnect = useCallback(
    (params: Connection) => {
      setEdges((eds) =>
        addEdge(
          {
            ...params,
            id: `e_${Date.now()}`,
            markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
            style: { stroke: "#6366f1", strokeWidth: 2 },
            data: { conditionExpr: "", isDefault: false },
          },
          eds,
        ),
      );
    },
    [setEdges],
  );

  const handleAddNode = (nodeType: WorkflowNodeType) => {
    const id = `${nodeType.toLowerCase()}_${Date.now() % 10000}`;
    const meta = NODE_STYLE_MAP[nodeType];
    const spec: WorkflowNodeSpecDTO = {
      id,
      type: nodeType,
      label: { "zh-CN": meta.labelZh, "en-US": meta.labelEn },
      config:
        nodeType === "APPROVAL"
          ? { approvalMode: "PERCENTAGE", quorumPercent: 50, topologyOwnerTraversal: true, assigneeUserIds: [1501, 1502] }
          : nodeType === "CONNECTOR"
            ? {
                webhookUrl: "https://automation.opsplatform.local/hook",
                asyncCallback: true,
                gojaTransformTimeoutMs: 200,
                gojaScript: "return { ok: true, requestNo: input.requestNo };",
              }
            : nodeType === "SUB_TASK"
              ? { subTaskTitles: ["运维执行子任务 A", "验证子任务 B"], assigneeUserIds: [1502] }
              : {},
    };
    const newNode: Node<StudioNodeData> = {
      id,
      type: "wfNode",
      position: { x: 240 + (nodes.length % 5) * 140, y: 120 + (nodes.length % 3) * 90 },
      data: { spec, locale },
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
  };

  const handleAutoLayout = (dir: "LR" | "TB") => {
    setDesignerDir(dir);
    setNodes((nds) => runDagreLayout(nds, edges, dir));
  };

  const updateSelectedNodeSpec = (updater: (spec: WorkflowNodeSpecDTO) => WorkflowNodeSpecDTO) => {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, spec: updater(n.data.spec) } } : n)),
    );
  };

  const handlePublishImmutableVersion = async () => {
    if (!accessToken) return;
    setDesignerBanner(null);
    const dag: WorkflowDAGDTO = {
      nodes: nodes.map((n) => n.data.spec),
      edges: edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        conditionExpr: String((e.data as { conditionExpr?: string } | undefined)?.conditionExpr ?? ""),
        isDefault: Boolean((e.data as { isDefault?: boolean } | undefined)?.isDefault),
      })),
    };
    const positions: Record<string, { x: number; y: number }> = {};
    nodes.forEach((n) => {
      positions[n.id] = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
    });
    const uiLayout: WorkflowUILayoutDTO = { direction: designerDir, positions };
    try {
      const res = await publishWorkflowDefinition(accessToken, {
        defKey: designerDefKey.trim() || "itsm.custom_flow",
        name: { "zh-CN": designerNameZh || designerDefKey, "en-US": designerNameEn || designerDefKey },
        bundleId: "itsm.incident",
        dag,
        uiLayout,
      });
      setSelectedDefId(res.data.definition.id);
      setDesignerBanner({
        tone: "ok",
        text: isZh
          ? `已发布不可变新版本 ${res.data.definition.defKey} v${res.data.definition.version}！（在途旧实例不受影响，按旧快照跑完）`
          : `Published immutable version ${res.data.definition.defKey} v${res.data.definition.version}!`,
      });
      refreshWorkflow();
    } catch (err) {
      setDesignerBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Publish failed",
      });
    }
  };

  const handleRunSandboxTest = async (script: string) => {
    if (!accessToken) return;
    setSandboxRunning(true);
    try {
      const res = await testGojaSandbox(accessToken, {
        script,
        input: { requestNo: "REQ-202612-0001", priority: "P1", env: "PROD" },
        timeoutMs: 120,
      });
      setSandboxResult(res.data.result);
    } finally {
      setSandboxRunning(false);
    }
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId);

  return (
    <div className="space-y-4">
      {/* Top Mode Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-5 py-3 shadow-xs ring-1 ring-slate-900/[0.06]">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTab("runtime")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
                tab === "runtime" ? "bg-slate-900 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <ListChecks className="h-3.5 w-3.5" />
              <span>
                {isZh ? `中国式审批待办 & 在途实例 (${pendingTasks.length})` : `Approvals & Live Flows (${pendingTasks.length})`}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab("designer")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 transition cursor-pointer ${
                tab === "designer" ? "bg-indigo-600 text-white shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>{isZh ? "React Flow 7 节点可视化流程设计器" : "React Flow 7-Node Designer"}</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={refreshWorkflow}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200 cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>{isZh ? "刷新流程状态" : "Refresh"}</span>
        </button>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: CHINESE APPROVAL INBOX & LIVE INSTANCE DAG EXECUTION           */}
      {/* ===================================================================== */}
      {tab === "runtime" && (
        <div className="space-y-4">
          {runtimeBanner && (
            <div className="rounded-2xl bg-indigo-50 px-4 py-3 text-xs font-semibold text-indigo-800 ring-1 ring-indigo-200">
              {runtimeBanner}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
            {/* Left 4 cols: Pending Chinese Approval & Sub-Task Inbox */}
            <div className="lg:col-span-4 space-y-4">
              <FormlessCard
                className="p-4 space-y-3"
                title={isZh ? `待办审批与拆单任务 (${pendingTasks.length})` : `Pending Tasks (${pendingTasks.length})`}
                subtitle={isZh ? "支持或签/会签/前加签/后加签/转交/退回历史节点" : "Supports Any-One, Quorum, Pre/Post Add-Sign, Delegate, Return"}
              >
                {pendingTasks.length === 0 ? (
                  <div className="rounded-xl bg-emerald-50/70 p-4 text-center text-xs text-emerald-700">
                    {isZh ? "当前无待办任务，可前往「服务商城」提交新申请体验完整审批流。" : "No pending tasks. Submit a request in Service Catalog."}
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                    {pendingTasks.map((tk) => {
                      const expanded = selectedTaskId === tk.id;
                      return (
                        <div
                          key={tk.id}
                          className={`rounded-2xl p-3.5 text-xs ring-1 transition space-y-2 ${
                            expanded
                              ? "bg-indigo-50/60 ring-indigo-400"
                              : "bg-slate-50/80 ring-slate-200/80 hover:bg-white"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedInstId(tk.instanceId);
                                setSelectedTaskId(expanded ? null : tk.id);
                              }}
                              className="text-left font-bold text-slate-900 hover:text-indigo-700 cursor-pointer"
                            >
                              {tk.title}
                            </button>
                            <StatusBadge tone={tk.nodeType === "SUB_TASK" ? "info" : "warn"}>
                              {tk.nodeType === "SUB_TASK" ? (isZh ? "拆单" : "SUB") : tk.approvalMode}
                            </StatusBadge>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                            <span>{isZh ? "处理人" : "Assignee"}: <strong className="text-slate-800">{tk.assigneeName}</strong></span>
                            <code className="font-mono text-[10px]">{tk.nodeId}</code>
                          </div>

                          {/* Quick Approve / Expand Chinese Actions */}
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleTaskAction(tk.id, "APPROVE")}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                              <span>{tk.nodeType === "SUB_TASK" ? (isZh ? "完成子任务" : "Complete") : (isZh ? "同意" : "Approve")}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedInstId(tk.instanceId);
                                setSelectedTaskId(expanded ? null : tk.id);
                              }}
                              className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 cursor-pointer"
                            >
                              {expanded ? (isZh ? "收起高级审批" : "Hide Actions") : (isZh ? "加签 / 转交 / 退回 ▾" : "More Actions ▾")}
                            </button>
                          </div>

                          {/* Expanded Chinese Approval Action Panel */}
                          {expanded && (
                            <div className="mt-2 space-y-2.5 border-t border-indigo-200/70 pt-2.5">
                              <input
                                value={actionComment}
                                onChange={(e) => setActionComment(e.target.value)}
                                placeholder={isZh ? "输入审批意见 / 退回理由..." : "Approval comment or return reason..."}
                                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                              />
                              <div className="grid grid-cols-1 gap-2">
                                <label className="text-[11px] text-slate-600">
                                  <span>{isZh ? "加签 / 转交目标工程师：" : "Target Engineer (Add-Sign / Delegate):"}</span>
                                  <select
                                    value={targetUserId}
                                    onChange={(e) => setTargetUserId(Number(e.target.value))}
                                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs"
                                  >
                                    {users.map((u) => (
                                      <option key={u.userId} value={u.userId}>
                                        {u.displayName[locale]} ({u.username})
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <div className="flex flex-wrap gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleTaskAction(tk.id, "ADD_BEFORE")}
                                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2 py-1 text-[11px] font-medium text-white cursor-pointer"
                                  >
                                    <UserPlus className="h-3 w-3" />
                                    <span>{isZh ? "前加签" : "Add Before"}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleTaskAction(tk.id, "ADD_AFTER")}
                                    className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2 py-1 text-[11px] font-medium text-white cursor-pointer"
                                  >
                                    <UserPlus className="h-3 w-3" />
                                    <span>{isZh ? "后加签" : "Add After"}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleTaskAction(tk.id, "DELEGATE")}
                                    className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-[11px] font-medium text-white cursor-pointer"
                                  >
                                    <Forward className="h-3 w-3" />
                                    <span>{isZh ? "转交" : "Delegate"}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleTaskAction(tk.id, "REJECT")}
                                    className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-medium text-white cursor-pointer"
                                  >
                                    <XCircle className="h-3 w-3" />
                                    <span>{isZh ? "驳回" : "Reject"}</span>
                                  </button>
                                </div>

                                {returnableNodes.length > 0 && (
                                  <div className="flex items-center gap-1.5 pt-1">
                                    <select
                                      value={returnNodeId || returnableNodes[0].id}
                                      onChange={(e) => setReturnNodeId(e.target.value)}
                                      className="flex-1 rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-1 text-[11px]"
                                    >
                                      {returnableNodes.map((rn) => (
                                        <option key={rn.id} value={rn.id}>
                                          {rn.label[locale]} ({rn.id})
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => void handleTaskAction(tk.id, "RETURN")}
                                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-600 cursor-pointer"
                                    >
                                      <CornerUpLeft className="h-3 w-3" />
                                      <span>{isZh ? "退回节点" : "Return"}</span>
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </FormlessCard>
            </div>

            {/* Right 8 cols: Live Workflow Instance Selector + Highlighted React Flow DAG + Step Logs */}
            <div className="lg:col-span-8 space-y-4">
              {/* Instance Selector Strip */}
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-slate-900/[0.06]">
                <span className="text-xs font-bold text-slate-700 mr-1">
                  {isZh ? `流程实例 (${insts.length}):` : `Instances (${insts.length}):`}
                </span>
                {insts.map((ins) => (
                  <button
                    key={ins.id}
                    type="button"
                    onClick={() => setSelectedInstId(ins.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                      selectedInstId === ins.id
                        ? "bg-slate-900 text-white shadow-xs"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    <code className="font-mono text-[11px]">{ins.instanceNo}</code>
                    <span className="max-w-[140px] truncate">{ins.title}</span>
                    <span className="rounded bg-white/20 px-1 text-[10px]">v{ins.defVersion}</span>
                  </button>
                ))}
              </div>

              {instDetail && (
                <>
                  {/* Live Highlighted React Flow Canvas */}
                  <FormlessCard className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="rounded bg-indigo-50 px-2 py-0.5 font-mono text-xs font-bold text-indigo-700">
                            {instDetail.instance.instanceNo}
                          </code>
                          <span className="text-sm font-bold text-slate-900">{instDetail.instance.title}</span>
                          <StatusBadge
                            tone={
                              instDetail.instance.state === "COMPLETED"
                                ? "ok"
                                : instDetail.instance.state === "REJECTED"
                                  ? "error"
                                  : "info"
                            }
                          >
                            {instDetail.instance.state}
                          </StatusBadge>
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          {isZh ? "绑定不可变快照：" : "Immutable Definition:"}{" "}
                          <code className="font-mono text-indigo-700">
                            {instDetail.instance.defKey} v{instDetail.instance.defVersion}
                          </code>
                          {" · "}
                          {isZh ? "绿色=已完成，琥珀脉冲=当前等待节点（零协程阻塞）" : "Green=Done, Amber=Active/Waiting (Zero Goroutine Block)"}
                        </div>
                      </div>

                      {waitingCallbackToken && (
                        <button
                          type="button"
                          onClick={() => void handleResumeCallback()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-violet-700 cursor-pointer animate-pulse"
                        >
                          <Webhook className="h-4 w-4" />
                          <span>{isZh ? "模拟外部 Webhook 异步回调恢复" : "Simulate Async Webhook Callback"}</span>
                        </button>
                      )}
                    </div>

                    <div className="h-[320px] w-full rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
                      <ReactFlow
                        nodes={runtimeGraph.nodes}
                        edges={runtimeGraph.edges}
                        nodeTypes={NODE_TYPES}
                        fitView
                        nodesDraggable={false}
                        nodesConnectable={false}
                      >
                        <Background gap={18} size={1} color="#cbd5e1" />
                        <Controls showInteractive={false} />
                      </ReactFlow>
                    </div>
                  </FormlessCard>

                  {/* Execution Step Log (wf_step_log) */}
                  <FormlessCard
                    className="p-4"
                    title={isZh ? `全链路步骤执行审计日志 wf_step_log (${instDetail.stepLogs.length})` : `Step Execution Audit Log (${instDetail.stepLogs.length})`}
                  >
                    <ol className="space-y-2 max-h-64 overflow-y-auto pr-1 text-xs">
                      {instDetail.stepLogs.map((lg) => (
                        <li
                          key={lg.id}
                          className="rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/70 flex flex-wrap items-start justify-between gap-2"
                        >
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                                {lg.nodeType}
                              </span>
                              <span className="font-bold text-slate-900">{lg.action}</span>
                              <code className="text-[10px] text-indigo-700">{lg.nodeId}</code>
                              <span className="text-[11px] text-slate-500">by {lg.actorName}</span>
                            </div>
                            <pre className="text-[10px] font-mono text-slate-600 whitespace-pre-wrap break-all">
                              {JSON.stringify(lg.detail)}
                            </pre>
                          </div>
                          <span className="font-mono text-[10px] text-slate-400 shrink-0">
                            {lg.durationMs}ms · {lg.createdAtUtc.slice(11, 19)}Z
                          </span>
                        </li>
                      ))}
                    </ol>
                  </FormlessCard>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: REACT FLOW + DAGRE 7-NODE VISUAL WORKFLOW DESIGNER             */}
      {/* ===================================================================== */}
      {tab === "designer" && (
        <div className="space-y-4">
          {designerBanner && (
            <div
              className={`rounded-2xl px-4 py-3 text-xs font-semibold ring-1 ${
                designerBanner.tone === "ok"
                  ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
                  : "bg-rose-50 text-rose-800 ring-rose-200"
              }`}
            >
              {designerBanner.text}
            </div>
          )}

          {/* Designer Top Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 shadow-xs ring-1 ring-slate-900/[0.06] text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={activeDef?.id ?? ""}
                onChange={(e) => setSelectedDefId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-800 cursor-pointer"
              >
                {defs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name[locale]} ({d.defKey} v{d.version} · {d.status})
                  </option>
                ))}
              </select>
              <input
                value={designerNameZh}
                onChange={(e) => setDesignerNameZh(e.target.value)}
                placeholder={isZh ? "流程中文名称" : "Chinese Name"}
                className="w-48 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleAutoLayout("LR")}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-indigo-600" />
                <span>{isZh ? "Dagre 横向排版 (LR)" : "Auto Layout LR"}</span>
              </button>
              <button
                type="button"
                onClick={() => handleAutoLayout("TB")}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-teal-600" />
                <span>{isZh ? "纵向排版 (TB)" : "Layout TB"}</span>
              </button>
              <button
                type="button"
                onClick={() => void handlePublishImmutableVersion()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-1.5 font-semibold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{isZh ? "发布新不可变版本" : "Publish Immutable Version"}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
            {/* Left 2 cols: 7-Node Palette */}
            <FormlessCard className="lg:col-span-2 p-3 space-y-2">
              <div className="text-[11px] font-bold text-slate-700 px-1">
                {isZh ? "7 类标准节点面板" : "7-Node Palette"}
              </div>
              <div className="space-y-1.5">
                {(
                  [
                    ["APPROVAL", <ShieldCheck key="a" className="h-3.5 w-3.5" />],
                    ["CONDITION", <GitBranch key="c" className="h-3.5 w-3.5" />],
                    ["PARALLEL_SPLIT", <GitFork key="ps" className="h-3.5 w-3.5" />],
                    ["PARALLEL_JOIN", <GitMerge key="pj" className="h-3.5 w-3.5" />],
                    ["SUB_TASK", <ListChecks key="st" className="h-3.5 w-3.5" />],
                    ["CONNECTOR", <Webhook key="co" className="h-3.5 w-3.5" />],
                    ["AI_AGENT", <Bot key="ai" className="h-3.5 w-3.5" />],
                  ] as [WorkflowNodeType, React.ReactNode][]
                ).map(([nt, icon]) => {
                  const st = NODE_STYLE_MAP[nt];
                  return (
                    <button
                      key={nt}
                      type="button"
                      onClick={() => handleAddNode(nt)}
                      className="flex w-full items-center justify-between gap-1.5 rounded-xl bg-slate-50 px-2.5 py-2 text-left text-[11px] font-semibold text-slate-800 ring-1 ring-slate-200/70 hover:bg-indigo-50 hover:ring-indigo-300 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 truncate">
                        {icon}
                        <span>{isZh ? st.labelZh : st.labelEn}</span>
                      </span>
                      <Plus className="h-3 w-3 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-slate-400 leading-relaxed pt-1">
                {isZh
                  ? "点击节点加入画布，拖拽圆点连线；执行拓扑与 uiLayout 坐标严格解耦持久化。"
                  : "Click to add nodes, drag handles to connect; execution DAG is decoupled from uiLayout."}
              </p>
            </FormlessCard>

            {/* Center 7 cols: Interactive React Flow Canvas */}
            <div className="lg:col-span-7 h-[560px] rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={(_, n) => {
                  setSelectedNodeId(n.id);
                  setSelectedEdgeId(null);
                  setSandboxResult(null);
                }}
                onEdgeClick={(_, e) => {
                  setSelectedEdgeId(e.id);
                  setSelectedNodeId(null);
                }}
                fitView
              >
                <Background gap={18} size={1} color="#cbd5e1" />
                <Controls />
                <MiniMap nodeStrokeWidth={3} zoomable pannable />
              </ReactFlow>
            </div>

            {/* Right 3 cols: Node / Edge Inspector + Live 200ms Goja Sandbox Tester */}
            <FormlessCard className="lg:col-span-3 p-4 space-y-3 text-xs">
              <div className="font-bold text-slate-900">
                {selectedNode
                  ? isZh ? `节点属性检查器 (${selectedNode.data.spec.type})` : `Node Inspector (${selectedNode.data.spec.type})`
                  : selectedEdge
                    ? isZh ? "连线条件表达式 (expr)" : "Edge Condition (expr)"
                    : isZh ? "点击画布节点或连线进行配置" : "Select a Node or Edge"}
              </div>

              {selectedNode && (
                <div className="space-y-3">
                  <label className="block">
                    <span className="text-slate-500">{isZh ? "中文名称" : "Chinese Label"}</span>
                    <input
                      value={selectedNode.data.spec.label["zh-CN"]}
                      onChange={(e) =>
                        updateSelectedNodeSpec((s) => ({ ...s, label: { ...s.label, "zh-CN": e.target.value } }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                    />
                  </label>
                  <label className="block">
                    <span className="text-slate-500">{isZh ? "英文名称" : "English Label"}</span>
                    <input
                      value={selectedNode.data.spec.label["en-US"]}
                      onChange={(e) =>
                        updateSelectedNodeSpec((s) => ({ ...s, label: { ...s.label, "en-US": e.target.value } }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                    />
                  </label>

                  {selectedNode.data.spec.type === "APPROVAL" && (
                    <div className="space-y-2.5 rounded-xl bg-indigo-50/60 p-3 ring-1 ring-indigo-200/70">
                      <label className="block">
                        <span className="font-semibold text-indigo-900">{isZh ? "审批模式" : "Approval Mode"}</span>
                        <select
                          value={selectedNode.data.spec.config?.approvalMode ?? "ANY_ONE"}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, approvalMode: e.target.value as "ANY_ONE" | "ALL" | "PERCENTAGE" },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-indigo-200 bg-white px-2 py-1 text-xs"
                        >
                          <option value="ANY_ONE">{isZh ? "或签 (ANY_ONE 任一人通过)" : "Any One (OR)"}</option>
                          <option value="ALL">{isZh ? "全员会签 (ALL 全部通过)" : "All Approvers"}</option>
                          <option value="PERCENTAGE">{isZh ? "比例会签 (PERCENTAGE)" : "Percentage Quorum"}</option>
                        </select>
                      </label>
                      {selectedNode.data.spec.config?.approvalMode === "PERCENTAGE" && (
                        <label className="block">
                          <span className="text-indigo-900">{isZh ? "通过比例 (%)" : "Quorum %"}</span>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={selectedNode.data.spec.config?.quorumPercent ?? 60}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, quorumPercent: Number(e.target.value) },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-indigo-200 bg-white px-2 py-1 text-xs font-mono"
                          />
                        </label>
                      )}
                      <label className="flex items-center gap-2 text-indigo-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedNode.data.spec.config?.topologyOwnerTraversal)}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, topologyOwnerTraversal: e.target.checked },
                            }))
                          }
                        />
                        <span>{isZh ? "穿透 CMDB 拓扑自动提取上游负责人" : "CMDB Topology Owner Traversal"}</span>
                      </label>
                    </div>
                  )}

                  {selectedNode.data.spec.type === "CONNECTOR" && (
                    <div className="space-y-2.5 rounded-xl bg-violet-50/70 p-3 ring-1 ring-violet-200">
                      <label className="block">
                        <span className="font-semibold text-violet-900">Webhook URL</span>
                        <input
                          value={selectedNode.data.spec.config?.webhookUrl ?? ""}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, webhookUrl: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-2 py-1 font-mono text-[11px]"
                        />
                      </label>
                      <label className="block">
                        <span className="font-semibold text-violet-900">
                          {isZh ? "级联触发其他子流程 (可选)" : "Cascade Trigger Sub-Workflow (Optional)"}
                        </span>
                        <select
                          value={selectedNode.data.spec.config?.triggerWorkflowKey ?? ""}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, triggerWorkflowKey: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-2 py-1 font-mono text-[11px]"
                        >
                          <option value="">— {isZh ? "不触发子流程" : "None"} —</option>
                          {Array.from(new Set(defs.map((d) => d.defKey))).map((k) => (
                            <option key={k} value={k}>
                              {k}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center gap-2 text-violet-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedNode.data.spec.config?.asyncCallback)}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, asyncCallback: e.target.checked },
                            }))
                          }
                        />
                        <span>{isZh ? "异步回调模式（落库即释放协程）" : "Async Callback (Zero Blocking)"}</span>
                      </label>
                      <label className="block">
                        <span className="inline-flex items-center gap-1 font-semibold text-violet-900">
                          <Code2 className="h-3.5 w-3.5" />
                          <span>Goja JS 转换脚本 (≤200ms 熔断)</span>
                        </span>
                        <textarea
                          rows={4}
                          value={selectedNode.data.spec.config?.gojaScript ?? ""}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, gojaScript: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-violet-200 bg-white p-2 font-mono text-[11px]"
                        />
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={sandboxRunning}
                          onClick={() =>
                            void handleRunSandboxTest(selectedNode.data.spec.config?.gojaScript || "return input;")
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-violet-700 cursor-pointer"
                        >
                          <Play className="h-3 w-3" />
                          <span>{isZh ? "试运行 Goja" : "Test Goja"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={sandboxRunning}
                          onClick={() => void handleRunSandboxTest("while(true) {}")}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                        >
                          <Zap className="h-3 w-3" />
                          <span>{isZh ? "演练 200ms 死循环熔断" : "Test 200ms Breaker"}</span>
                        </button>
                      </div>
                      {sandboxResult && (
                        <div
                          className={`rounded-lg p-2 font-mono text-[10px] ${
                            sandboxResult.timedOut
                              ? "bg-rose-100 text-rose-900"
                              : sandboxResult.errorMsg
                                ? "bg-amber-100 text-amber-900"
                                : "bg-emerald-100 text-emerald-900"
                          }`}
                        >
                          <div className="flex items-center gap-1 font-bold">
                            {sandboxResult.timedOut ? (
                              <AlertTriangle className="h-3 w-3" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            <span>
                              {sandboxResult.timedOut
                                ? `CIRCUIT BREAKER TRIPPED (${sandboxResult.elapsedMs}ms)`
                                : `OK (${sandboxResult.elapsedMs}ms)`}
                            </span>
                          </div>
                          <pre className="mt-1 whitespace-pre-wrap break-all">
                            {sandboxResult.errorMsg || JSON.stringify(sandboxResult.output, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {selectedEdge && (
                <div className="space-y-2.5 rounded-xl bg-amber-50/70 p-3 ring-1 ring-amber-200">
                  <label className="block">
                    <span className="font-semibold text-amber-900">expr-lang 路由条件表达式</span>
                    <input
                      value={String((selectedEdge.data as { conditionExpr?: string } | undefined)?.conditionExpr ?? "")}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEdges((eds) =>
                          eds.map((ed) =>
                            ed.id === selectedEdge.id
                              ? { ...ed, label: val, data: { ...ed.data, conditionExpr: val } }
                              : ed,
                          ),
                        );
                      }}
                      placeholder='priority == "P1" || env == "PROD"'
                      className="mt-1 w-full rounded-lg border border-amber-200 bg-white px-2 py-1.5 font-mono text-[11px]"
                    />
                  </label>
                </div>
              )}
            </FormlessCard>
          </div>
        </div>
      )}
    </div>
  );
}
