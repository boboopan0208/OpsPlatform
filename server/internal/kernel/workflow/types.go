package workflow

import (
	"errors"
	"time"

	"ops-platform/server/internal/kernel/metadata"
)

// Standard 7+2 DAG node types matching schemas/v1/workflow-dag.schema.json.
const (
	NodeStart         = "START"
	NodeEnd           = "END"
	NodeApproval      = "APPROVAL"
	NodeCondition     = "CONDITION"
	NodeParallelSplit = "PARALLEL_SPLIT"
	NodeParallelJoin  = "PARALLEL_JOIN"
	NodeSubTask       = "SUB_TASK"
	NodeConnector     = "CONNECTOR"
	NodeAIAgent       = "AI_AGENT"
)

// Approval modes & Chinese approval actions.
const (
	ApprovalAnyOne     = "ANY_ONE"
	ApprovalAll        = "ALL"
	ApprovalPercentage = "PERCENTAGE"
)

const (
	ActionApprove   = "APPROVE"
	ActionReject    = "REJECT"
	ActionReturn    = "RETURN"
	ActionAddBefore = "ADD_BEFORE"
	ActionAddAfter  = "ADD_AFTER"
	ActionDelegate  = "DELEGATE"
)

// Instance, Token & Task lifecycle states.
const (
	InstanceRunning   = "RUNNING"
	InstanceCompleted = "COMPLETED"
	InstanceRejected  = "REJECTED"
	InstanceCancelled = "CANCELLED"

	TokenActive          = "ACTIVE"
	TokenWaiting         = "WAITING"
	TokenWaitingCallback = "WAITING_CALLBACK"
	TokenCompleted       = "COMPLETED"
	TokenCancelled       = "CANCELLED"

	TaskPending        = "PENDING"
	TaskWaitingPreSign = "WAITING_PRE_SIGN"
	TaskCompleted      = "COMPLETED"
	TaskCancelled      = "CANCELLED"
)

var (
	ErrInvalidDAG       = errors.New("invalid workflow DAG definition")
	ErrTaskNotPending   = errors.New("workflow task is not pending")
	ErrInvalidReturn    = errors.New("target node has not been visited or cannot be returned to")
	ErrSandboxTimeout   = errors.New("goja transform sandbox exceeded 200ms circuit breaker")
	ErrCallbackNotFound = errors.New("no waiting connector token found for callback")
)

// NodeConfig carries node-type-specific execution parameters (approvals, conditions, third-party HTTP connectors, AI).
type NodeConfig struct {
	Description            string            `json:"description,omitempty"`
	EntryConditionExpr     string            `json:"entryConditionExpr,omitempty"` // Optional expr guard; false skips node
	ApprovalMode           string            `json:"approvalMode,omitempty"`       // ANY_ONE | ALL | PERCENTAGE
	QuorumPercent          int               `json:"quorumPercent,omitempty"`
	TopologyOwnerTraversal bool              `json:"topologyOwnerTraversal,omitempty"`
	AssigneeUserIDs        []int64           `json:"assigneeUserIds,omitempty"`
	TimeoutAction          string            `json:"timeoutAction,omitempty"` // REMIND | ESCALATE_TO_ADMIN | AUTO_APPROVE
	SubTaskTitles          []string          `json:"subTaskTitles,omitempty"`
	Expr                   string            `json:"expr,omitempty"`
	ConnectorType          string            `json:"connectorType,omitempty"` // REST_HTTP | WEBHOOK | ACTIVE_DIRECTORY | IM_NOTIFY | ANSIBLE_RPA | CLOUD_API
	HTTPMethod             string            `json:"httpMethod,omitempty"`    // GET | POST | PUT | PATCH | DELETE
	WebhookURL             string            `json:"webhookUrl,omitempty"`
	HTTPHeaders            map[string]string `json:"httpHeaders,omitempty"`
	AuthType               string            `json:"authType,omitempty"` // NONE | BEARER | API_KEY | BASIC
	AuthToken              string            `json:"authToken,omitempty"`
	BodyTemplate           string            `json:"bodyTemplate,omitempty"`
	LiveHTTP               bool              `json:"liveHttp,omitempty"`
	TimeoutSeconds         int               `json:"timeoutSeconds,omitempty"`
	RetryCount             int               `json:"retryCount,omitempty"`
	AsyncCallback          bool              `json:"asyncCallback,omitempty"`
	GojaScript             string            `json:"gojaScript,omitempty"`
	GojaTransformTimeoutMs int               `json:"gojaTransformTimeoutMs,omitempty"`
	TriggerWorkflowKey     string            `json:"triggerWorkflowKey,omitempty"`
	PromptHint             string            `json:"promptHint,omitempty"`
	OutputVarKey           string            `json:"outputVarKey,omitempty"`
	DueWorkMinutes         int64             `json:"dueWorkMinutes,omitempty"`
}

// VariableSpec declares a typed process-level input/output variable (BMC Innovation Studio style).
type VariableSpec struct {
	Name         string `json:"name"`
	Type         string `json:"type"`      // Text | Number | Boolean | Object | CI
	Direction    string `json:"direction"` // INPUT | OUTPUT | LOCAL
	DefaultValue any    `json:"defaultValue,omitempty"`
	Description  string `json:"description,omitempty"`
}

// NodeSpec defines one executable node in the workflow DAG.
type NodeSpec struct {
	ID     string            `json:"id"`
	Type   string            `json:"type"`
	Label  metadata.I18nText `json:"label"`
	Config NodeConfig        `json:"config,omitempty"`
}

