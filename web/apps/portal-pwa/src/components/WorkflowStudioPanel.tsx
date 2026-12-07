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
  ChevronDown,
  ChevronRight,
  Cloud,
  Code2,
  Copy,
  CornerUpLeft,
  Database,
  FilePlus2,
  Forward,
  GitBranch,
  GitFork,
  GitMerge,
  Globe,
  Grid3X3,
  KeyRound,
  LayoutGrid,
  ListChecks,
  MessageSquare,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Terminal,
  Trash2,
  Undo2,
  UserPlus,
  Variable,
  Webhook,
  XCircle,
  Zap,
} from "lucide-react";
import { FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  actOnWorkflowTask,
  deleteWorkflowDefinition,
  fetchIncidentAssignees,
  fetchWorkflowDefinitions,
  fetchWorkflowInstanceDetail,
  fetchWorkflowInstances,
  fetchWorkflowTasks,
  publishWorkflowDefinition,
  resumeWorkflowCallback,
  testGojaSandbox,
  testWorkflowConnector,
  type ConnectorExecResultDTO,
  type GojaSandboxResultDTO,
  type WorkflowDAGDTO,
  type WorkflowDefinitionDTO,
  type WorkflowNodeConfigDTO,
  type WorkflowNodeSpecDTO,
  type WorkflowNodeType,
  type WorkflowUILayoutDTO,
  type WorkflowVariableSpecDTO,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

interface StudioNodeData extends Record<string, unknown> {
  spec: WorkflowNodeSpecDTO;
  locale: "zh-CN" | "en-US";
  runtimeStatus?: "COMPLETED" | "ACTIVE" | "WAITING_CALLBACK" | "IDLE";
}

interface StudioSnapshot {
  nodes: Node<StudioNodeData>[];
  edges: Edge[];
}

interface PalettePreset {
  key: string;
  nodeType: WorkflowNodeType;
  labelZh: string;
  labelEn: string;
  descZh: string;
  descEn: string;
  icon: "start" | "end" | "approval" | "subtask" | "ai" | "condition" | "split" | "join" | "cmdb" | "cascade" | "http" | "ad" | "im" | "rpa" | "cloud";
  defaultConfig?: WorkflowNodeConfigDTO;
}

const PALETTE_GROUPS: { id: string; titleZh: string; titleEn: string; items: PalettePreset[] }[] = [
  {
    id: "activities",
    titleZh: "核心活动 (ACTIVITIES)",
    titleEn: "ACTIVITIES",
    items: [
      { key: "start", nodeType: "START", labelZh: "流程开始", labelEn: "Start", descZh: "入口事件", descEn: "Start Event", icon: "start" },
      { key: "end", nodeType: "END", labelZh: "流程结束", labelEn: "End", descZh: "终态闭环", descEn: "End Event", icon: "end" },
      {
        key: "approval",
        nodeType: "APPROVAL",
        labelZh: "审批 / 会签",
        labelEn: "Approval",
        descZh: "或签/会签/比例/CMDB穿透",
        descEn: "OR / ALL / Quorum / CMDB",
        icon: "approval",
        defaultConfig: {
          approvalMode: "PERCENTAGE",
          quorumPercent: 50,
          topologyOwnerTraversal: true,
          assigneeUserIds: [1501, 1502],
          timeoutAction: "AUTO_ESCALATE",
          dueWorkMinutes: 120,
        },
      },
      {
        key: "subtask",
        nodeType: "SUB_TASK",
        labelZh: "拆分子任务",
        labelEn: "Sub-Task",
        descZh: "派发多工程师履约工单",
        descEn: "Multi-Task Fulfillment",
        icon: "subtask",
        defaultConfig: { subTaskTitles: ["运维执行子任务 A", "结果核验子任务 B"], assigneeUserIds: [1502], dueWorkMinutes: 180 },
      },
      {
        key: "ai",
        nodeType: "AI_AGENT",
        labelZh: "AI 智能体",
        labelEn: "AI Agent",
        descZh: "风险预检与内容分析",
        descEn: "AI Triage & Analysis",
        icon: "ai",
        defaultConfig: { promptHint: "评估本次服务请求对上游核心业务与 SLA 的影响风险", outputVarKey: "aiAssessment" },
      },
    ],
  },
  {
    id: "gateways",
    titleZh: "网关与分流 (GATEWAYS)",
    titleEn: "GATEWAYS",
    items: [
      { key: "condition", nodeType: "CONDITION", labelZh: "排他条件网关", labelEn: "Exclusive Gateway", descZh: "按 expr 表达式多路分流", descEn: "Expr Branching", icon: "condition" },
      { key: "split", nodeType: "PARALLEL_SPLIT", labelZh: "并行拆分网关", labelEn: "Parallel Split", descZh: "同时派生多分支并发执行", descEn: "Fork Parallel", icon: "split" },
      { key: "join", nodeType: "PARALLEL_JOIN", labelZh: "并行汇聚网关", labelEn: "Parallel Join", descZh: "乐观锁等待所有分支汇合", descEn: "Join Branches", icon: "join" },
    ],
  },
  {
    id: "platform",
    titleZh: "平台动作 (PLATFORM ACTIONS)",
    titleEn: "PLATFORM ACTIONS",
    items: [
      {
        key: "cmdb_sync",
        nodeType: "CONNECTOR",
        labelZh: "更新 CMDB CI",
        labelEn: "Update CMDB CI",
        descZh: "同步资产状态与人-CI关系",
        descEn: "Sync CI & Relations",
        icon: "cmdb",
        defaultConfig: {
          connectorType: "CMDB_SYNC",
          httpMethod: "PATCH",
          webhookUrl: "https://internal.opsplatform.local/api/v1/cmdb/cis/{{primaryCiId}}",
          authType: "BEARER",
          bodyTemplate: '{"status":"IN_USE","owner":"{{requester}}","requestNo":"{{requestNo}}"}',
          liveHttp: false,
          gojaTransformTimeoutMs: 200,
          gojaScript: "return { cmdbSynced: true, requestNo: input.requestNo };",
          outputVarKey: "cmdbSyncResult",
        },
      },
      {
        key: "sub_workflow",
        nodeType: "CONNECTOR",
        labelZh: "触发子流程",
        labelEn: "Trigger Sub-Flow",
        descZh: "级联拉起另一个工作流定义",
        descEn: "Cascade Child Workflow",
        icon: "cascade",
        defaultConfig: {
          connectorType: "REST_HTTP",
          httpMethod: "POST",
          webhookUrl: "https://internal.opsplatform.local/api/v1/workflows/cascade",
          triggerWorkflowKey: "itsm.access_provisioning",
          liveHttp: false,
          gojaTransformTimeoutMs: 200,
          gojaScript: "return { cascaded: true, source: input.requestNo };",
          outputVarKey: "cascadeResult",
        },
      },
    ],
  },
  {
    id: "connectors",
    titleZh: "第三方系统集成 (CONNECTORS)",
    titleEn: "3RD-PARTY CONNECTORS",
    items: [
      {
        key: "rest_http",
        nodeType: "CONNECTOR",
        labelZh: "HTTP / REST API",
        labelEn: "Web Request (REST)",
        descZh: "调用任意外部 HTTP 接口",
        descEn: "Outbound REST API",
        icon: "http",
        defaultConfig: {
          connectorType: "REST_HTTP",
          httpMethod: "POST",
          webhookUrl: "https://httpbin.org/post",
          authType: "BEARER",
          authToken: "",
          httpHeaders: { "X-OpsPlatform-Source": "workflow-engine" },
          bodyTemplate: '{"requestNo":"{{requestNo}}","priority":"{{priority}}","env":"{{env}}"}',
          liveHttp: true,
          timeoutSeconds: 8,
          retryCount: 1,
          gojaTransformTimeoutMs: 200,
          gojaScript: "return { ok: input.statusCode >= 200 && input.statusCode < 300, status: input.statusCode, data: input.response };",
          outputVarKey: "restResult",
        },
      },
      {
        key: "ad_ldap",
        nodeType: "CONNECTOR",
        labelZh: "Active Directory / IAM",
        labelEn: "Active Directory",
        descZh: "账号开通/密码重置/加组",
        descEn: "AD Account / Group",
        icon: "ad",
        defaultConfig: {
          connectorType: "ACTIVE_DIRECTORY",
          httpMethod: "POST",
          webhookUrl: "https://iam-gateway.corp.local/api/ad/users/{{requester}}/groups",
          authType: "API_KEY",
          bodyTemplate: '{"action":"GRANT_GROUP","user":"{{requester}}","group":"CN=VPN-Users,OU=IT"}',
          liveHttp: false,
          timeoutSeconds: 6,
          retryCount: 1,
          gojaTransformTimeoutMs: 200,
          gojaScript: "return { adProvisioned: true, user: input.context.requester };",
          outputVarKey: "adResult",
        },
      },
      {
        key: "im_webhook",
        nodeType: "CONNECTOR",
        labelZh: "企微/钉钉/飞书通知",
        labelEn: "WeCom / DingTalk / Lark",
        descZh: "推送卡片消息至协同群",
        descEn: "IM Bot Webhook",
        icon: "im",
        defaultConfig: {
          connectorType: "WEBHOOK_IM",
          httpMethod: "POST",
          webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=YOUR_BOT_KEY",
          authType: "NONE",
          bodyTemplate: '{"msgtype":"markdown","markdown":{"content":"**OpsPlatform 工单通知**\\n单号：{{requestNo}}\\n优先级：{{priority}}"}}',
          liveHttp: false,
          timeoutSeconds: 5,
          retryCount: 1,
          gojaTransformTimeoutMs: 200,
          gojaScript: "return { notified: true, code: input.statusCode };",
          outputVarKey: "imNotifyResult",
        },
      },
      {
        key: "ansible_rpa",
        nodeType: "CONNECTOR",
        labelZh: "Ansible / RPA 自动化",
        labelEn: "Ansible / RPA Runner",
        descZh: "触发自动化作业并异步回调",
        descEn: "Async Automation Job",
        icon: "rpa",
        defaultConfig: {
          connectorType: "ANSIBLE_RPA",
          httpMethod: "POST",
          webhookUrl: "https://awx.corp.local/api/v2/job_templates/42/launch/",
          authType: "BEARER",
          bodyTemplate: '{"extra_vars":{"request_no":"{{requestNo}}","env":"{{env}}"}}',
          asyncCallback: true,
          liveHttp: false,
          timeoutSeconds: 10,
          retryCount: 1,
          gojaTransformTimeoutMs: 200,
          gojaScript: "return { jobDispatched: true, status: input.statusCode };",
          outputVarKey: "rpaJobResult",
        },
      },
      {
        key: "cloud_api",
        nodeType: "CONNECTOR",
        labelZh: "云平台资源 API",
        labelEn: "Cloud API (ECS/K8s)",
        descZh: "阿里云/AWS/K8s 弹性扩容",
        descEn: "Cloud Provisioning API",
        icon: "cloud",
        defaultConfig: {
          connectorType: "CLOUD_API",
          httpMethod: "POST",
          webhookUrl: "https://cloud-broker.corp.local/v1/clusters/scale",
          authType: "BEARER",
          bodyTemplate: '{"requestNo":"{{requestNo}}","replicas":2,"env":"{{env}}"}',
          liveHttp: false,
          timeoutSeconds: 10,
          retryCount: 1,
          gojaTransformTimeoutMs: 200,
          gojaScript: "return { cloudProvisioned: true, status: input.statusCode };",
          outputVarKey: "cloudResult",
        },
      },
    ],
  },
];

function renderPaletteIcon(kind: PalettePreset["icon"]) {
  const cls = "h-3.5 w-3.5 shrink-0";
  switch (kind) {
    case "start":
      return <Play className={`${cls} text-emerald-600`} />;
    case "end":
      return <CheckCircle2 className={`${cls} text-slate-700`} />;
    case "approval":
      return <ShieldCheck className={`${cls} text-indigo-600`} />;
    case "subtask":
      return <ListChecks className={`${cls} text-teal-600`} />;
    case "ai":
      return <Bot className={`${cls} text-rose-600`} />;
    case "condition":
      return <GitBranch className={`${cls} text-amber-600`} />;
    case "split":
      return <GitFork className={`${cls} text-sky-600`} />;
    case "join":
      return <GitMerge className={`${cls} text-cyan-600`} />;
    case "cmdb":
      return <Database className={`${cls} text-blue-600`} />;
    case "cascade":
      return <GitBranch className={`${cls} text-purple-600`} />;
    case "http":
      return <Globe className={`${cls} text-violet-600`} />;
    case "ad":
      return <KeyRound className={`${cls} text-amber-700`} />;
    case "im":
      return <MessageSquare className={`${cls} text-emerald-600`} />;
    case "rpa":
      return <Terminal className={`${cls} text-fuchsia-600`} />;
    case "cloud":
      return <Cloud className={`${cls} text-sky-600`} />;
  }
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
  CONNECTOR: { badge: "bg-violet-600 text-white", border: "border-violet-400", bg: "bg-violet-50", labelZh: "外部集成", labelEn: "CONNECTOR" },
  AI_AGENT: { badge: "bg-rose-600 text-white", border: "border-rose-400", bg: "bg-rose-50", labelZh: "AI 节点", labelEn: "AI_AGENT" },
};

function WorkflowNodeCard({ data, selected }: NodeProps<Node<StudioNodeData>>) {
  const { spec, locale, runtimeStatus } = data;
  const st = NODE_STYLE_MAP[spec.type] ?? NODE_STYLE_MAP.APPROVAL;
  const hasGuard = Boolean(spec.config?.entryConditionExpr?.trim());
  const ringClass =
    runtimeStatus === "ACTIVE" || runtimeStatus === "WAITING_CALLBACK"
      ? "ring-4 ring-amber-400/70 border-amber-500 shadow-lg"
      : runtimeStatus === "COMPLETED"
        ? "ring-2 ring-emerald-400 border-emerald-500"
        : selected
          ? "ring-2 ring-indigo-500 border-indigo-600 shadow-md"
          : `${st.border} shadow-xs`;

  return (
    <div className={`min-w-[176px] max-w-[225px] rounded-xl border-2 px-3 py-2.5 transition ${st.bg} ${ringClass}`}>
      {spec.type !== "START" && <Handle type="target" position={Position.Left} className="!h-2.5 !w-2.5 !bg-slate-600" />}
      <div className="flex items-center justify-between gap-1.5">
        <span className={`rounded-md px-1.5 py-0.5 text-[9px] font-bold tracking-wide ${st.badge}`}>
          {spec.type === "CONNECTOR" && spec.config?.connectorType
            ? spec.config.connectorType
            : locale === "zh-CN"
              ? st.labelZh
              : st.labelEn}
        </span>
        <div className="flex items-center gap-1">
          {hasGuard && (
            <span
              className="rounded bg-amber-200 px-1 py-0.5 text-[8px] font-bold text-amber-900"
              title={`Entry Guard: ${spec.config?.entryConditionExpr}`}
            >
              IF
            </span>
          )}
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
          {spec.config?.httpMethod ?? "POST"} · {spec.config?.liveHttp ? "LIVE" : "DRY"}
          {spec.config?.asyncCallback ? " · Async" : ""}
        </div>
      )}
      {spec.type === "SUB_TASK" && (
        <div className="mt-1 text-[10px] text-teal-700 font-mono truncate">
          {(spec.config?.subTaskTitles?.length ?? 1)} {locale === "zh-CN" ? "项子任务" : "tasks"}
        </div>
      )}
      {spec.type !== "END" && <Handle type="source" position={Position.Right} className="!h-2.5 !w-2.5 !bg-indigo-600" />}
    </div>
  );
}