// EdgeSpec connects two nodes; ConditionExpr is evaluated on outgoing edges of CONDITION nodes.
type EdgeSpec struct {
	ID            string            `json:"id"`
	Source        string            `json:"source"`
	Target        string            `json:"target"`
	Label         metadata.I18nText `json:"label,omitempty"`
	ConditionExpr string            `json:"conditionExpr,omitempty"`
	IsDefault     bool              `json:"isDefault,omitempty"`
}

// DAGDefinition holds the pure execution topology (decoupled from UI coordinates).
type DAGDefinition struct {
	RunAs     string         `json:"runAs,omitempty"` // INITIATOR | ADMINISTRATOR | SYSTEM
	Variables []VariableSpec `json:"variables,omitempty"`
	Nodes     []NodeSpec     `json:"nodes"`
	Edges     []EdgeSpec     `json:"edges"`
}

// NodePosition stores visual x/y canvas coordinates for React Flow.
type NodePosition struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// UILayout stores visual designer coordinates decoupled from execution semantics.
type UILayout struct {
	Direction string                  `json:"direction"` // LR | TB
	Positions map[string]NodePosition `json:"positions"`
}

// DefinitionRecord mirrors wf_definition (immutable versioned snapshot).
type DefinitionRecord struct {
	ID           int64             `json:"id,string"`
	TenantID     int64             `json:"tenantId"`
	DefKey       string            `json:"defKey"`
	Version      int               `json:"version"`
	Name         metadata.I18nText `json:"name"`
	Description  metadata.I18nText `json:"description"`
	BundleID     string            `json:"bundleId"`
	DAG          DAGDefinition     `json:"dag"`
	UILayout     UILayout          `json:"uiLayout"`
	Status       string            `json:"status"` // ACTIVE | SUPERSEDED
	IsImmutable  bool              `json:"isImmutable"`
	CreatedBy    string            `json:"createdBy"`
	CreatedAtUTC time.Time         `json:"createdAtUtc"`
}

// InstanceRecord mirrors wf_instance.
type InstanceRecord struct {
	ID              int64          `json:"id,string"`
	TenantID        int64          `json:"tenantId"`
	InstanceNo      string         `json:"instanceNo"`
	DefinitionID    int64          `json:"definitionId,string"`
	DefKey          string         `json:"defKey"`
	DefVersion      int            `json:"defVersion"`
	EntityRef       string         `json:"entityRef"`
	RecordID        int64          `json:"recordId,string"`
	Title           string         `json:"title"`
	State           string         `json:"state"`
	Context         map[string]any `json:"context"`
	InitiatorUserID int64          `json:"initiatorUserId"`
	InitiatorName   string         `json:"initiatorName"`
	StartedAtUTC    time.Time      `json:"startedAtUtc"`
	CompletedAtUTC  *time.Time     `json:"completedAtUtc,omitempty"`
	UpdatedAtUTC    time.Time      `json:"updatedAtUtc"`
}

// TokenRecord mirrors wf_token with optimistic row_version concurrency guard.
type TokenRecord struct {
	ID           int64          `json:"id,string"`
	InstanceID   int64          `json:"instanceId,string"`
	NodeID       string         `json:"nodeId"`
	Status       string         `json:"status"`
	RowVersion   int64          `json:"rowVersion"`
	BranchKey    string         `json:"branchKey"`
	Payload      map[string]any `json:"payload"`
	UpdatedAtUTC time.Time      `json:"updatedAtUtc"`
}

// UserTaskRecord mirrors wf_user_task (approvals + sub-tasks + Chinese pre/post add-sign).
type UserTaskRecord struct {
	ID             int64      `json:"id,string"`
	InstanceID     int64      `json:"instanceId,string"`
	TokenID        int64      `json:"tokenId,string"`
	NodeID         string     `json:"nodeId"`
	NodeType       string     `json:"nodeType"`
	Title          string     `json:"title"`
	AssigneeUserID int64      `json:"assigneeUserId"`
	AssigneeName   string     `json:"assigneeName"`
	ApprovalMode   string     `json:"approvalMode"`
	QuorumPercent  int        `json:"quorumPercent"`
	Status         string     `json:"status"`
	Decision       string     `json:"decision"`
	Comment        string     `json:"comment"`
	ParentTaskID   int64      `json:"parentTaskId,string"`
	DueAtUTC       *time.Time `json:"dueAtUtc,omitempty"`
	CreatedAtUTC   time.Time  `json:"createdAtUtc"`
	CompletedAtUTC *time.Time `json:"completedAtUtc,omitempty"`
}

// StepLogRecord mirrors wf_step_log.
type StepLogRecord struct {
	ID           int64          `json:"id,string"`
	InstanceID   int64          `json:"instanceId,string"`
	NodeID       string         `json:"nodeId"`
	NodeType     string         `json:"nodeType"`
	Action       string         `json:"action"`
	ActorName    string         `json:"actorName"`
	Detail       map[string]any `json:"detail"`
	DurationMS   int64          `json:"durationMs"`
	CreatedAtUTC time.Time      `json:"createdAtUtc"`
}

// InstanceDetail aggregates live instance, immutable definition snapshot, tokens, tasks, and step logs.
type InstanceDetail struct {
	Instance       InstanceRecord   `json:"instance"`
	Definition     DefinitionRecord `json:"definition"`
	Tokens         []TokenRecord    `json:"tokens"`
	Tasks          []UserTaskRecord `json:"tasks"`
	StepLogs       []StepLogRecord  `json:"stepLogs"`
	VisitedNodeIDs []string         `json:"visitedNodeIds"`
}

// SandboxResult captures the outcome of a 200ms-bounded dop251/goja payload transform.
type SandboxResult struct {
	Output    any    `json:"output"`
	ElapsedMS int64  `json:"elapsedMs"`
	TimedOut  bool   `json:"timedOut"`
	ErrorMsg  string `json:"errorMsg,omitempty"`
}