const NODE_TYPES = { wfNode: WorkflowNodeCard };

function runDagreLayout(nodes: Node<StudioNodeData>[], edges: Edge[], direction: "LR" | "TB") {
  const g = new dagre.graphlib.Graph();
  g.setDefaultEdgeLabel(() => ({}));
  g.setGraph({ rankdir: direction, ranksep: 85, nodesep: 50 });
  nodes.forEach((n) => g.setNode(n.id, { width: 205, height: 86 }));
  edges.forEach((e) => g.setEdge(e.source, e.target));
  dagre.layout(g);
  return nodes.map((n) => {
    const pos = g.node(n.id);
    return {
      ...n,
      position: { x: Math.round(pos.x - 100), y: Math.round(pos.y - 42) },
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
    position: def.uiLayout?.positions?.[spec.id] ?? { x: idx * 220, y: 120 },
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
    label: ed.label?.[locale] || (ed.isDefault ? (locale === "zh-CN" ? "默认分支" : "Default") : ed.conditionExpr || ""),
    animated: runtimeMap?.[ed.source] === "COMPLETED" && runtimeMap?.[ed.target] === "ACTIVE",
    markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
    data: {
      conditionExpr: ed.conditionExpr ?? "",
      isDefault: Boolean(ed.isDefault),
      label: ed.label ?? { "zh-CN": "", "en-US": "" },
    },
    style: { stroke: ed.isDefault ? "#94a3b8" : "#6366f1", strokeWidth: 2 },
  }));
  return { nodes, edges };
}

export function WorkflowStudioPanel() {
  const queryClient = useQueryClient();
  const {
    locale,
    accessToken,
    focusedWorkflowInstanceId,
    focusedRecord,
    clearFocusedRecord,
    sectionResetNonce,
  } = useShellStore();
  const isZh = locale === "zh-CN";

  const [tab, setTab] = useState<"runtime" | "designer">("runtime");
  const [runtimeSearch, setRuntimeSearch] = useState("");
  const [runtimeStateFilter, setRuntimeStateFilter] = useState("");
  const [selectedInstId, setSelectedInstId] = useState<string | null>(focusedWorkflowInstanceId);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [actionComment, setActionComment] = useState("");
  const [targetUserId, setTargetUserId] = useState<number>(1501);
  const [returnNodeId, setReturnNodeId] = useState<string>("");
  const [runtimeBanner, setRuntimeBanner] = useState<string | null>(null);

  // Designer state (Innovation Studio grade)
  const [selectedDefId, setSelectedDefId] = useState<string | null>(null);
  const [isBlankDraft, setIsBlankDraft] = useState(false);
  const [designerDir, setDesignerDir] = useState<"LR" | "TB">("LR");
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [designerDefKey, setDesignerDefKey] = useState("itsm.emergency_fulfillment");
  const [designerNameZh, setDesignerNameZh] = useState("");
  const [designerNameEn, setDesignerNameEn] = useState("");
  const [designerDescZh, setDesignerDescZh] = useState("");
  const [designerRunAs, setDesignerRunAs] = useState("Administrator");
  const [variables, setVariables] = useState<WorkflowVariableSpecDTO[]>([
    { name: "requestNo", type: "string", direction: "INPUT", defaultValue: "REQ-202612-0001" },
    { name: "priority", type: "string", direction: "INPUT", defaultValue: "P2" },
    { name: "env", type: "string", direction: "INPUT", defaultValue: "PROD" },
    { name: "requester", type: "string", direction: "INPUT", defaultValue: "employee_li" },
  ]);
  const [newVarName, setNewVarName] = useState("");
  const [newVarType, setNewVarType] = useState<WorkflowVariableSpecDTO["type"]>("string");
  const [newVarDir, setNewVarDir] = useState<WorkflowVariableSpecDTO["direction"]>("INPUT");
  const [newVarDefault, setNewVarDefault] = useState("");

  // Palette search & collapsible groups
  const [paletteQuery, setPaletteQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    activities: true,
    gateways: true,
    platform: true,
    connectors: true,
  });

  // Canvas nodes, edges, selection & undo/redo history
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<StudioNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [undoStack, setUndoStack] = useState<StudioSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<StudioSnapshot[]>([]);
  const [designerBanner, setDesignerBanner] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [deletingDef, setDeletingDef] = useState(false);
  const [confirmDeleteDef, setConfirmDeleteDef] = useState(false);

  // Condition builder state (Edge inspector)
  const [condVar, setCondVar] = useState("priority");
  const [condOp, setCondOp] = useState("==");
  const [condVal, setCondVal] = useState("P1");

  // Header key/value temp inputs (Connector inspector)
  const [newHeaderKey, setNewHeaderKey] = useState("");
  const [newHeaderVal, setNewHeaderVal] = useState("");

  // Live testers (Goja Sandbox + Third-party Connector)
  const [sandboxResult, setSandboxResult] = useState<GojaSandboxResultDTO | null>(null);
  const [sandboxRunning, setSandboxRunning] = useState(false);
  const [connectorResult, setConnectorResult] = useState<ConnectorExecResultDTO | null>(null);
  const [connectorTesting, setConnectorTesting] = useState(false);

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
    if (focusedRecord?.moduleKey === "workflow") {
      setSelectedDefId(focusedRecord.recordId);
      setIsBlankDraft(false);
      setTab("designer");
      clearFocusedRecord();
    }
  }, [focusedRecord, clearFocusedRecord]);

  useEffect(() => {
    if (sectionResetNonce > 0) {
      setTab("runtime");
    }
  }, [sectionResetNonce]);

  const filteredPendingTasks = useMemo(() => {
    const q = runtimeSearch.trim().toLowerCase();
    return pendingTasks.filter((tk) => {
      if (!q) return true;
      return `${tk.title} ${tk.nodeId} ${tk.assigneeName} ${tk.approvalMode} ${tk.nodeType} 待办 pending`
        .toLowerCase()
        .includes(q);
    });
  }, [pendingTasks, runtimeSearch]);

  const filteredInsts = useMemo(() => {
    const q = runtimeSearch.trim().toLowerCase();
    const stateAlias: Record<string, string> = {
      RUNNING: "运行中 进行中 running",
      WAITING: "等待中 审批中 waiting",
      COMPLETED: "已完成 completed",
      REJECTED: "已驳回 rejected",
    };
    return insts.filter((ins) => {
      if (runtimeStateFilter && ins.state !== runtimeStateFilter) return false;
      if (!q) return true;
      return `${ins.instanceNo} ${ins.title} ${ins.defKey} v${ins.defVersion} ${ins.state} ${stateAlias[ins.state] ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [insts, runtimeSearch, runtimeStateFilter]);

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

  const activeDef = useMemo(() => {
    if (selectedDefId) return defs.find((d) => d.id === selectedDefId) ?? defs[0];
    return defs.find((d) => d.status === "ACTIVE") ?? defs[0];
  }, [defs, selectedDefId]);

  useEffect(() => {
    if (activeDef && tab === "designer" && !isBlankDraft) {
      const flow = defToFlow(activeDef, locale);
      setNodes(flow.nodes);
      setEdges(flow.edges);
      setDesignerDir(activeDef.uiLayout?.direction ?? "LR");
      setDesignerDefKey(activeDef.defKey);
      setDesignerNameZh(activeDef.name["zh-CN"]);
      setDesignerNameEn(activeDef.name["en-US"]);
      setDesignerDescZh(activeDef.description?.["zh-CN"] ?? "");
      setDesignerRunAs(activeDef.dag.runAs || "Administrator");
      if (activeDef.dag.variables && activeDef.dag.variables.length > 0) {
        setVariables(activeDef.dag.variables);
      } else {
        setVariables([
          { name: "requestNo", type: "string", direction: "INPUT", defaultValue: "REQ-202612-0001" },
          { name: "priority", type: "string", direction: "INPUT", defaultValue: "P2" },
          { name: "env", type: "string", direction: "INPUT", defaultValue: "PROD" },
          { name: "requester", type: "string", direction: "INPUT", defaultValue: "employee_li" },
        ]);
      }
      setUndoStack([]);
      setRedoStack([]);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
    }
  }, [activeDef, tab, locale, isBlankDraft, setNodes, setEdges]);

  const refreshWorkflow = () => {
    void queryClient.invalidateQueries({ queryKey: ["workflow-definitions"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-instances"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-instance-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["workflow-tasks"] });
    void queryClient.invalidateQueries({ queryKey: ["catalog-requests"] });
  };

  // --- Undo / Redo helpers ---
  const pushHistory = useCallback(() => {
    setUndoStack((prev) => [...prev.slice(-24), { nodes, edges }]);
    setRedoStack([]);
  }, [nodes, edges]);

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, { nodes, edges }]);
    setUndoStack((u) => u.slice(0, -1));
    setNodes(prev.nodes);
    setEdges(prev.edges);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, { nodes, edges }]);
    setRedoStack((r) => r.slice(0, -1));
    setNodes(next.nodes);
    setEdges(next.edges);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  };

  // --- Delete Node / Edge (supports Toolbar, Inspector, and Keyboard Delete/Backspace!) ---
  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      pushHistory();
      setNodes((nds) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
      if (selectedNodeId === nodeId) setSelectedNodeId(null);
      setDesignerBanner({
        tone: "ok",
        text: isZh ? `已删除节点 ${nodeId} 及其关联连线（支持撤销）。` : `Deleted node ${nodeId} and connected edges.`,
      });
    },
    [pushHistory, setNodes, setEdges, selectedNodeId, isZh],
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      pushHistory();
      setEdges((eds) => eds.filter((e) => e.id !== edgeId));
      if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
    },
    [pushHistory, setEdges, selectedEdgeId],
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedNodeId) {
      handleDeleteNode(selectedNodeId);
    } else if (selectedEdgeId) {
      handleDeleteEdge(selectedEdgeId);
    }
  }, [selectedNodeId, selectedEdgeId, handleDeleteNode, handleDeleteEdge]);

  const handleDuplicateSelectedNode = () => {
    const src = nodes.find((n) => n.id === selectedNodeId);
    if (!src) return;
    pushHistory();
    const newId = `${src.data.spec.type.toLowerCase()}_${Date.now() % 10000}`;
    const clonedSpec: WorkflowNodeSpecDTO = {
      ...JSON.parse(JSON.stringify(src.data.spec)),
      id: newId,
      label: {
        "zh-CN": `${src.data.spec.label["zh-CN"]} (副本)`,
        "en-US": `${src.data.spec.label["en-US"]} (Copy)`,
      },
    };
    const clonedNode: Node<StudioNodeData> = {
      id: newId,
      type: "wfNode",
      position: { x: src.position.x + 40, y: src.position.y + 60 },
      data: { spec: clonedSpec, locale },
    };
    setNodes((nds) => [...nds, clonedNode]);
    setSelectedNodeId(newId);
    setSelectedEdgeId(null);
  };

  const handleNewBlankFlow = () => {
    pushHistory();
    setIsBlankDraft(true);
    const key = `itsm.custom_flow_${Date.now() % 10000}`;
    setDesignerDefKey(key);
    setDesignerNameZh("新建自定义编排流程");
    setDesignerNameEn("New Custom Orchestration Flow");
    setDesignerDescZh("可视化编排的全新自动化与审批工作流");
    setDesignerRunAs("Administrator");
    const startNode: Node<StudioNodeData> = {
      id: "start",
      type: "wfNode",
      position: { x: 80, y: 180 },
      data: { spec: { id: "start", type: "START", label: { "zh-CN": "开始", "en-US": "Start" } }, locale },
    };
    const endNode: Node<StudioNodeData> = {
      id: "end",
      type: "wfNode",
      position: { x: 520, y: 180 },
      data: { spec: { id: "end", type: "END", label: { "zh-CN": "结束", "en-US": "End" } }, locale },
    };
    setNodes([startNode, endNode]);
    setEdges([
      {
        id: `e_init_${Date.now()}`,
        source: "start",
        target: "end",
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
        style: { stroke: "#6366f1", strokeWidth: 2 },
        data: { conditionExpr: "", isDefault: false, label: { "zh-CN": "", "en-US": "" } },
      },
    ]);
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    setDesignerBanner({
      tone: "ok",
      text: isZh
        ? `已创建空白流程草稿 ${key}，请从左侧组件库点击添加审批、网关或第三方系统节点。`
        : `Created blank draft ${key}. Add nodes from the left palette.`,
    });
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
      pushHistory();
      setEdges((eds) =>
        addEdge(
          {
            ...params,
            id: `e_${Date.now()}`,
            markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 },
            style: { stroke: "#6366f1", strokeWidth: 2 },
            data: { conditionExpr: "", isDefault: false, label: { "zh-CN": "", "en-US": "" } },
          },
          eds,
        ),
      );
    },
    [pushHistory, setEdges],
  );

  const handleAddPresetNode = (preset: PalettePreset) => {
    pushHistory();
    const id = `${preset.key}_${Date.now() % 10000}`;
    const spec: WorkflowNodeSpecDTO = {
      id,
      type: preset.nodeType,
      label: { "zh-CN": preset.labelZh, "en-US": preset.labelEn },
      config: preset.defaultConfig ? JSON.parse(JSON.stringify(preset.defaultConfig)) : {},
    };
    const newNode: Node<StudioNodeData> = {
      id,
      type: "wfNode",
      position: { x: 220 + (nodes.length % 5) * 140, y: 110 + (nodes.length % 3) * 95 },
      data: { spec, locale },
    };
    setNodes((nds) => [...nds, newNode]);
    setSelectedNodeId(id);
    setSelectedEdgeId(null);
    setSandboxResult(null);
    setConnectorResult(null);
  };

  const handleAutoLayout = (dir: "LR" | "TB") => {
    pushHistory();
    setDesignerDir(dir);
    setNodes((nds) => runDagreLayout(nds, edges, dir));
  };

  const updateSelectedNodeSpec = (updater: (spec: WorkflowNodeSpecDTO) => WorkflowNodeSpecDTO) => {
    if (!selectedNodeId) return;
    setNodes((nds) =>
      nds.map((n) => (n.id === selectedNodeId ? { ...n, data: { ...n.data, spec: updater(n.data.spec) } } : n)),
    );
  };

  const updateSelectedEdgeData = (
    updater: (cur: { conditionExpr: string; isDefault: boolean; label: { "zh-CN": string; "en-US": string } }) => {
      conditionExpr: string;
      isDefault: boolean;
      label: { "zh-CN": string; "en-US": string };
    },
  ) => {
    if (!selectedEdgeId) return;
    setEdges((eds) =>
      eds.map((ed) => {
        if (ed.id !== selectedEdgeId) return ed;
        const curData = (ed.data ?? {}) as {
          conditionExpr?: string;
          isDefault?: boolean;
          label?: { "zh-CN": string; "en-US": string };
        };
        const next = updater({
          conditionExpr: curData.conditionExpr ?? "",
          isDefault: Boolean(curData.isDefault),
          label: curData.label ?? { "zh-CN": "", "en-US": "" },
        });
        return {
          ...ed,
          label: next.label[locale] || (next.isDefault ? (isZh ? "默认分支" : "Default") : next.conditionExpr),
          style: { stroke: next.isDefault ? "#94a3b8" : "#6366f1", strokeWidth: 2 },
          data: next,
        };
      }),
    );
  };

  const buildConditionClause = () => {
    const trimmedVal = condVal.trim();
    const isNumericOrBool = trimmedVal === "true" || trimmedVal === "false" || (!Number.isNaN(Number(trimmedVal)) && trimmedVal !== "");
    const literal = isNumericOrBool ? trimmedVal : `"${trimmedVal.replace(/"/g, '\\"')}"`;
    if (condOp === "contains") {
      return `${condVar} contains ${literal}`;
    }
    return `${condVar} ${condOp} ${literal}`;
  };

  const applyConditionBuilder = (mode: "replace" | "and" | "or") => {
    const clause = buildConditionClause();
    updateSelectedEdgeData((cur) => {
      const existing = cur.conditionExpr.trim();
      const nextExpr =
        mode === "replace" || !existing
          ? clause
          : mode === "and"
            ? `(${existing}) && (${clause})`
            : `(${existing}) || (${clause})`;
      return { ...cur, conditionExpr: nextExpr, isDefault: false };
    });
  };

  const handlePublishImmutableVersion = async () => {
    if (!accessToken || publishing) return;
    setPublishing(true);
    setDesignerBanner(null);
    const dag: WorkflowDAGDTO = {
      runAs: designerRunAs,
      variables,
      nodes: nodes.map((n) => n.data.spec),
      edges: edges.map((e) => {
        const d = (e.data ?? {}) as {
          conditionExpr?: string;
          isDefault?: boolean;
          label?: { "zh-CN": string; "en-US": string };
        };
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          label: d.label && (d.label["zh-CN"] || d.label["en-US"]) ? d.label : undefined,
          conditionExpr: String(d.conditionExpr ?? ""),
          isDefault: Boolean(d.isDefault),
        };
      }),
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
        description: { "zh-CN": designerDescZh, "en-US": designerDescZh },
        bundleId: "itsm.incident",
        dag,
        uiLayout,
      });
      setIsBlankDraft(false);
      setSelectedDefId(res.data.definition.id);
      setDesignerBanner({
        tone: "ok",
        text: isZh
          ? `✅ 工作流创建/发布成功！已保存为「${res.data.definition.name["zh-CN"]} (${res.data.definition.defKey} v${res.data.definition.version})」，所有业务模块（变更/事件/服务目录）现已可直接下拉引用。`
          : `✅ Published "${res.data.definition.name["en-US"]}" (${res.data.definition.defKey} v${res.data.definition.version})! Ready to bind across Change, Incident & Service Catalog.`,
      });
      refreshWorkflow();
    } catch (err) {
      setDesignerBanner({
        tone: "error",
        text: err instanceof Error ? err.message : "Publish failed",
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleDeleteActiveDefinition = async () => {
    if (!accessToken || !activeDef || isBlankDraft || deletingDef) return;
    setDeletingDef(true);
    setDesignerBanner(null);
    try {
      await deleteWorkflowDefinition(accessToken, activeDef.id);
      const deletedLabel = `${activeDef.name[locale]} (${activeDef.defKey} v${activeDef.version})`;
      setConfirmDeleteDef(false);
      setSelectedDefId("");
      setDesignerBanner({
        tone: "ok",
        text: isZh ? `🗑️ 已删除工作流版本：${deletedLabel}` : `🗑️ Deleted workflow version: ${deletedLabel}`,
      });
      refreshWorkflow();
    } catch (err) {
      setConfirmDeleteDef(false);
      let msg = err instanceof Error ? err.message : (isZh ? "删除失败" : "Delete failed");
      try {
        const parsed = JSON.parse(msg) as { detail?: string };
        if (parsed.detail) msg = parsed.detail;
      } catch {
        // plain text error
      }
      setDesignerBanner({
        tone: "error",
        text: msg,
      });
    } finally {
      setDeletingDef(false);
    }
  };

  const buildSampleContext = (): Record<string, unknown> => {
    const ctx: Record<string, unknown> = {
      requestNo: "REQ-202612-0001",
      priority: "P1",
      env: "PROD",
      requester: "employee_li",
      primaryCiId: 6001,
    };
    for (const v of variables) {
      if (v.name && v.defaultValue !== undefined && v.defaultValue !== "") {
        ctx[v.name] = v.defaultValue;
      }
    }
    return ctx;
  };

  const handleRunSandboxTest = async (script: string) => {
    if (!accessToken) return;
    setSandboxRunning(true);
    try {
      const res = await testGojaSandbox(accessToken, {
        script,
        input: buildSampleContext(),
        timeoutMs: 120,
      });
      setSandboxResult(res.data.result);
    } finally {
      setSandboxRunning(false);
    }
  };

  const handleTestConnector = async (cfg: WorkflowNodeConfigDTO) => {
    if (!accessToken) return;
    setConnectorTesting(true);
    setConnectorResult(null);
    try {
      const res = await testWorkflowConnector(accessToken, {
        connectorType: cfg.connectorType ?? "REST_HTTP",
        httpMethod: cfg.httpMethod ?? "POST",
        webhookUrl: cfg.webhookUrl ?? "https://httpbin.org/post",
        httpHeaders: cfg.httpHeaders,
        authType: cfg.authType ?? "NONE",
        authToken: cfg.authToken,
        bodyTemplate: cfg.bodyTemplate,
        liveHttp: Boolean(cfg.liveHttp),
        timeoutSeconds: cfg.timeoutSeconds ?? 6,
        retryCount: cfg.retryCount ?? 0,
        gojaScript: cfg.gojaScript,
        timeoutMs: cfg.gojaTransformTimeoutMs ?? 200,
        context: buildSampleContext(),
      });
      setConnectorResult(res.data.result);
    } catch (err) {
      setConnectorResult({
        liveExecuted: Boolean(cfg.liveHttp),
        httpMethod: cfg.httpMethod ?? "POST",
        resolvedUrl: cfg.webhookUrl ?? "",
        statusCode: 0,
        attempts: 1,
        elapsedMs: 0,
        sandboxMs: 0,
        timedOut: false,
        errorMsg: err instanceof Error ? err.message : "Connector test failed",
      });
    } finally {
      setConnectorTesting(false);
    }
  };

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId);

  const filteredPalette = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    if (!q) return PALETTE_GROUPS;
    return PALETTE_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter(
        (it) =>
          it.labelZh.toLowerCase().includes(q) ||
          it.labelEn.toLowerCase().includes(q) ||
          it.descZh.toLowerCase().includes(q) ||
          it.descEn.toLowerCase().includes(q),
      ),
    })).filter((g) => g.items.length > 0);
  }, [paletteQuery]);

  const availableConditionVars = useMemo(() => {
    const names = new Set(["priority", "env", "category", "requester", "requestNo", "urgency"]);
    for (const v of variables) {
      if (v.name.trim()) names.add(v.name.trim());
    }
    return Array.from(names);
  }, [variables]);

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
              <span>{isZh ? "可视化流程编排工作台 (Innovation Studio)" : "Process Designer Studio"}</span>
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

          {/* Runtime Search & Status Filter Bar */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3 shadow-xs ring-1 ring-slate-900/[0.06] text-xs">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                value={runtimeSearch}
                onChange={(e) => setRuntimeSearch(e.target.value)}
                placeholder={isZh ? "按流程单号、标题、流程标识、状态或处理人搜索..." : "Search instance no, title, status, assignee..."}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-8 pr-3 py-1.5 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <select
              value={runtimeStateFilter}
              onChange={(e) => setRuntimeStateFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">{isZh ? "全部实例状态" : "All States"}</option>
              <option value="RUNNING">{isZh ? "运行中 (RUNNING)" : "RUNNING"}</option>
              <option value="WAITING">{isZh ? "审批等待中 (WAITING)" : "WAITING"}</option>
              <option value="COMPLETED">{isZh ? "已完成 (COMPLETED)" : "COMPLETED"}</option>
              <option value="REJECTED">{isZh ? "已驳回 (REJECTED)" : "REJECTED"}</option>
            </select>
            <span className="text-slate-500 font-medium">
              {isZh ? `待办 ${filteredPendingTasks.length} · 实例 ${filteredInsts.length}` : `${filteredPendingTasks.length} tasks · ${filteredInsts.length} instances`}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 items-start">
            {/* Left 4 cols: Pending Chinese Approval & Sub-Task Inbox */}
            <div className="lg:col-span-4 space-y-4">
              <FormlessCard
                className="p-4 space-y-3"
                title={isZh ? `待办审批与拆单任务 (${filteredPendingTasks.length})` : `Pending Tasks (${filteredPendingTasks.length})`}
                subtitle={isZh ? "支持或签/会签/前加签/后加签/转交/退回历史节点" : "Supports Any-One, Quorum, Pre/Post Add-Sign, Delegate, Return"}
              >
                {filteredPendingTasks.length === 0 ? (
                  <div className="rounded-xl bg-emerald-50/70 p-4 text-center text-xs text-emerald-700">
                    {isZh ? "当前无匹配待办任务。" : "No matching pending tasks."}
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                    {filteredPendingTasks.map((tk) => {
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
              <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-white p-3.5 shadow-xs ring-1 ring-slate-900/[0.06]">
                <span className="text-xs font-bold text-slate-700 mr-1">
                  {isZh ? `流程实例 (${filteredInsts.length}):` : `Instances (${filteredInsts.length}):`}
                </span>
                {filteredInsts.map((ins) => (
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
      {/* TAB 2: BMC INNOVATION STUDIO-GRADE VISUAL WORKFLOW DESIGNER           */}
      {/* ===================================================================== */}
      {tab === "designer" && (
        <div className="space-y-3">
          {/* Innovation Studio Top Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white px-4 py-2.5 shadow-xs ring-1 ring-slate-900/[0.06] text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={isBlankDraft ? "__draft__" : activeDef?.id ?? ""}
                onChange={(e) => {
                  if (e.target.value !== "__draft__") {
                    setIsBlankDraft(false);
                    setSelectedDefId(e.target.value);
                  }
                }}
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-800 cursor-pointer max-w-[260px]"
              >
                {isBlankDraft && <option value="__draft__">{isZh ? "★ 新建空白草稿" : "★ New Blank Draft"}</option>}
                {defs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name[locale]} ({d.defKey} v{d.version})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteDef(false);
                  handleNewBlankFlow();
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                title={isZh ? "新建空白流程" : "New Blank Process"}
              >
                <FilePlus2 className="h-3.5 w-3.5 text-indigo-600" />
                <span>{isZh ? "新建流程" : "New"}</span>
              </button>

              {!isBlankDraft && activeDef && !confirmDeleteDef && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteDef(true)}
                  className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                  title={isZh ? "删除当前选中的工作流版本" : "Delete Selected Workflow Version"}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{isZh ? "删除流程" : "Delete Flow"}</span>
                </button>
              )}

              {!isBlankDraft && activeDef && confirmDeleteDef && (
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs">
                  <span>{isZh ? `确认删除 v${activeDef.version}?` : `Delete v${activeDef.version}?`}</span>
                  <button
                    type="button"
                    disabled={deletingDef}
                    onClick={() => void handleDeleteActiveDefinition()}
                    className="rounded-md bg-white px-2 py-0.5 text-rose-700 hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                  >
                    {deletingDef ? "..." : isZh ? "确认" : "Yes"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteDef(false)}
                    className="rounded-md bg-rose-700 px-2 py-0.5 text-white hover:bg-rose-800 cursor-pointer"
                  >
                    {isZh ? "取消" : "No"}
                  </button>
                </span>
              )}

              <span className="h-4 w-px bg-slate-200" />

              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1.5 text-slate-700 hover:bg-slate-200 disabled:opacity-35 cursor-pointer"
                title={isZh ? "撤销" : "Undo"}
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1.5 text-slate-700 hover:bg-slate-200 disabled:opacity-35 cursor-pointer"
                title={isZh ? "重做" : "Redo"}
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                disabled={!selectedNodeId}
                onClick={handleDuplicateSelectedNode}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2.5 py-1.5 font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-35 cursor-pointer"
                title={isZh ? "复制选中节点" : "Duplicate Node"}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{isZh ? "复制" : "Copy"}</span>
              </button>

              <button
                type="button"
                disabled={!selectedNodeId && !selectedEdgeId}
                onClick={handleDeleteSelected}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2.5 py-1.5 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 disabled:opacity-35 cursor-pointer"
                title={isZh ? "删除选中节点或连线 (Delete / Backspace)" : "Delete Selected Node or Edge"}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{isZh ? "删除选中" : "Delete"}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-700 cursor-pointer select-none">
                <Grid3X3 className="h-3.5 w-3.5 text-slate-500" />
                <input
                  type="checkbox"
                  checked={snapToGrid}
                  onChange={(e) => setSnapToGrid(e.target.checked)}
                />
                <span>{isZh ? "对齐网格" : "Snap Grid"}</span>
              </label>

              <button
                type="button"
                onClick={() => handleAutoLayout("LR")}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-indigo-600" />
                <span>LR</span>
              </button>
              <button
                type="button"
                onClick={() => handleAutoLayout("TB")}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-teal-600" />
                <span>TB</span>
              </button>
              <button
                type="button"
                disabled={publishing}
                onClick={() => void handlePublishImmutableVersion()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>
                  {publishing
                    ? isZh
                      ? "正在发布..."
                      : "Publishing..."
                    : isBlankDraft
                      ? isZh
                        ? "创建并发布流程"
                        : "Create & Publish"
                      : isZh
                        ? "发布不可变新版本"
                        : "Publish New Version"}
                </span>
              </button>
            </div>
          </div>

          {designerBanner && (
            <div
              className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs font-semibold shadow-sm ring-1 ${
                designerBanner.tone === "ok"
                  ? "bg-emerald-50 text-emerald-900 ring-emerald-300"
                  : "bg-rose-50 text-rose-800 ring-rose-300"
              }`}
            >
              <div className="flex items-center gap-2">
                {designerBanner.tone === "ok" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                )}
                <span>{designerBanner.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setDesignerBanner(null)}
                className="rounded-lg px-2 py-0.5 text-[11px] hover:bg-black/5 cursor-pointer"
              >
                {isZh ? "关闭" : "Dismiss"}
              </button>
            </div>
          )}

          {/* 3-Pane Innovation Studio Layout: Left Palette (2.5) | Center Canvas (6.5) | Right Properties (3) */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 items-start">
            {/* LEFT PANE: Categorized Searchable Collapsible Palette */}
            <div className="lg:col-span-3 xl:col-span-2 rounded-2xl bg-white p-3 shadow-xs ring-1 ring-slate-200 space-y-2.5 max-h-[650px] overflow-y-auto">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold text-slate-800">{isZh ? "流程组件库 (Palette)" : "Palette"}</span>
                <span className="text-[10px] text-slate-400">{nodes.length}N / {edges.length}E</span>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={paletteQuery}
                  onChange={(e) => setPaletteQuery(e.target.value)}
                  placeholder={isZh ? "搜索节点 / 连接器..." : "Search palette..."}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-7 pr-2 py-1.5 text-[11px] focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-2">
                {filteredPalette.map((grp) => {
                  const open = openGroups[grp.id] !== false;
                  return (
                    <div key={grp.id} className="border-t border-slate-100 pt-2 first:border-t-0 first:pt-0">
                      <button
                        type="button"
                        onClick={() => setOpenGroups((prev) => ({ ...prev, [grp.id]: !open }))}
                        className="flex w-full items-center justify-between px-1 py-1 text-[10px] font-bold tracking-wider text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        <span>{isZh ? grp.titleZh : grp.titleEn}</span>
                        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                      </button>
                      {open && (
                        <div className="mt-1 space-y-1">
                          {grp.items.map((item) => (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => handleAddPresetNode(item)}
                              className="group flex w-full items-start gap-2 rounded-xl border border-slate-200/70 bg-slate-50/70 px-2.5 py-2 text-left transition hover:border-indigo-300 hover:bg-indigo-50/50 cursor-pointer"
                            >
                              <span className="mt-0.5">{renderPaletteIcon(item.icon)}</span>
                              <div className="min-w-0 flex-1">
                                <div className="text-[11px] font-semibold text-slate-800 group-hover:text-indigo-800 truncate">
                                  {isZh ? item.labelZh : item.labelEn}
                                </div>
                                <div className="text-[9px] text-slate-400 truncate">
                                  {isZh ? item.descZh : item.descEn}
                                </div>
                              </div>
                              <Plus className="h-3 w-3 text-slate-300 group-hover:text-indigo-600 shrink-0 mt-0.5" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* CENTER PANE: Interactive React Flow Canvas with Grid, Delete Key, Pane Click */}
            <div className="lg:col-span-6 xl:col-span-7 h-[650px] rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden relative">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                snapToGrid={snapToGrid}
                snapGrid={[16, 16]}
                deleteKeyCode={["Delete", "Backspace"]}
                onNodesDelete={(deleted) => {
                  const delIds = new Set(deleted.map((d) => d.id));
                  if (selectedNodeId && delIds.has(selectedNodeId)) setSelectedNodeId(null);
                }}
                onEdgesDelete={(deleted) => {
                  const delIds = new Set(deleted.map((d) => d.id));
                  if (selectedEdgeId && delIds.has(selectedEdgeId)) setSelectedEdgeId(null);
                }}
                onNodeClick={(_, n) => {
                  setSelectedNodeId(n.id);
                  setSelectedEdgeId(null);
                  setSandboxResult(null);
                  setConnectorResult(null);
                }}
                onEdgeClick={(_, e) => {
                  setSelectedEdgeId(e.id);
                  setSelectedNodeId(null);
                }}
                onPaneClick={() => {
                  setSelectedNodeId(null);
                  setSelectedEdgeId(null);
                }}
                fitView
              >
                <Background gap={16} size={1} color="#cbd5e1" />
                <Controls />
                <MiniMap nodeStrokeWidth={3} zoomable pannable />
              </ReactFlow>
              <div className="pointer-events-none absolute bottom-3 left-14 rounded-lg bg-white/90 px-2.5 py-1 text-[10px] text-slate-500 shadow-xs ring-1 ring-slate-200">
                {isZh
                  ? "提示：点击节点/连线配置属性；按 Delete/Backspace 或点顶部「删除选中」删除；点击空白画布编辑流程变量"
                  : "Tip: Click node/edge to configure; press Delete/Backspace to remove; click blank canvas for Process Variables"}
              </div>
            </div>

            {/* RIGHT PANE: Context-Aware Properties Inspector (Process General+Variables / Node / Edge) */}
            <div className="lg:col-span-3 xl:col-span-3 rounded-2xl bg-white p-4 shadow-xs ring-1 ring-slate-200 space-y-3 text-xs max-h-[650px] overflow-y-auto">
              {/* MODE 1: PROCESS PROPERTIES & VARIABLES (when nothing selected) */}
              {!selectedNode && !selectedEdge && (
                <div className="space-y-4">
                  <div className="flex items-center gap-1.5 border-b border-slate-100 pb-2 font-bold text-slate-900">
                    <Sliders className="h-4 w-4 text-indigo-600" />
                    <span>{isZh ? "流程全局属性 (Properties)" : "Process Properties"}</span>
                  </div>

                  <div className="space-y-2.5">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {isZh ? "基础信息 (GENERAL)" : "GENERAL"}
                    </div>
                    <label className="block">
                      <span className="text-slate-600">{isZh ? "流程标识 Key (defKey)" : "Definition Key"}</span>
                      <input
                        value={designerDefKey}
                        onChange={(e) => setDesignerDefKey(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px]"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">{isZh ? "流程名称 (中文)" : "Process Name (ZH)"}</span>
                      <input
                        value={designerNameZh}
                        onChange={(e) => setDesignerNameZh(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">{isZh ? "流程名称 (EN)" : "Process Name (EN)"}</span>
                      <input
                        value={designerNameEn}
                        onChange={(e) => setDesignerNameEn(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">{isZh ? "流程描述" : "Description"}</span>
                      <textarea
                        rows={2}
                        value={designerDescZh}
                        onChange={(e) => setDesignerDescZh(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-600">{isZh ? "执行身份 (Run As)" : "Run As"}</span>
                      <select
                        value={designerRunAs}
                        onChange={(e) => setDesignerRunAs(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                      >
                        <option value="Administrator">Administrator (系统管理员权限)</option>
                        <option value="Current User">Current User (发起人上下文)</option>
                        <option value="Automation Bot">Automation Bot (自动化执行账号)</option>
                      </select>
                    </label>
                  </div>

                  {/* Process Variables CRUD */}
                  <div className="space-y-2.5 border-t border-slate-100 pt-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <Variable className="h-3.5 w-3.5 text-indigo-600" />
                        <span>{isZh ? `流程变量 (${variables.length})` : `VARIABLES (${variables.length})`}</span>
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {variables.map((v, idx) => (
                        <div
                          key={`${v.name}-${idx}`}
                          className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 ring-1 ring-slate-200/70"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <code className="font-mono text-[11px] font-bold text-indigo-700">{v.name}</code>
                              <span className="rounded bg-slate-200 px-1 text-[9px] text-slate-600">{v.type}</span>
                              <span className="rounded bg-indigo-100 px-1 text-[9px] text-indigo-700">{v.direction}</span>
                            </div>
                            {v.defaultValue !== undefined && v.defaultValue !== "" && (
                              <div className="text-[10px] text-slate-400 truncate">
                                default: {String(v.defaultValue)}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setVariables((prev) => prev.filter((_, i) => i !== idx))}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            title={isZh ? "删除变量" : "Remove Variable"}
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Add New Variable Box */}
                    <div className="rounded-xl bg-indigo-50/50 p-2.5 ring-1 ring-indigo-200/70 space-y-2">
                      <div className="text-[10px] font-bold text-indigo-900">
                        {isZh ? "+ 新增流程变量（可用于连线条件 & 接口 {{变量}}）" : "+ Add Process Variable"}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          value={newVarName}
                          onChange={(e) => setNewVarName(e.target.value)}
                          placeholder={isZh ? "变量名 如 budget" : "Name e.g. budget"}
                          className="rounded-lg border border-indigo-200 bg-white px-2 py-1 font-mono text-[11px]"
                        />
                        <input
                          value={newVarDefault}
                          onChange={(e) => setNewVarDefault(e.target.value)}
                          placeholder={isZh ? "默认值 (可选)" : "Default value"}
                          className="rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[11px]"
                        />
                        <select
                          value={newVarType}
                          onChange={(e) => setNewVarType(e.target.value as WorkflowVariableSpecDTO["type"])}
                          className="rounded-lg border border-indigo-200 bg-white px-1.5 py-1 text-[11px]"
                        >
                          <option value="string">string</option>
                          <option value="number">number</option>
                          <option value="boolean">boolean</option>
                          <option value="object">object</option>
                        </select>
                        <select
                          value={newVarDir}
                          onChange={(e) => setNewVarDir(e.target.value as WorkflowVariableSpecDTO["direction"])}
                          className="rounded-lg border border-indigo-200 bg-white px-1.5 py-1 text-[11px]"
                        >
                          <option value="INPUT">INPUT</option>
                          <option value="LOCAL">LOCAL</option>
                          <option value="OUTPUT">OUTPUT</option>
                        </select>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nm = newVarName.trim();
                          if (!nm) return;
                          setVariables((prev) => [
                            ...prev,
                            { name: nm, type: newVarType, direction: newVarDir, defaultValue: newVarDefault || undefined },
                          ]);
                          setNewVarName("");
                          setNewVarDefault("");
                        }}
                        className="w-full rounded-lg bg-indigo-600 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 cursor-pointer"
                      >
                        {isZh ? "添加变量" : "Add Variable"}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* MODE 2: NODE PROPERTIES INSPECTOR */}
              {selectedNode && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">
                        {isZh ? `节点属性 (${selectedNode.data.spec.type})` : `Node (${selectedNode.data.spec.type})`}
                      </div>
                      <code className="font-mono text-[10px] text-slate-400">{selectedNode.id}</code>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={handleDuplicateSelectedNode}
                        className="rounded-lg bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200 cursor-pointer"
                        title={isZh ? "复制此节点" : "Duplicate Node"}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteNode(selectedNode.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>{isZh ? "删除" : "Delete"}</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-slate-500">{isZh ? "中文名称" : "Label (ZH)"}</span>
                      <input
                        value={selectedNode.data.spec.label["zh-CN"]}
                        onChange={(e) =>
                          updateSelectedNodeSpec((s) => ({ ...s, label: { ...s.label, "zh-CN": e.target.value } }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-500">{isZh ? "英文名称" : "Label (EN)"}</span>
                      <input
                        value={selectedNode.data.spec.label["en-US"]}
                        onChange={(e) =>
                          updateSelectedNodeSpec((s) => ({ ...s, label: { ...s.label, "en-US": e.target.value } }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                      />
                    </label>
                  </div>

                  <label className="block">
                    <span className="text-slate-500">{isZh ? "节点说明" : "Description"}</span>
                    <input
                      value={selectedNode.data.spec.config?.description ?? ""}
                      onChange={(e) =>
                        updateSelectedNodeSpec((s) => ({
                          ...s,
                          config: { ...s.config, description: e.target.value },
                        }))
                      }
                      placeholder={isZh ? "描述该节点的业务职责..." : "Node responsibility..."}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                    />
                  </label>

                  {/* Node-Level Entry Condition Guard (All non-START/END nodes) */}
                  {selectedNode.data.spec.type !== "START" && selectedNode.data.spec.type !== "END" && (
                    <div className="rounded-xl bg-amber-50/60 p-2.5 ring-1 ring-amber-200/80 space-y-1.5">
                      <span className="font-semibold text-amber-900">
                        {isZh ? "节点执行条件 / 跳过守卫 (expr)" : "Node Entry Guard (expr)"}
                      </span>
                      <input
                        value={selectedNode.data.spec.config?.entryConditionExpr ?? ""}
                        onChange={(e) =>
                          updateSelectedNodeSpec((s) => ({
                            ...s,
                            config: { ...s.config, entryConditionExpr: e.target.value },
                          }))
                        }
                        placeholder='留空始终执行；如 env == "PROD"'
                        className="w-full rounded-lg border border-amber-200 bg-white px-2 py-1 font-mono text-[11px]"
                      />
                      <div className="flex flex-wrap gap-1">
                        {['priority == "P1"', 'env == "PROD"', 'priority != "P4"'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, entryConditionExpr: preset },
                              }))
                            }
                            className="rounded bg-white px-1.5 py-0.5 font-mono text-[9px] text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100 cursor-pointer"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* APPROVAL Node Config */}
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
                      <div>
                        <div className="font-semibold text-indigo-900 mb-1">{isZh ? "指定审批人（多选）" : "Approvers"}</div>
                        <div className="space-y-1 max-h-28 overflow-y-auto rounded-lg bg-white p-2 ring-1 ring-indigo-100">
                          {users.map((u) => {
                            const curIds = selectedNode.data.spec.config?.assigneeUserIds ?? [];
                            const checked = curIds.includes(u.userId);
                            return (
                              <label key={u.userId} className="flex items-center gap-2 text-[11px] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) => {
                                    const nextIds = e.target.checked
                                      ? [...curIds, u.userId]
                                      : curIds.filter((id) => id !== u.userId);
                                    updateSelectedNodeSpec((s) => ({
                                      ...s,
                                      config: { ...s.config, assigneeUserIds: nextIds },
                                    }));
                                  }}
                                />
                                <span>
                                  {u.displayName[locale]} ({u.username})
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="text-indigo-900">{isZh ? "超时工作分钟" : "Due Work Min"}</span>
                          <input
                            type="number"
                            min={0}
                            value={selectedNode.data.spec.config?.dueWorkMinutes ?? 120}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, dueWorkMinutes: Number(e.target.value) },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-indigo-200 bg-white px-2 py-1 font-mono text-xs"
                          />
                        </label>
                        <label className="block">
                          <span className="text-indigo-900">{isZh ? "超时策略" : "Timeout Action"}</span>
                          <select
                            value={selectedNode.data.spec.config?.timeoutAction ?? "NONE"}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: {
                                  ...s.config,
                                  timeoutAction: e.target.value as WorkflowNodeConfigDTO["timeoutAction"],
                                },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-indigo-200 bg-white px-1.5 py-1 text-[11px]"
                          >
                            <option value="NONE">{isZh ? "仅提醒" : "Notify Only"}</option>
                            <option value="AUTO_ESCALATE">{isZh ? "自动升级主管" : "Auto Escalate"}</option>
                            <option value="AUTO_APPROVE">{isZh ? "自动通过" : "Auto Approve"}</option>
                            <option value="AUTO_REJECT">{isZh ? "自动驳回" : "Auto Reject"}</option>
                          </select>
                        </label>
                      </div>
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

                  {/* SUB_TASK Node Config */}
                  {selectedNode.data.spec.type === "SUB_TASK" && (
                    <div className="space-y-2 rounded-xl bg-teal-50/70 p-3 ring-1 ring-teal-200">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-teal-900">{isZh ? "拆分子任务清单" : "Sub-Task Items"}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const list = selectedNode.data.spec.config?.subTaskTitles ?? [];
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, subTaskTitles: [...list, `执行子任务 ${list.length + 1}`] },
                            }));
                          }}
                          className="rounded bg-teal-600 px-2 py-0.5 text-[10px] font-semibold text-white cursor-pointer"
                        >
                          + {isZh ? "新增子任务" : "Add"}
                        </button>
                      </div>
                      {(selectedNode.data.spec.config?.subTaskTitles ?? []).map((title, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            value={title}
                            onChange={(e) => {
                              const next = [...(selectedNode.data.spec.config?.subTaskTitles ?? [])];
                              next[idx] = e.target.value;
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, subTaskTitles: next },
                              }));
                            }}
                            className="flex-1 rounded-lg border border-teal-200 bg-white px-2 py-1 text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = (selectedNode.data.spec.config?.subTaskTitles ?? []).filter((_, i) => i !== idx);
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, subTaskTitles: next },
                              }));
                            }}
                            className="rounded p-1 text-rose-500 hover:bg-rose-50 cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* CONDITION Gateway Outgoing Branches Quick Overview */}
                  {selectedNode.data.spec.type === "CONDITION" && (
                    <div className="space-y-2 rounded-xl bg-amber-50/70 p-3 ring-1 ring-amber-200">
                      <div className="font-semibold text-amber-900">
                        {isZh ? "出向条件分支一览（点击编辑）" : "Outgoing Branches"}
                      </div>
                      {edges.filter((e) => e.source === selectedNode.id).length === 0 ? (
                        <div className="text-[11px] text-amber-700">
                          {isZh ? "请从右侧圆点连线到下游节点以添加分支条件。" : "Connect this gateway to downstream nodes."}
                        </div>
                      ) : (
                        edges
                          .filter((e) => e.source === selectedNode.id)
                          .map((ed) => {
                            const d = (ed.data ?? {}) as { conditionExpr?: string; isDefault?: boolean };
                            return (
                              <button
                                key={ed.id}
                                type="button"
                                onClick={() => {
                                  setSelectedEdgeId(ed.id);
                                  setSelectedNodeId(null);
                                }}
                                className="flex w-full items-center justify-between rounded-lg bg-white px-2.5 py-1.5 text-left ring-1 ring-amber-200 hover:bg-amber-100/50 cursor-pointer"
                              >
                                <span className="truncate font-mono text-[10px] text-slate-800">
                                  → {ed.target}: {d.isDefault ? "DEFAULT" : d.conditionExpr || "(空条件)"}
                                </span>
                                <ChevronRight className="h-3 w-3 text-amber-700 shrink-0" />
                              </button>
                            );
                          })
                      )}
                    </div>
                  )}

                  {/* AI_AGENT Node Config */}
                  {selectedNode.data.spec.type === "AI_AGENT" && (
                    <div className="space-y-2 rounded-xl bg-rose-50/70 p-3 ring-1 ring-rose-200">
                      <label className="block">
                        <span className="font-semibold text-rose-900">{isZh ? "智能体提示词 (Prompt)" : "AI Prompt Hint"}</span>
                        <textarea
                          rows={3}
                          value={selectedNode.data.spec.config?.promptHint ?? ""}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, promptHint: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-rose-200 bg-white p-2 text-xs"
                        />
                      </label>
                      <label className="block">
                        <span className="text-rose-900">{isZh ? "输出写入变量名" : "Output Variable"}</span>
                        <input
                          value={selectedNode.data.spec.config?.outputVarKey ?? "aiResult"}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, outputVarKey: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-rose-200 bg-white px-2 py-1 font-mono text-[11px]"
                        />
                      </label>
                    </div>
                  )}

                  {/* CONNECTOR Third-Party System Integration Config + Live HTTP Tester */}
                  {selectedNode.data.spec.type === "CONNECTOR" && (
                    <div className="space-y-2.5 rounded-xl bg-violet-50/70 p-3 ring-1 ring-violet-200">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="font-semibold text-violet-900">{isZh ? "第三方系统类型" : "Connector Type"}</span>
                          <select
                            value={selectedNode.data.spec.config?.connectorType ?? "REST_HTTP"}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: {
                                  ...s.config,
                                  connectorType: e.target.value as WorkflowNodeConfigDTO["connectorType"],
                                },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-1.5 py-1 text-[11px]"
                          >
                            <option value="REST_HTTP">HTTP / REST API</option>
                            <option value="ACTIVE_DIRECTORY">Active Directory / LDAP</option>
                            <option value="WEBHOOK_IM">企微 / 钉钉 / 飞书 Webhook</option>
                            <option value="ANSIBLE_RPA">Ansible / RPA 自动化</option>
                            <option value="CLOUD_API">云平台 API (ECS/K8s)</option>
                            <option value="CMDB_SYNC">平台内 CMDB 同步</option>
                          </select>
                        </label>
                        <label className="block">
                          <span className="font-semibold text-violet-900">HTTP Method</span>
                          <select
                            value={selectedNode.data.spec.config?.httpMethod ?? "POST"}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: {
                                  ...s.config,
                                  httpMethod: e.target.value as WorkflowNodeConfigDTO["httpMethod"],
                                },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-1.5 py-1 font-mono text-[11px]"
                          >
                            <option value="POST">POST</option>
                            <option value="GET">GET</option>
                            <option value="PUT">PUT</option>
                            <option value="PATCH">PATCH</option>
                            <option value="DELETE">DELETE</option>
                          </select>
                        </label>
                      </div>

                      <label className="block">
                        <span className="font-semibold text-violet-900">
                          {isZh ? "接口地址 URL（支持 {{变量}} 插值）" : "Endpoint URL ({{var}})"}
                        </span>
                        <input
                          value={selectedNode.data.spec.config?.webhookUrl ?? ""}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, webhookUrl: e.target.value },
                            }))
                          }
                          placeholder="https://api.thirdparty.com/v1/tickets/{{env}}"
                          className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-2 py-1 font-mono text-[11px]"
                        />
                      </label>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="font-semibold text-violet-900">{isZh ? "鉴权方式" : "Auth Type"}</span>
                          <select
                            value={selectedNode.data.spec.config?.authType ?? "NONE"}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, authType: e.target.value as WorkflowNodeConfigDTO["authType"] },
                              }))
                            }
                            className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-1.5 py-1 text-[11px]"
                          >
                            <option value="NONE">None</option>
                            <option value="BEARER">Bearer Token</option>
                            <option value="API_KEY">X-API-Key Header</option>
                            <option value="BASIC">Basic Auth</option>
                          </select>
                        </label>
                        {selectedNode.data.spec.config?.authType && selectedNode.data.spec.config.authType !== "NONE" && (
                          <label className="block">
                            <span className="font-semibold text-violet-900">{isZh ? "凭证 / Token" : "Token / Key"}</span>
                            <input
                              type="password"
                              value={selectedNode.data.spec.config?.authToken ?? ""}
                              onChange={(e) =>
                                updateSelectedNodeSpec((s) => ({
                                  ...s,
                                  config: { ...s.config, authToken: e.target.value },
                                }))
                              }
                              placeholder="sk-..."
                              className="mt-1 w-full rounded-lg border border-violet-200 bg-white px-2 py-1 font-mono text-[11px]"
                            />
                          </label>
                        )}
                      </div>

                      {/* Custom HTTP Headers Key-Value Editor */}
                      <div className="space-y-1.5">
                        <span className="font-semibold text-violet-900">{isZh ? "自定义 HTTP 请求头" : "HTTP Headers"}</span>
                        {Object.entries(selectedNode.data.spec.config?.httpHeaders ?? {}).map(([hk, hv]) => (
                          <div key={hk} className="flex items-center justify-between gap-1 rounded bg-white px-2 py-1 font-mono text-[10px] ring-1 ring-violet-100">
                            <span className="truncate">
                              <strong>{hk}</strong>: {hv}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const nextH = { ...(selectedNode.data.spec.config?.httpHeaders ?? {}) };
                                delete nextH[hk];
                                updateSelectedNodeSpec((s) => ({
                                  ...s,
                                  config: { ...s.config, httpHeaders: nextH },
                                }));
                              }}
                              className="text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                        <div className="flex gap-1">
                          <input
                            value={newHeaderKey}
                            onChange={(e) => setNewHeaderKey(e.target.value)}
                            placeholder="Header Key"
                            className="w-1/2 rounded border border-violet-200 bg-white px-1.5 py-1 font-mono text-[10px]"
                          />
                          <input
                            value={newHeaderVal}
                            onChange={(e) => setNewHeaderVal(e.target.value)}
                            placeholder="Value"
                            className="w-1/2 rounded border border-violet-200 bg-white px-1.5 py-1 font-mono text-[10px]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (!newHeaderKey.trim()) return;
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: {
                                  ...s.config,
                                  httpHeaders: { ...(s.config?.httpHeaders ?? {}), [newHeaderKey.trim()]: newHeaderVal },
                                },
                              }));
                              setNewHeaderKey("");
                              setNewHeaderVal("");
                            }}
                            className="rounded bg-violet-600 px-2 text-[10px] font-bold text-white cursor-pointer"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <label className="block">
                        <span className="font-semibold text-violet-900">
                          {isZh ? "请求体 JSON 模板（支持 {{变量}}）" : "JSON Body Template"}
                        </span>
                        <textarea
                          rows={3}
                          value={selectedNode.data.spec.config?.bodyTemplate ?? ""}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, bodyTemplate: e.target.value },
                            }))
                          }
                          placeholder='{"requestNo":"{{requestNo}}","priority":"{{priority}}"}'
                          className="mt-1 w-full rounded-lg border border-violet-200 bg-white p-2 font-mono text-[10px]"
                        />
                      </label>

                      <div className="grid grid-cols-3 gap-1.5">
                        <label className="block">
                          <span className="text-[10px] text-violet-900">{isZh ? "超时(秒)" : "Timeout(s)"}</span>
                          <input
                            type="number"
                            min={1}
                            max={15}
                            value={selectedNode.data.spec.config?.timeoutSeconds ?? 8}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, timeoutSeconds: Number(e.target.value) },
                              }))
                            }
                            className="mt-0.5 w-full rounded border border-violet-200 bg-white px-1.5 py-1 font-mono text-[11px]"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[10px] text-violet-900">{isZh ? "重试次数" : "Retries"}</span>
                          <input
                            type="number"
                            min={0}
                            max={3}
                            value={selectedNode.data.spec.config?.retryCount ?? 1}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, retryCount: Number(e.target.value) },
                              }))
                            }
                            className="mt-0.5 w-full rounded border border-violet-200 bg-white px-1.5 py-1 font-mono text-[11px]"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[10px] text-violet-900">{isZh ? "结果变量" : "Output Var"}</span>
                          <input
                            value={selectedNode.data.spec.config?.outputVarKey ?? ""}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, outputVarKey: e.target.value },
                              }))
                            }
                            placeholder="restResult"
                            className="mt-0.5 w-full rounded border border-violet-200 bg-white px-1.5 py-1 font-mono text-[11px]"
                          />
                        </label>
                      </div>

                      <div className="space-y-1">
                        <label className="flex items-center gap-2 text-violet-900 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedNode.data.spec.config?.liveHttp)}
                            onChange={(e) =>
                              updateSelectedNodeSpec((s) => ({
                                ...s,
                                config: { ...s.config, liveHttp: e.target.checked },
                              }))
                            }
                          />
                          <span className="font-semibold">
                            {isZh ? "启用真实 HTTP 外呼第三方系统（不勾选为离线演练）" : "Enable Live Outbound HTTP Call"}
                          </span>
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
                      </div>

                      <label className="block">
                        <span className="font-semibold text-violet-900">
                          {isZh ? "级联触发其他子流程 (可选)" : "Cascade Sub-Workflow"}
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

                      <label className="block">
                        <span className="inline-flex items-center gap-1 font-semibold text-violet-900">
                          <Code2 className="h-3.5 w-3.5" />
                          <span>Goja JS 响应转换脚本 (≤200ms 熔断)</span>
                        </span>
                        <textarea
                          rows={3}
                          value={selectedNode.data.spec.config?.gojaScript ?? ""}
                          onChange={(e) =>
                            updateSelectedNodeSpec((s) => ({
                              ...s,
                              config: { ...s.config, gojaScript: e.target.value },
                            }))
                          }
                          className="mt-1 w-full rounded-lg border border-violet-200 bg-white p-2 font-mono text-[10px]"
                        />
                      </label>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={connectorTesting}
                          onClick={() => void handleTestConnector(selectedNode.data.spec.config ?? {})}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <Send className="h-3 w-3" />
                          <span>{connectorTesting ? (isZh ? "调用中..." : "Calling...") : (isZh ? "测试第三方接口" : "Test Connector")}</span>
                        </button>
                        <button
                          type="button"
                          disabled={sandboxRunning}
                          onClick={() =>
                            void handleRunSandboxTest(selectedNode.data.spec.config?.gojaScript || "return input;")
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-700 cursor-pointer"
                        >
                          <Play className="h-3 w-3" />
                          <span>{isZh ? "试运行 Goja" : "Test Goja"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={sandboxRunning}
                          onClick={() => void handleRunSandboxTest("while(true) {}")}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 cursor-pointer"
                        >
                          <Zap className="h-3 w-3" />
                          <span>{isZh ? "200ms 熔断" : "200ms Breaker"}</span>
                        </button>
                      </div>

                      {connectorResult && (
                        <div
                          className={`rounded-lg p-2.5 font-mono text-[10px] space-y-1 ${
                            connectorResult.errorMsg || connectorResult.statusCode >= 400
                              ? "bg-rose-100 text-rose-900"
                              : "bg-emerald-100 text-emerald-900"
                          }`}
                        >
                          <div className="font-bold">
                            {connectorResult.liveExecuted ? "LIVE HTTP" : "DRY-RUN"} {connectorResult.httpMethod} · HTTP {connectorResult.statusCode} ({connectorResult.elapsedMs}ms)
                          </div>
                          <div className="truncate text-[9px] opacity-80">{connectorResult.resolvedUrl}</div>
                          <pre className="max-h-36 overflow-y-auto whitespace-pre-wrap break-all">
                            {connectorResult.errorMsg ||
                              JSON.stringify(connectorResult.transformedPayload ?? connectorResult.rawResponse, null, 2)}
                          </pre>
                        </div>
                      )}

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

              {/* MODE 3: EDGE PROPERTIES & VISUAL CONDITION BUILDER */}
              {selectedEdge && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900">{isZh ? "连线路由条件 (Edge)" : "Edge Condition"}</div>
                      <code className="font-mono text-[10px] text-slate-400">
                        {selectedEdge.source} → {selectedEdge.target}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteEdge(selectedEdge.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{isZh ? "删除连线" : "Delete"}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-slate-500">{isZh ? "分支标签 (中文)" : "Edge Label (ZH)"}</span>
                      <input
                        value={
                          ((selectedEdge.data as { label?: { "zh-CN": string; "en-US": string } } | undefined)?.label?.[
                            "zh-CN"
                          ]) ?? ""
                        }
                        onChange={(e) =>
                          updateSelectedEdgeData((cur) => ({
                            ...cur,
                            label: { ...cur.label, "zh-CN": e.target.value },
                          }))
                        }
                        placeholder={isZh ? "如：P1/生产环境" : "e.g. Production"}
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                      />
                    </label>
                    <label className="block">
                      <span className="text-slate-500">{isZh ? "分支标签 (EN)" : "Edge Label (EN)"}</span>
                      <input
                        value={
                          ((selectedEdge.data as { label?: { "zh-CN": string; "en-US": string } } | undefined)?.label?.[
                            "en-US"
                          ]) ?? ""
                        }
                        onChange={(e) =>
                          updateSelectedEdgeData((cur) => ({
                            ...cur,
                            label: { ...cur.label, "en-US": e.target.value },
                          }))
                        }
                        placeholder="e.g. P1 / PROD"
                        className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs"
                      />
                    </label>
                  </div>

                  {/* Visual Condition Builder */}
                  <div className="rounded-xl bg-amber-50/70 p-3 ring-1 ring-amber-200 space-y-2.5">
                    <div className="font-semibold text-amber-900">
                      {isZh ? "可视化条件构造器 (Visual Builder)" : "Visual Condition Builder"}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      <select
                        value={condVar}
                        onChange={(e) => setCondVar(e.target.value)}
                        className="rounded-lg border border-amber-200 bg-white px-1.5 py-1 font-mono text-[11px]"
                      >
                        {availableConditionVars.map((vn) => (
                          <option key={vn} value={vn}>
                            {vn}
                          </option>
                        ))}
                      </select>
                      <select
                        value={condOp}
                        onChange={(e) => setCondOp(e.target.value)}
                        className="rounded-lg border border-amber-200 bg-white px-1.5 py-1 font-mono text-[11px]"
                      >
                        <option value="==">== 等于</option>
                        <option value="!=">!= 不等于</option>
                        <option value=">">&gt; 大于</option>
                        <option value=">=">&gt;= 大于等于</option>
                        <option value="<">&lt; 小于</option>
                        <option value="<=">&lt;= 小于等于</option>
                        <option value="contains">contains 包含</option>
                      </select>
                      <input
                        value={condVal}
                        onChange={(e) => setCondVal(e.target.value)}
                        placeholder="P1 / PROD"
                        className="rounded-lg border border-amber-200 bg-white px-2 py-1 font-mono text-[11px]"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => applyConditionBuilder("replace")}
                        className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 cursor-pointer"
                      >
                        {isZh ? "设为条件" : "Set"}
                      </button>
                      <button
                        type="button"
                        onClick={() => applyConditionBuilder("and")}
                        className="rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-300 hover:bg-amber-100 cursor-pointer"
                      >
                        + AND (&&)
                      </button>
                      <button
                        type="button"
                        onClick={() => applyConditionBuilder("or")}
                        className="rounded-lg bg-white px-2 py-1 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-300 hover:bg-amber-100 cursor-pointer"
                      >
                        + OR (||)
                      </button>
                    </div>

                    <label className="block pt-1">
                      <span className="font-semibold text-amber-900">expr-lang 路由条件表达式</span>
                      <textarea
                        rows={2}
                        value={String((selectedEdge.data as { conditionExpr?: string } | undefined)?.conditionExpr ?? "")}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateSelectedEdgeData((cur) => ({ ...cur, conditionExpr: val }));
                        }}
                        placeholder='priority == "P1" || env == "PROD"'
                        className="mt-1 w-full rounded-lg border border-amber-200 bg-white p-2 font-mono text-[11px]"
                      />
                    </label>

                    <label className="flex items-center gap-2 text-amber-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean((selectedEdge.data as { isDefault?: boolean } | undefined)?.isDefault)}
                        onChange={(e) =>
                          updateSelectedEdgeData((cur) => ({ ...cur, isDefault: e.target.checked }))
                        }
                      />
                      <span>{isZh ? "设为默认兜底分支 (isDefault，其他条件均不满足时走此分支)" : "Default Fallback Branch"}</span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
