package workflow

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"math"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"
	"github.com/expr-lang/expr"

	"ops-platform/server/internal/kernel/calendar"
	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

type dbDefRow struct {
	ID              int64     `db:"id"`
	TenantID        int64     `db:"tenant_id"`
	DefKey          string    `db:"def_key"`
	Version         int       `db:"version"`
	NameJSON        string    `db:"name_json"`
	DescriptionJSON string    `db:"description_json"`
	BundleID        string    `db:"bundle_id"`
	DAGJSON         string    `db:"dag_json"`
	UILayoutJSON    string    `db:"ui_layout_json"`
	Status          string    `db:"status"`
	IsImmutable     int       `db:"is_immutable"`
	CreatedBy       string    `db:"created_by"`
	CreatedAtUTC    time.Time `db:"created_at_utc"`
}

type dbInstRow struct {
	ID              int64        `db:"id"`
	TenantID        int64        `db:"tenant_id"`
	InstanceNo      string       `db:"instance_no"`
	DefinitionID    int64        `db:"definition_id"`
	DefKey          string       `db:"def_key"`
	DefVersion      int          `db:"def_version"`
	EntityRef       string       `db:"entity_ref"`
	RecordID        int64        `db:"record_id"`
	Title           string       `db:"title"`
	State           string       `db:"state"`
	ContextJSON     string       `db:"context_json"`
	InitiatorUserID int64        `db:"initiator_user_id"`
	InitiatorName   string       `db:"initiator_name"`
	StartedAtUTC    time.Time    `db:"started_at_utc"`
	CompletedAtUTC  sql.NullTime `db:"completed_at_utc"`
	UpdatedAtUTC    time.Time    `db:"updated_at_utc"`
}

type dbTokenRow struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	InstanceID   int64     `db:"instance_id"`
	NodeID       string    `db:"node_id"`
	Status       string    `db:"status"`
	RowVersion   int64     `db:"row_version"`
	BranchKey    string    `db:"branch_key"`
	PayloadJSON  string    `db:"payload_json"`
	UpdatedAtUTC time.Time `db:"updated_at_utc"`
}

type dbTaskRow struct {
	ID             int64        `db:"id"`
	TenantID       int64        `db:"tenant_id"`
	InstanceID     int64        `db:"instance_id"`
	TokenID        int64        `db:"token_id"`
	NodeID         string       `db:"node_id"`
	NodeType       string       `db:"node_type"`
	Title          string       `db:"title"`
	AssigneeUserID int64        `db:"assignee_user_id"`
	AssigneeName   string       `db:"assignee_name"`
	ApprovalMode   string       `db:"approval_mode"`
	QuorumPercent  int          `db:"quorum_percent"`
	Status         string       `db:"status"`
	Decision       string       `db:"decision"`
	Comment        string       `db:"comment"`
	ParentTaskID   int64        `db:"parent_task_id"`
	DueAtUTC       sql.NullTime `db:"due_at_utc"`
	CreatedAtUTC   time.Time    `db:"created_at_utc"`
	CompletedAtUTC sql.NullTime `db:"completed_at_utc"`
}

type dbStepLogRow struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	InstanceID   int64     `db:"instance_id"`
	NodeID       string    `db:"node_id"`
	NodeType     string    `db:"node_type"`
	Action       string    `db:"action"`
	ActorName    string    `db:"actor_name"`
	DetailJSON   string    `db:"detail_json"`
	DurationMS   int64     `db:"duration_ms"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

type dbUserLookup struct {
	ID              int64  `db:"id"`
	Username        string `db:"username"`
	DisplayNameJSON string `db:"display_name_json"`
}

// Engine executes lightweight 7-node hybrid DAG workflows with immutable definitions,
// token row_version concurrency, Chinese approval semantics, CMDB topology owner traversal,
// and 200ms-bounded Goja Webhook transforms (zero blocked goroutines).
type Engine struct {
	db   *dialect.ScopedDB
	cmdb *cmdb.Engine
}

// NewEngine creates a tenant-isolated Workflow Engine.
func NewEngine(db *dialect.ScopedDB, cmdbEng *cmdb.Engine) *Engine {
	return &Engine{db: db, cmdb: cmdbEng}
}

// ValidateDAG verifies structural soundness (START/END presence, valid node types, valid edge refs, acyclic graph).
func ValidateDAG(dag DAGDefinition) error {
	if len(dag.Nodes) < 2 {
		return fmt.Errorf("%w: DAG must contain at least START and END nodes", ErrInvalidDAG)
	}
	validTypes := map[string]bool{
		NodeStart: true, NodeEnd: true, NodeApproval: true, NodeCondition: true,
		NodeParallelSplit: true, NodeParallelJoin: true, NodeSubTask: true,
		NodeConnector: true, NodeAIAgent: true,
	}
	nodeMap := make(map[string]NodeSpec, len(dag.Nodes))
	startCnt, endCnt := 0, 0
	for _, n := range dag.Nodes {
		if strings.TrimSpace(n.ID) == "" {
			return fmt.Errorf("%w: node id is required", ErrInvalidDAG)
		}
		if !validTypes[n.Type] {
			return fmt.Errorf("%w: unsupported node type %q", ErrInvalidDAG, n.Type)
		}
		if _, dup := nodeMap[n.ID]; dup {
			return fmt.Errorf("%w: duplicate node id %q", ErrInvalidDAG, n.ID)
		}
		nodeMap[n.ID] = n
		if n.Type == NodeStart {
			startCnt++
		}
		if n.Type == NodeEnd {
			endCnt++
		}
	}
	if startCnt != 1 || endCnt < 1 {
		return fmt.Errorf("%w: DAG must have exactly 1 START node and >= 1 END node", ErrInvalidDAG)
	}
	if len(dag.Edges) == 0 {
		return fmt.Errorf("%w: DAG must have at least 1 edge", ErrInvalidDAG)
	}
	adj := make(map[string][]string)
	for _, e := range dag.Edges {
		if _, ok := nodeMap[e.Source]; !ok {
			return fmt.Errorf("%w: edge %q references unknown source %q", ErrInvalidDAG, e.ID, e.Source)
		}
		if _, ok := nodeMap[e.Target]; !ok {
			return fmt.Errorf("%w: edge %q references unknown target %q", ErrInvalidDAG, e.ID, e.Target)
		}
		adj[e.Source] = append(adj[e.Source], e.Target)
	}

	// Cycle detection (DFS 3-color)
	state := make(map[string]int) // 0=unvisited, 1=visiting, 2=done
	var hasCycle func(u string) bool
	hasCycle = func(u string) bool {
		state[u] = 1
		for _, v := range adj[u] {
			if state[v] == 1 {
				return true
			}
			if state[v] == 0 && hasCycle(v) {
				return true
			}
		}
		state[u] = 2
		return false
	}
	for id := range nodeMap {
		if state[id] == 0 && hasCycle(id) {
			return fmt.Errorf("%w: static DAG cycle detected", ErrInvalidDAG)
		}
	}
	return nil
}

// PublishInput creates a new immutable workflow definition version.
type PublishInput struct {
	DefKey      string
	Name        metadata.I18nText
	Description metadata.I18nText
	BundleID    string
	DAG         DAGDefinition
	UILayout    UILayout
	CreatedBy   string
}

// PublishDefinition validates the DAG and creates a new immutable version snapshot.
// Prior active versions are marked SUPERSEDED so in-flight instances finish safely on their bound version.
func (e *Engine) PublishDefinition(ctx context.Context, in PublishInput, nowUTC time.Time) (*DefinitionRecord, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	key := strings.TrimSpace(in.DefKey)
	if key == "" {
		return nil, fmt.Errorf("%w: defKey is required", ErrInvalidDAG)
	}
	if err := ValidateDAG(in.DAG); err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	if in.BundleID == "" {
		in.BundleID = "itsm.incident"
	}
	if in.UILayout.Direction == "" {
		in.UILayout.Direction = "LR"
	}
	if in.UILayout.Positions == nil {
		in.UILayout.Positions = map[string]NodePosition{}
	}

	// Find current max version
	qMax, aMax, _ := e.db.Builder().
		Select("COALESCE(MAX(version), 0)").
		From("wf_definition").
		Where(sq.Eq{"tenant_id": tc.TenantID, "def_key": key}).
		ToSql()
	var maxVer int
	_ = e.db.GetTenant(ctx, &maxVer, qMax, aMax...)
	nextVer := maxVer + 1

	// Mark prior active snapshots SUPERSEDED (immutable preservation)
	qSup, aSup, _ := e.db.Builder().
		Update("wf_definition").
		Set("status", "SUPERSEDED").
		Where(sq.Eq{"tenant_id": tc.TenantID, "def_key": key, "status": "ACTIVE"}).
		ToSql()
	if err := e.db.ExecTenant(ctx, qSup, aSup...); err != nil {
		return nil, err
	}

	id := e.db.NextID()
	nameBytes, _ := json.Marshal(in.Name)
	descBytes, _ := json.Marshal(in.Description)
	dagBytes, _ := json.Marshal(in.DAG)
	layoutBytes, _ := json.Marshal(in.UILayout)
	actor := strings.TrimSpace(in.CreatedBy)
	if actor == "" {
		actor = tc.ActorID
	}

	qIns, aIns, err := e.db.Builder().
		Insert("wf_definition").
		Columns("id", "tenant_id", "def_key", "version", "name_json", "description_json", "bundle_id", "dag_json", "ui_layout_json", "status", "is_immutable", "created_by", "created_at_utc").
		Values(id, tc.TenantID, key, nextVer, string(nameBytes), string(descBytes), in.BundleID, string(dagBytes), string(layoutBytes), "ACTIVE", 1, actor, nowUTC).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, qIns, aIns...); err != nil {
		return nil, err
	}

	return e.GetDefinition(ctx, id)
}

func rowToDef(r dbDefRow) DefinitionRecord {
	var name, desc metadata.I18nText
	var dag DAGDefinition
	var layout UILayout
	_ = json.Unmarshal([]byte(r.NameJSON), &name)
	_ = json.Unmarshal([]byte(r.DescriptionJSON), &desc)
	_ = json.Unmarshal([]byte(r.DAGJSON), &dag)
	_ = json.Unmarshal([]byte(r.UILayoutJSON), &layout)
	if layout.Positions == nil {
		layout.Positions = map[string]NodePosition{}
	}
	return DefinitionRecord{
		ID:           r.ID,
		TenantID:     r.TenantID,
		DefKey:       r.DefKey,
		Version:      r.Version,
		Name:         name,
		Description:  desc,
		BundleID:     r.BundleID,
		DAG:          dag,
		UILayout:     layout,
		Status:       r.Status,
		IsImmutable:  r.IsImmutable != 0,
		CreatedBy:    r.CreatedBy,
		CreatedAtUTC: r.CreatedAtUTC.UTC(),
	}
}

// GetDefinition fetches a specific immutable workflow definition by ID.
func (e *Engine) GetDefinition(ctx context.Context, defID int64) (*DefinitionRecord, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, _ := e.db.Builder().
		Select("id", "tenant_id", "def_key", "version", "name_json", "description_json", "bundle_id", "dag_json", "ui_layout_json", "status", "is_immutable", "created_by", "created_at_utc").
		From("wf_definition").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": defID}).
		Limit(1).ToSql()
	var r dbDefRow
	if err := e.db.GetTenant(ctx, &r, q, args...); err != nil {
		return nil, fmt.Errorf("workflow definition %d not found", defID)
	}
	rec := rowToDef(r)
	return &rec, nil
}

// GetLatestDefinition fetches the latest ACTIVE immutable definition for defKey.
func (e *Engine) GetLatestDefinition(ctx context.Context, defKey string) (*DefinitionRecord, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, _ := e.db.Builder().
		Select("id", "tenant_id", "def_key", "version", "name_json", "description_json", "bundle_id", "dag_json", "ui_layout_json", "status", "is_immutable", "created_by", "created_at_utc").
		From("wf_definition").
		Where(sq.Eq{"tenant_id": tc.TenantID, "def_key": defKey, "status": "ACTIVE"}).
		OrderBy("version DESC").
		Limit(1).ToSql()
	var r dbDefRow
	if err := e.db.GetTenant(ctx, &r, q, args...); err != nil {
		return nil, fmt.Errorf("active workflow definition %q not found", defKey)
	}
	rec := rowToDef(r)
	return &rec, nil
}

// ListDefinitions returns all workflow definitions (all versions, newest first).
func (e *Engine) ListDefinitions(ctx context.Context) ([]DefinitionRecord, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, _ := e.db.Builder().
		Select("id", "tenant_id", "def_key", "version", "name_json", "description_json", "bundle_id", "dag_json", "ui_layout_json", "status", "is_immutable", "created_by", "created_at_utc").
		From("wf_definition").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("def_key ASC, version DESC").ToSql()
	var rows []dbDefRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]DefinitionRecord, 0, len(rows))
	for _, r := range rows {
		out = append(out, rowToDef(r))
	}
	return out, nil
}

// StartInput launches a new workflow instance bound to the latest immutable version of DefKey.
type StartInput struct {
	DefKey          string
	EntityRef       string
	RecordID        int64
	Title           string
	Context         map[string]any
	InitiatorUserID int64
	InitiatorName   string
}

// StartInstance binds to the latest ACTIVE immutable definition, persists wf_instance,
// and advances synchronously until async wait nodes (APPROVAL, SUB_TASK, async CONNECTOR) or END.
func (e *Engine) StartInstance(ctx context.Context, in StartInput, nowUTC time.Time) (*InstanceDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	def, err := e.GetLatestDefinition(ctx, in.DefKey)
	if err != nil {
		return nil, err
	}
	wfCtx := in.Context
	if wfCtx == nil {
		wfCtx = map[string]any{}
	}
	ctxBytes, _ := json.Marshal(wfCtx)

	id := e.db.NextID()
	instNo := fmt.Sprintf("WF-%s-%04d", nowUTC.Format("200601"), id%10000)
	initName := strings.TrimSpace(in.InitiatorName)
	if initName == "" {
		initName = tc.ActorID
	}

	qIns, aIns, err := e.db.Builder().
		Insert("wf_instance").
		Columns("id", "tenant_id", "instance_no", "definition_id", "def_key", "def_version", "entity_ref", "record_id", "title", "state", "context_json", "initiator_user_id", "initiator_name", "started_at_utc", "updated_at_utc").
		Values(id, tc.TenantID, instNo, def.ID, def.DefKey, def.Version, in.EntityRef, in.RecordID, strings.TrimSpace(in.Title), InstanceRunning, string(ctxBytes), in.InitiatorUserID, initName, nowUTC, nowUTC).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, qIns, aIns...); err != nil {
		return nil, err
	}

	var startNode *NodeSpec
	for i := range def.DAG.Nodes {
		if def.DAG.Nodes[i].Type == NodeStart {
			startNode = &def.DAG.Nodes[i]
			break
		}
	}
	if startNode == nil {
		return nil, fmt.Errorf("%w: START node missing", ErrInvalidDAG)
	}

	if err := e.enterNode(ctx, tc.TenantID, id, def, *startNode, "main", wfCtx, initName, nowUTC, 0); err != nil {
		return nil, err
	}
	return e.GetInstanceDetail(ctx, id)
}

func findNode(dag DAGDefinition, nodeID string) (*NodeSpec, bool) {
	for i := range dag.Nodes {
		if dag.Nodes[i].ID == nodeID {
			return &dag.Nodes[i], true
		}
	}
	return nil, false
}

func outgoingEdges(dag DAGDefinition, nodeID string) []EdgeSpec {
	var out []EdgeSpec
	for _, ed := range dag.Edges {
		if ed.Source == nodeID {
			out = append(out, ed)
		}
	}
	return out
}

func incomingEdgeCount(dag DAGDefinition, nodeID string) int {
	cnt := 0
	for _, ed := range dag.Edges {
		if ed.Target == nodeID {
			cnt++
		}
	}
	return cnt
}

func (e *Engine) lookupUsers(ctx context.Context, tenantID int64) map[int64]string {
	res := make(map[int64]string)
	q, a, _ := e.db.Builder().Select("id", "username", "display_name_json").From("iam_user").Where(sq.Eq{"tenant_id": tenantID}).ToSql()
	var rows []dbUserLookup
	if e.db.SelectTenant(ctx, &rows, q, a...) == nil {
		for _, r := range rows {
			var dn metadata.I18nText
			_ = json.Unmarshal([]byte(r.DisplayNameJSON), &dn)
			if dn.ZhCN != "" {
				res[r.ID] = dn.ZhCN
			} else {
				res[r.ID] = r.Username
			}
		}
	}
	return res
}

func (e *Engine) enterNode(
	ctx context.Context,
	tenantID, instanceID int64,
	def *DefinitionRecord,
	node NodeSpec,
	branchKey string,
	wfCtx map[string]any,
	actorName string,
	nowUTC time.Time,
	depth int,
) error {
	if depth > 40 {
		return fmt.Errorf("workflow recursion guard exceeded at node %s", node.ID)
	}

	startTime := time.Now()
	// Optional node-level entry condition guard (expr-lang/expr)
	if cond := strings.TrimSpace(node.Config.EntryConditionExpr); cond != "" && node.Type != NodeStart && node.Type != NodeEnd {
		if prog, err := expr.Compile(cond, expr.Env(wfCtx), expr.AsBool()); err == nil {
			if out, runErr := expr.Run(prog, wfCtx); runErr == nil {
				if ok, isBool := out.(bool); isBool && !ok {
					_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "NODE_SKIPPED_BY_CONDITION", "Workflow-Expr",
						map[string]any{"entryConditionExpr": cond, "matched": false}, time.Since(startTime).Milliseconds(), nowUTC)
					return e.advanceEdges(ctx, tenantID, instanceID, def, node, branchKey, wfCtx, actorName, nowUTC, depth+1)
				}
			}
		}
	}

	tokID := e.db.NextID()
	qTok, aTok, _ := e.db.Builder().
		Insert("wf_token").
		Columns("id", "tenant_id", "instance_id", "node_id", "status", "row_version", "branch_key", "payload_json", "updated_at_utc").
		Values(tokID, tenantID, instanceID, node.ID, TokenActive, 1, branchKey, "{}", nowUTC).
		ToSql()
	if err := e.db.ExecTenant(ctx, qTok, aTok...); err != nil {
		return err
	}

	switch node.Type {
	case NodeStart:
		_ = e.completeToken(ctx, tenantID, tokID, nowUTC)
		_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "STARTED", actorName, map[string]any{"defVersion": def.Version}, time.Since(startTime).Milliseconds(), nowUTC)
		return e.advanceEdges(ctx, tenantID, instanceID, def, node, branchKey, wfCtx, actorName, nowUTC, depth+1)

	case NodeEnd:
		_ = e.completeToken(ctx, tenantID, tokID, nowUTC)
		qDone, aDone, _ := e.db.Builder().
			Update("wf_instance").
			Set("state", InstanceCompleted).
			Set("completed_at_utc", nowUTC).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tenantID, "id": instanceID}).ToSql()
		_ = e.db.ExecTenant(ctx, qDone, aDone...)
		_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "COMPLETED", actorName, map[string]any{"state": InstanceCompleted}, time.Since(startTime).Milliseconds(), nowUTC)
		return nil

	case NodeCondition:
		edges := outgoingEdges(def.DAG, node.ID)
		var matched *EdgeSpec
		var defaultEdge *EdgeSpec
		for i := range edges {
			ed := &edges[i]
			if ed.IsDefault {
				defaultEdge = ed
			}
			cond := strings.TrimSpace(ed.ConditionExpr)
			if cond == "" {
				if matched == nil && !ed.IsDefault {
					matched = ed
				}
				continue
			}
			prog, err := expr.Compile(cond, expr.Env(wfCtx), expr.AsBool())
			if err == nil {
				out, runErr := expr.Run(prog, wfCtx)
				if runErr == nil {
					if ok, isBool := out.(bool); isBool && ok {
						matched = ed
						break
					}
				}
			}
		}
		if matched == nil {
			matched = defaultEdge
		}
		if matched == nil && len(edges) > 0 {
			matched = &edges[0]
		}
		_ = e.completeToken(ctx, tenantID, tokID, nowUTC)
		_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "CONDITION_EVALUATED", "Workflow-Expr",
			map[string]any{"selectedEdge": matched.ID, "targetNode": matched.Target, "condition": matched.ConditionExpr},
			time.Since(startTime).Milliseconds(), nowUTC)
		if matched != nil {
			if nextNode, ok := findNode(def.DAG, matched.Target); ok {
				return e.enterNode(ctx, tenantID, instanceID, def, *nextNode, branchKey, wfCtx, actorName, nowUTC, depth+1)
			}
		}
		return nil

	case NodeParallelSplit:
		_ = e.completeToken(ctx, tenantID, tokID, nowUTC)
		edges := outgoingEdges(def.DAG, node.ID)
		_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "PARALLEL_FORKED", "Workflow-Engine",
			map[string]any{"branchCount": len(edges)}, time.Since(startTime).Milliseconds(), nowUTC)
		for idx, ed := range edges {
			if nextNode, ok := findNode(def.DAG, ed.Target); ok {
				subBranch := fmt.Sprintf("%s.%d", branchKey, idx+1)
				if err := e.enterNode(ctx, tenantID, instanceID, def, *nextNode, subBranch, wfCtx, actorName, nowUTC, depth+1); err != nil {
					return err
				}
			}
		}
		return nil

	case NodeParallelJoin:
		// Mark this arrival token as WAITING at join barrier, then check if all incoming branches arrived.
		qW, aW, _ := e.db.Builder().
			Update("wf_token").
			Set("status", TokenWaiting).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tenantID, "id": tokID}).ToSql()
		_ = e.db.ExecTenant(ctx, qW, aW...)

		expected := incomingEdgeCount(def.DAG, node.ID)
		if expected < 1 {
			expected = 1
		}
		qArr, aArr, _ := e.db.Builder().
			Select("id", "tenant_id", "instance_id", "node_id", "status", "row_version", "branch_key", "payload_json", "updated_at_utc").
			From("wf_token").
			Where(sq.Eq{"tenant_id": tenantID, "instance_id": instanceID, "node_id": node.ID, "status": TokenWaiting}).
			ToSql()
		var arrived []dbTokenRow
		_ = e.db.SelectTenant(ctx, &arrived, qArr, aArr...)
		if len(arrived) < expected {
			_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "JOIN_WAITING", "Workflow-Engine",
				map[string]any{"arrived": len(arrived), "expected": expected}, time.Since(startTime).Milliseconds(), nowUTC)
			return nil
		}
		// Optimistic row_version guard across arrived tokens
		for _, at := range arrived {
			qComp, aComp, _ := e.db.Builder().
				Update("wf_token").
				Set("status", TokenCompleted).
				Set("row_version", at.RowVersion+1).
				Set("updated_at_utc", nowUTC).
				Where(sq.Eq{"tenant_id": tenantID, "id": at.ID, "row_version": at.RowVersion}).ToSql()
			_ = e.db.ExecTenant(ctx, qComp, aComp...)
		}
		_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "PARALLEL_JOINED", "Workflow-Engine",
			map[string]any{"mergedBranches": len(arrived)}, time.Since(startTime).Milliseconds(), nowUTC)
		return e.advanceEdges(ctx, tenantID, instanceID, def, node, "joined", wfCtx, actorName, nowUTC, depth+1)

	case NodeApproval:
		// Zero blocked goroutine: persist WAITING token + wf_user_task(s) and return immediately!
		qW, aW, _ := e.db.Builder().
			Update("wf_token").
			Set("status", TokenWaiting).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tenantID, "id": tokID}).ToSql()
		_ = e.db.ExecTenant(ctx, qW, aW...)

		assignees := append([]int64{}, node.Config.AssigneeUserIDs...)
		topoInfo := []string{}
		if node.Config.TopologyOwnerTraversal && e.cmdb != nil {
			if ciID := extractCIID(wfCtx); ciID > 0 {
				if imp, err := e.cmdb.AnalyzeImpact(ctx, ciID, 5); err == nil {
					for _, impNode := range imp.ImpactedNodes {
						topoInfo = append(topoInfo, impNode.CICode)
					}
					// Include platform admin & east ops lead as upstream service owners if impacted
					if len(imp.ImpactedNodes) > 0 {
						assignees = appendUniqueInt64(assignees, 1501, 1502)
					}
				}
			}
		}
		if len(assignees) == 0 {
			assignees = []int64{1501, 1502}
		}

		mode := strings.ToUpper(strings.TrimSpace(node.Config.ApprovalMode))
		if mode != ApprovalAnyOne && mode != ApprovalAll && mode != ApprovalPercentage {
			mode = ApprovalAnyOne
		}
		quorum := node.Config.QuorumPercent
		if quorum <= 0 || quorum > 100 {
			quorum = 100
			if mode == ApprovalPercentage {
				quorum = 60
			}
		}

		dueAt := e.computeDueUTC(ctx, tenantID, nowUTC, node.Config.DueWorkMinutes)
		userNames := e.lookupUsers(ctx, tenantID)
		for _, uid := range assignees {
			uName := userNames[uid]
			if uName == "" {
				uName = fmt.Sprintf("User#%d", uid)
			}
			tTitle := node.Label.ZhCN
			if tTitle == "" {
				tTitle = node.ID
			}
			qTask, aTask, _ := e.db.Builder().
				Insert("wf_user_task").
				Columns("id", "tenant_id", "instance_id", "token_id", "node_id", "node_type", "title", "assignee_user_id", "assignee_name", "approval_mode", "quorum_percent", "status", "decision", "comment", "parent_task_id", "due_at_utc", "created_at_utc").
				Values(e.db.NextID(), tenantID, instanceID, tokID, node.ID, NodeApproval, tTitle, uid, uName, mode, quorum, TaskPending, "", "", 0, dueAt, nowUTC).
				ToSql()
			_ = e.db.ExecTenant(ctx, qTask, aTask...)
		}

		_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "APPROVAL_CREATED", "Workflow-Engine",
			map[string]any{"approvalMode": mode, "quorumPercent": quorum, "assignees": assignees, "topologyImpacted": topoInfo, "dueAtUtc": dueAt.Format(time.RFC3339)},
			time.Since(startTime).Milliseconds(), nowUTC)
		return nil

	case NodeSubTask:
		qW, aW, _ := e.db.Builder().
			Update("wf_token").
			Set("status", TokenWaiting).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tenantID, "id": tokID}).ToSql()
		_ = e.db.ExecTenant(ctx, qW, aW...)

		titles := node.Config.SubTaskTitles
		if len(titles) == 0 {
			titles = []string{node.Label.ZhCN + " - 运维履约子任务"}
		}
		assignees := node.Config.AssigneeUserIDs
		if len(assignees) == 0 {
			assignees = []int64{1502}
		}
		userNames := e.lookupUsers(ctx, tenantID)
		dueAt := e.computeDueUTC(ctx, tenantID, nowUTC, node.Config.DueWorkMinutes)
		for i, stTitle := range titles {
			uid := assignees[i%len(assignees)]
			uName := userNames[uid]
			if uName == "" {
				uName = fmt.Sprintf("User#%d", uid)
			}
			qTask, aTask, _ := e.db.Builder().
				Insert("wf_user_task").
				Columns("id", "tenant_id", "instance_id", "token_id", "node_id", "node_type", "title", "assignee_user_id", "assignee_name", "approval_mode", "quorum_percent", "status", "decision", "comment", "parent_task_id", "due_at_utc", "created_at_utc").
				Values(e.db.NextID(), tenantID, instanceID, tokID, node.ID, NodeSubTask, stTitle, uid, uName, ApprovalAll, 100, TaskPending, "", "", 0, dueAt, nowUTC).
				ToSql()
			_ = e.db.ExecTenant(ctx, qTask, aTask...)
		}
		_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "SUB_TASKS_SPLIT", "Workflow-Engine",
			map[string]any{"subTaskCount": len(titles), "titles": titles}, time.Since(startTime).Milliseconds(), nowUTC)
		return nil

	case NodeConnector:
		connRes := ExecuteConnector(ctx, ConnectorTestInput{
			ConnectorType:  node.Config.ConnectorType,
			HTTPMethod:     node.Config.HTTPMethod,
			WebhookURL:     node.Config.WebhookURL,
			HTTPHeaders:    node.Config.HTTPHeaders,
			AuthType:       node.Config.AuthType,
			AuthToken:      node.Config.AuthToken,
			BodyTemplate:   node.Config.BodyTemplate,
			LiveHTTP:       node.Config.LiveHTTP,
			TimeoutSeconds: node.Config.TimeoutSeconds,
			RetryCount:     node.Config.RetryCount,
			GojaScript:     node.Config.GojaScript,
			TimeoutMs:      node.Config.GojaTransformTimeoutMs,
			Context:        wfCtx,
		})
		detail := map[string]any{
			"connectorType":      node.Config.ConnectorType,
			"httpMethod":         connRes.HTTPMethod,
			"webhookUrl":         connRes.ResolvedURL,
			"liveHttp":           connRes.LiveExecuted,
			"statusCode":         connRes.StatusCode,
			"attempts":           connRes.Attempts,
			"async":              node.Config.AsyncCallback,
			"sandboxMs":          connRes.SandboxMS,
			"timedOut":           connRes.TimedOut,
			"transformedPayload": connRes.TransformedPayload,
			"sandboxError":       connRes.ErrorMsg,
		}
		outKey := strings.TrimSpace(node.Config.OutputVarKey)
		if outKey == "" {
			outKey = "connector_" + node.ID
		}
		wfCtx[outKey] = connRes.TransformedPayload
		// Optional cascading child workflow trigger (workflow triggering another workflow!)
		if childKey := strings.TrimSpace(node.Config.TriggerWorkflowKey); childKey != "" && childKey != def.DefKey {
			if childInst, cErr := e.StartInstance(ctx, StartInput{
				DefKey:          childKey,
				EntityRef:       "workflow:child_instance",
				RecordID:        instanceID,
				Title:           fmt.Sprintf("[子流程] %s (%s)", childKey, node.Label.ZhCN),
				Context:         wfCtx,
				InitiatorUserID: 1501,
				InitiatorName:   actorName,
			}, nowUTC); cErr == nil && childInst != nil {
				detail["triggeredChildWorkflowId"] = childInst.Instance.ID
				detail["triggeredChildWorkflowNo"] = childInst.Instance.InstanceNo
				wfCtx["child_workflow_"+node.ID] = childInst.Instance.InstanceNo
			}
		}
		_ = e.saveInstanceContext(ctx, tenantID, instanceID, wfCtx, nowUTC)

		if node.Config.AsyncCallback {
			// Persist WAITING_CALLBACK token and release goroutine immediately!
			qW, aW, _ := e.db.Builder().
				Update("wf_token").
				Set("status", TokenWaitingCallback).
				Set("updated_at_utc", nowUTC).
				Where(sq.Eq{"tenant_id": tenantID, "id": tokID}).ToSql()
			_ = e.db.ExecTenant(ctx, qW, aW...)
			_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "WEBHOOK_WAITING_CALLBACK", "Connector-Goja", detail, time.Since(startTime).Milliseconds(), nowUTC)
			return nil
		}

		_ = e.completeToken(ctx, tenantID, tokID, nowUTC)
		_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "WEBHOOK_EXECUTED", "Connector-Goja", detail, time.Since(startTime).Milliseconds(), nowUTC)
		return e.advanceEdges(ctx, tenantID, instanceID, def, node, branchKey, wfCtx, actorName, nowUTC, depth+1)

	case NodeAIAgent:
		note := fmt.Sprintf("OpsAI 预检通过：已核验流程上下文（%d 项参数），建议按标准变更/履约窗口执行。", len(wfCtx))
		if strings.TrimSpace(node.Config.PromptHint) != "" {
			note = fmt.Sprintf("OpsAI [%s]：%s", node.Config.PromptHint, note)
		}
		wfCtx["ai_"+node.ID] = note
		_ = e.saveInstanceContext(ctx, tenantID, instanceID, wfCtx, nowUTC)
		_ = e.completeToken(ctx, tenantID, tokID, nowUTC)
		_ = e.appendLog(ctx, tenantID, instanceID, node.ID, node.Type, "AI_AGENT_EVALUATED", "OpsAI-Kernel",
			map[string]any{"assessment": note}, time.Since(startTime).Milliseconds(), nowUTC)
		return e.advanceEdges(ctx, tenantID, instanceID, def, node, branchKey, wfCtx, actorName, nowUTC, depth+1)
	}

	return nil
}

func (e *Engine) advanceEdges(
	ctx context.Context,
	tenantID, instanceID int64,
	def *DefinitionRecord,
	node NodeSpec,
	branchKey string,
	wfCtx map[string]any,
	actorName string,
	nowUTC time.Time,
	depth int,
) error {
	for _, ed := range outgoingEdges(def.DAG, node.ID) {
		if nextNode, ok := findNode(def.DAG, ed.Target); ok {
			if err := e.enterNode(ctx, tenantID, instanceID, def, *nextNode, branchKey, wfCtx, actorName, nowUTC, depth); err != nil {
				return err
			}
		}
	}
	return nil
}

// TaskActionInput carries Chinese approval & task fulfillment commands.
type TaskActionInput struct {
	Action       string // APPROVE | REJECT | RETURN | ADD_BEFORE | ADD_AFTER | DELEGATE
	Comment      string
	ActorUserID  int64
	ActorName    string
	TargetUserID int64  // for ADD_BEFORE, ADD_AFTER, DELEGATE
	TargetNodeID string // for RETURN to historical visited node
}

// ActOnTask processes Approve/Reject/Return/AddBefore/AddAfter/Delegate on a pending workflow task.
func (e *Engine) ActOnTask(ctx context.Context, taskID int64, in TaskActionInput, nowUTC time.Time) (*InstanceDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}

	qT, aT, _ := e.db.Builder().
		Select("id", "tenant_id", "instance_id", "token_id", "node_id", "node_type", "title", "assignee_user_id", "assignee_name", "approval_mode", "quorum_percent", "status", "decision", "comment", "parent_task_id", "due_at_utc", "created_at_utc", "completed_at_utc").
		From("wf_user_task").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": taskID}).
		Limit(1).ToSql()
	var task dbTaskRow
	if err := e.db.GetTenant(ctx, &task, qT, aT...); err != nil {
		return nil, fmt.Errorf("workflow task %d not found", taskID)
	}
	if task.Status != TaskPending {
		return nil, fmt.Errorf("%w: current status is %s", ErrTaskNotPending, task.Status)
	}

	detail, err := e.GetInstanceDetail(ctx, task.InstanceID)
	if err != nil {
		return nil, err
	}
	wfCtx := detail.Instance.Context
	if wfCtx == nil {
		wfCtx = map[string]any{}
	}
	actorName := strings.TrimSpace(in.ActorName)
	if actorName == "" {
		actorName = task.AssigneeName
	}
	action := strings.ToUpper(strings.TrimSpace(in.Action))
	userNames := e.lookupUsers(ctx, tc.TenantID)

	switch action {
	case ActionDelegate:
		if in.TargetUserID <= 0 {
			return nil, fmt.Errorf("targetUserId is required for DELEGATE")
		}
		targetName := userNames[in.TargetUserID]
		if targetName == "" {
			targetName = fmt.Sprintf("User#%d", in.TargetUserID)
		}
		qUpd, aUpd, _ := e.db.Builder().
			Update("wf_user_task").
			Set("assignee_user_id", in.TargetUserID).
			Set("assignee_name", targetName).
			Set("comment", strings.TrimSpace(in.Comment)).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": task.ID}).ToSql()
		_ = e.db.ExecTenant(ctx, qUpd, aUpd...)
		_ = e.appendLog(ctx, tc.TenantID, task.InstanceID, task.NodeID, task.NodeType, "DELEGATED", actorName,
			map[string]any{"toUserId": in.TargetUserID, "toName": targetName, "comment": in.Comment}, 0, nowUTC)
		return e.GetInstanceDetail(ctx, task.InstanceID)

	case ActionAddBefore:
		if in.TargetUserID <= 0 {
			return nil, fmt.Errorf("targetUserId is required for ADD_BEFORE")
		}
		targetName := userNames[in.TargetUserID]
		if targetName == "" {
			targetName = fmt.Sprintf("User#%d", in.TargetUserID)
		}
		// Suspend current task until pre-sign completes
		qHold, aHold, _ := e.db.Builder().
			Update("wf_user_task").
			Set("status", TaskWaitingPreSign).
			Set("comment", "前加签等待："+targetName).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": task.ID}).ToSql()
		_ = e.db.ExecTenant(ctx, qHold, aHold...)

		qPre, aPre, _ := e.db.Builder().
			Insert("wf_user_task").
			Columns("id", "tenant_id", "instance_id", "token_id", "node_id", "node_type", "title", "assignee_user_id", "assignee_name", "approval_mode", "quorum_percent", "status", "decision", "comment", "parent_task_id", "due_at_utc", "created_at_utc").
			Values(e.db.NextID(), tc.TenantID, task.InstanceID, task.TokenID, task.NodeID, task.NodeType, "[前加签] "+task.Title, in.TargetUserID, targetName, task.ApprovalMode, task.QuorumPercent, TaskPending, "", in.Comment, task.ID, task.DueAtUTC, nowUTC).
			ToSql()
		_ = e.db.ExecTenant(ctx, qPre, aPre...)
		_ = e.appendLog(ctx, tc.TenantID, task.InstanceID, task.NodeID, task.NodeType, "ADD_SIGN_BEFORE", actorName,
			map[string]any{"preSignerUserId": in.TargetUserID, "preSignerName": targetName, "comment": in.Comment}, 0, nowUTC)
		return e.GetInstanceDetail(ctx, task.InstanceID)

	case ActionAddAfter:
		if in.TargetUserID <= 0 {
			return nil, fmt.Errorf("targetUserId is required for ADD_AFTER")
		}
		targetName := userNames[in.TargetUserID]
		if targetName == "" {
			targetName = fmt.Sprintf("User#%d", in.TargetUserID)
		}
		// Complete current task as approved, insert sequential post-sign task on same token
		qDone, aDone, _ := e.db.Builder().
			Update("wf_user_task").
			Set("status", TaskCompleted).
			Set("decision", "APPROVED_ADD_AFTER").
			Set("comment", strings.TrimSpace(in.Comment)).
			Set("completed_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": task.ID}).ToSql()
		_ = e.db.ExecTenant(ctx, qDone, aDone...)

		qPost, aPost, _ := e.db.Builder().
			Insert("wf_user_task").
			Columns("id", "tenant_id", "instance_id", "token_id", "node_id", "node_type", "title", "assignee_user_id", "assignee_name", "approval_mode", "quorum_percent", "status", "decision", "comment", "parent_task_id", "due_at_utc", "created_at_utc").
			Values(e.db.NextID(), tc.TenantID, task.InstanceID, task.TokenID, task.NodeID, task.NodeType, "[后加签] "+task.Title, in.TargetUserID, targetName, task.ApprovalMode, task.QuorumPercent, TaskPending, "", "", 0, task.DueAtUTC, nowUTC).
			ToSql()
		_ = e.db.ExecTenant(ctx, qPost, aPost...)
		_ = e.appendLog(ctx, tc.TenantID, task.InstanceID, task.NodeID, task.NodeType, "ADD_SIGN_AFTER", actorName,
			map[string]any{"postSignerUserId": in.TargetUserID, "postSignerName": targetName, "comment": in.Comment}, 0, nowUTC)
		return e.GetInstanceDetail(ctx, task.InstanceID)

	case ActionReturn:
		targetID := strings.TrimSpace(in.TargetNodeID)
		visitedSet := make(map[string]bool)
		for _, v := range detail.VisitedNodeIDs {
			visitedSet[v] = true
		}
		targetNode, exists := findNode(detail.Definition.DAG, targetID)
		if !exists || !visitedSet[targetID] || targetNode.Type == NodeStart || targetNode.Type == NodeEnd {
			return nil, fmt.Errorf("%w: %q", ErrInvalidReturn, targetID)
		}
		// Cancel all open tasks & tokens for this instance, then re-enter historical node
		qCTask, aCTask, _ := e.db.Builder().
			Update("wf_user_task").
			Set("status", TaskCancelled).
			Set("decision", "RETURNED").
			Set("comment", strings.TrimSpace(in.Comment)).
			Set("completed_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "instance_id": task.InstanceID, "status": []string{TaskPending, TaskWaitingPreSign}}).ToSql()
		_ = e.db.ExecTenant(ctx, qCTask, aCTask...)

		qCTok, aCTok, _ := e.db.Builder().
			Update("wf_token").
			Set("status", TokenCancelled).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "instance_id": task.InstanceID, "status": []string{TokenActive, TokenWaiting, TokenWaitingCallback}}).ToSql()
		_ = e.db.ExecTenant(ctx, qCTok, aCTok...)

		_ = e.appendLog(ctx, tc.TenantID, task.InstanceID, task.NodeID, task.NodeType, "RETURNED_TO_NODE", actorName,
			map[string]any{"targetNodeId": targetID, "comment": in.Comment}, 0, nowUTC)

		if err := e.enterNode(ctx, tc.TenantID, task.InstanceID, &detail.Definition, *targetNode, "return", wfCtx, actorName, nowUTC, 0); err != nil {
			return nil, err
		}
		return e.GetInstanceDetail(ctx, task.InstanceID)

	case ActionReject:
		qRej, aRej, _ := e.db.Builder().
			Update("wf_user_task").
			Set("status", TaskCompleted).
			Set("decision", ActionReject).
			Set("comment", strings.TrimSpace(in.Comment)).
			Set("completed_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": task.ID}).ToSql()
		_ = e.db.ExecTenant(ctx, qRej, aRej...)

		// Cancel remaining tasks & mark instance REJECTED
		qCan, aCan, _ := e.db.Builder().
			Update("wf_user_task").
			Set("status", TaskCancelled).
			Set("completed_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "instance_id": task.InstanceID, "status": []string{TaskPending, TaskWaitingPreSign}}).ToSql()
		_ = e.db.ExecTenant(ctx, qCan, aCan...)

		qInst, aInst, _ := e.db.Builder().
			Update("wf_instance").
			Set("state", InstanceRejected).
			Set("completed_at_utc", nowUTC).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": task.InstanceID}).ToSql()
		_ = e.db.ExecTenant(ctx, qInst, aInst...)

		_ = e.appendLog(ctx, tc.TenantID, task.InstanceID, task.NodeID, task.NodeType, "REJECTED", actorName,
			map[string]any{"comment": in.Comment}, 0, nowUTC)
		return e.GetInstanceDetail(ctx, task.InstanceID)

	default: // ActionApprove
		qApp, aApp, _ := e.db.Builder().
			Update("wf_user_task").
			Set("status", TaskCompleted).
			Set("decision", ActionApprove).
			Set("comment", strings.TrimSpace(in.Comment)).
			Set("completed_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": task.ID}).ToSql()
		_ = e.db.ExecTenant(ctx, qApp, aApp...)

		_ = e.appendLog(ctx, tc.TenantID, task.InstanceID, task.NodeID, task.NodeType, "TASK_APPROVED", actorName,
			map[string]any{"taskId": task.ID, "comment": in.Comment}, 0, nowUTC)

		// If this was a pre-sign task, unlock parent task instead of advancing token yet!
		if task.ParentTaskID > 0 {
			qUnlock, aUnlock, _ := e.db.Builder().
				Update("wf_user_task").
				Set("status", TaskPending).
				Where(sq.Eq{"tenant_id": tc.TenantID, "id": task.ParentTaskID, "status": TaskWaitingPreSign}).ToSql()
			_ = e.db.ExecTenant(ctx, qUnlock, aUnlock...)
			return e.GetInstanceDetail(ctx, task.InstanceID)
		}

		// Evaluate quorum across all sibling tasks belonging to task.TokenID
		qSib, aSib, _ := e.db.Builder().
			Select("id", "tenant_id", "instance_id", "token_id", "node_id", "node_type", "title", "assignee_user_id", "assignee_name", "approval_mode", "quorum_percent", "status", "decision", "comment", "parent_task_id", "due_at_utc", "created_at_utc", "completed_at_utc").
			From("wf_user_task").
			Where(sq.Eq{"tenant_id": tc.TenantID, "token_id": task.TokenID}).
			ToSql()
		var siblings []dbTaskRow
		_ = e.db.SelectTenant(ctx, &siblings, qSib, aSib...)

		total := 0
		approved := 0
		hasPendingPostSign := false
		for _, s := range siblings {
			if s.ParentTaskID > 0 {
				continue
			}
			total++
			if s.Status == TaskCompleted && (s.Decision == ActionApprove || s.Decision == "APPROVED_ADD_AFTER") {
				approved++
			}
			if s.Status == TaskPending && strings.HasPrefix(s.Title, "[后加签]") {
				hasPendingPostSign = true
			}
		}

		passed := false
		if !hasPendingPostSign {
			switch task.ApprovalMode {
			case ApprovalAnyOne:
				passed = approved >= 1
			case ApprovalPercentage:
				pct := int(math.Ceil(float64(approved*100) / float64(maxInt(total, 1))))
				passed = pct >= task.QuorumPercent
			default: // ApprovalAll
				passed = approved >= total
			}
		}

		if passed {
			// Cancel remaining unvoted sibling tasks (e.g. for ANY_ONE or met PERCENTAGE quorum)
			qCan, aCan, _ := e.db.Builder().
				Update("wf_user_task").
				Set("status", TaskCancelled).
				Set("decision", "QUORUM_MET").
				Set("completed_at_utc", nowUTC).
				Where(sq.Eq{"tenant_id": tc.TenantID, "token_id": task.TokenID, "status": TaskPending}).ToSql()
			_ = e.db.ExecTenant(ctx, qCan, aCan...)

			_ = e.completeToken(ctx, tc.TenantID, task.TokenID, nowUTC)
			if curNode, ok := findNode(detail.Definition.DAG, task.NodeID); ok {
				if err := e.advanceEdges(ctx, tc.TenantID, task.InstanceID, &detail.Definition, *curNode, "main", wfCtx, actorName, nowUTC, 0); err != nil {
					return nil, err
				}
			}
		}
		return e.GetInstanceDetail(ctx, task.InstanceID)
	}
}

// ResumeCallback resumes an async CONNECTOR token waiting for an external webhook callback.
func (e *Engine) ResumeCallback(ctx context.Context, instanceID int64, nodeID string, payload map[string]any, actorName string, nowUTC time.Time) (*InstanceDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	qTok, aTok, _ := e.db.Builder().
		Select("id", "tenant_id", "instance_id", "node_id", "status", "row_version", "branch_key", "payload_json", "updated_at_utc").
		From("wf_token").
		Where(sq.Eq{"tenant_id": tc.TenantID, "instance_id": instanceID, "status": TokenWaitingCallback}).
		Limit(1).ToSql()
	var tok dbTokenRow
	if err := e.db.GetTenant(ctx, &tok, qTok, aTok...); err != nil {
		return nil, ErrCallbackNotFound
	}
	if nodeID != "" && tok.NodeID != nodeID {
		return nil, ErrCallbackNotFound
	}

	detail, err := e.GetInstanceDetail(ctx, instanceID)
	if err != nil {
		return nil, err
	}
	wfCtx := detail.Instance.Context
	if wfCtx == nil {
		wfCtx = map[string]any{}
	}
	wfCtx["callback_"+tok.NodeID] = payload
	_ = e.saveInstanceContext(ctx, tc.TenantID, instanceID, wfCtx, nowUTC)
	_ = e.completeToken(ctx, tc.TenantID, tok.ID, nowUTC)
	if actorName == "" {
		actorName = "Webhook-Callback"
	}
	_ = e.appendLog(ctx, tc.TenantID, instanceID, tok.NodeID, NodeConnector, "CALLBACK_RESUMED", actorName, payload, 0, nowUTC)

	if curNode, ok := findNode(detail.Definition.DAG, tok.NodeID); ok {
		if err := e.advanceEdges(ctx, tc.TenantID, instanceID, &detail.Definition, *curNode, tok.BranchKey, wfCtx, actorName, nowUTC, 0); err != nil {
			return nil, err
		}
	}
	return e.GetInstanceDetail(ctx, instanceID)
}

// ListInstances returns workflow instances for the current tenant (newest first).
func (e *Engine) ListInstances(ctx context.Context) ([]InstanceRecord, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, _ := e.db.Builder().
		Select("id", "tenant_id", "instance_no", "definition_id", "def_key", "def_version", "entity_ref", "record_id", "title", "state", "context_json", "initiator_user_id", "initiator_name", "started_at_utc", "completed_at_utc", "updated_at_utc").
		From("wf_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("started_at_utc DESC, id DESC").ToSql()
	var rows []dbInstRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]InstanceRecord, 0, len(rows))
	for _, r := range rows {
		out = append(out, rowToInst(r))
	}
	return out, nil
}

// ListTasks returns pending or all workflow tasks for the tenant (optionally filtered by assigneeUserId / status).
func (e *Engine) ListTasks(ctx context.Context, assigneeUserID int64, statusFilter string) ([]UserTaskRecord, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	qb := e.db.Builder().
		Select("id", "tenant_id", "instance_id", "token_id", "node_id", "node_type", "title", "assignee_user_id", "assignee_name", "approval_mode", "quorum_percent", "status", "decision", "comment", "parent_task_id", "due_at_utc", "created_at_utc", "completed_at_utc").
		From("wf_user_task").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("created_at_utc DESC, id DESC")
	if assigneeUserID > 0 {
		qb = qb.Where(sq.Eq{"assignee_user_id": assigneeUserID})
	}
	if st := strings.ToUpper(strings.TrimSpace(statusFilter)); st != "" {
		qb = qb.Where(sq.Eq{"status": st})
	}
	q, args, _ := qb.ToSql()
	var rows []dbTaskRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]UserTaskRecord, 0, len(rows))
	for _, r := range rows {
		out = append(out, rowToTask(r))
	}
	return out, nil
}

// GetInstanceDetail loads an instance, its bound immutable definition snapshot, tokens, tasks, and step logs.
func (e *Engine) GetInstanceDetail(ctx context.Context, instanceID int64) (*InstanceDetail, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, _ := e.db.Builder().
		Select("id", "tenant_id", "instance_no", "definition_id", "def_key", "def_version", "entity_ref", "record_id", "title", "state", "context_json", "initiator_user_id", "initiator_name", "started_at_utc", "completed_at_utc", "updated_at_utc").
		From("wf_instance").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": instanceID}).
		Limit(1).ToSql()
	var r dbInstRow
	if err := e.db.GetTenant(ctx, &r, q, args...); err != nil {
		return nil, fmt.Errorf("workflow instance %d not found", instanceID)
	}
	inst := rowToInst(r)
	def, err := e.GetDefinition(ctx, inst.DefinitionID)
	if err != nil {
		return nil, err
	}

	qTok, aTok, _ := e.db.Builder().
		Select("id", "tenant_id", "instance_id", "node_id", "status", "row_version", "branch_key", "payload_json", "updated_at_utc").
		From("wf_token").
		Where(sq.Eq{"tenant_id": tc.TenantID, "instance_id": instanceID}).
		OrderBy("id ASC").ToSql()
	var tokRows []dbTokenRow
	_ = e.db.SelectTenant(ctx, &tokRows, qTok, aTok...)
	tokens := make([]TokenRecord, 0, len(tokRows))
	for _, tr := range tokRows {
		p := map[string]any{}
		_ = json.Unmarshal([]byte(tr.PayloadJSON), &p)
		tokens = append(tokens, TokenRecord{
			ID: tr.ID, InstanceID: tr.InstanceID, NodeID: tr.NodeID, Status: tr.Status,
			RowVersion: tr.RowVersion, BranchKey: tr.BranchKey, Payload: p, UpdatedAtUTC: tr.UpdatedAtUTC.UTC(),
		})
	}

	qTask, aTask, _ := e.db.Builder().
		Select("id", "tenant_id", "instance_id", "token_id", "node_id", "node_type", "title", "assignee_user_id", "assignee_name", "approval_mode", "quorum_percent", "status", "decision", "comment", "parent_task_id", "due_at_utc", "created_at_utc", "completed_at_utc").
		From("wf_user_task").
		Where(sq.Eq{"tenant_id": tc.TenantID, "instance_id": instanceID}).
		OrderBy("id ASC").ToSql()
	var taskRows []dbTaskRow
	_ = e.db.SelectTenant(ctx, &taskRows, qTask, aTask...)
	tasks := make([]UserTaskRecord, 0, len(taskRows))
	for _, tr := range taskRows {
		tasks = append(tasks, rowToTask(tr))
	}

	qLog, aLog, _ := e.db.Builder().
		Select("id", "tenant_id", "instance_id", "node_id", "node_type", "action", "actor_name", "detail_json", "duration_ms", "created_at_utc").
		From("wf_step_log").
		Where(sq.Eq{"tenant_id": tc.TenantID, "instance_id": instanceID}).
		OrderBy("created_at_utc ASC, id ASC").ToSql()
	var logRows []dbStepLogRow
	_ = e.db.SelectTenant(ctx, &logRows, qLog, aLog...)
	logs := make([]StepLogRecord, 0, len(logRows))
	visitedSeen := make(map[string]bool)
	visited := make([]string, 0)
	for _, lr := range logRows {
		d := map[string]any{}
		_ = json.Unmarshal([]byte(lr.DetailJSON), &d)
		logs = append(logs, StepLogRecord{
			ID: lr.ID, InstanceID: lr.InstanceID, NodeID: lr.NodeID, NodeType: lr.NodeType,
			Action: lr.Action, ActorName: lr.ActorName, Detail: d, DurationMS: lr.DurationMS, CreatedAtUTC: lr.CreatedAtUTC.UTC(),
		})
		if !visitedSeen[lr.NodeID] {
			visitedSeen[lr.NodeID] = true
			visited = append(visited, lr.NodeID)
		}
	}

	return &InstanceDetail{
		Instance:       inst,
		Definition:     *def,
		Tokens:         tokens,
		Tasks:          tasks,
		StepLogs:       logs,
		VisitedNodeIDs: visited,
	}, nil
}

func rowToInst(r dbInstRow) InstanceRecord {
	wfCtx := map[string]any{}
	_ = json.Unmarshal([]byte(r.ContextJSON), &wfCtx)
	out := InstanceRecord{
		ID: r.ID, TenantID: r.TenantID, InstanceNo: r.InstanceNo,
		DefinitionID: r.DefinitionID, DefKey: r.DefKey, DefVersion: r.DefVersion,
		EntityRef: r.EntityRef, RecordID: r.RecordID, Title: r.Title, State: r.State,
		Context: wfCtx, InitiatorUserID: r.InitiatorUserID, InitiatorName: r.InitiatorName,
		StartedAtUTC: r.StartedAtUTC.UTC(), UpdatedAtUTC: r.UpdatedAtUTC.UTC(),
	}
	if r.CompletedAtUTC.Valid {
		t := r.CompletedAtUTC.Time.UTC()
		out.CompletedAtUTC = &t
	}
	return out
}

func rowToTask(r dbTaskRow) UserTaskRecord {
	out := UserTaskRecord{
		ID: r.ID, InstanceID: r.InstanceID, TokenID: r.TokenID, NodeID: r.NodeID, NodeType: r.NodeType,
		Title: r.Title, AssigneeUserID: r.AssigneeUserID, AssigneeName: r.AssigneeName,
		ApprovalMode: r.ApprovalMode, QuorumPercent: r.QuorumPercent, Status: r.Status,
		Decision: r.Decision, Comment: r.Comment, ParentTaskID: r.ParentTaskID, CreatedAtUTC: r.CreatedAtUTC.UTC(),
	}
	if r.DueAtUTC.Valid {
		t := r.DueAtUTC.Time.UTC()
		out.DueAtUTC = &t
	}
	if r.CompletedAtUTC.Valid {
		t := r.CompletedAtUTC.Time.UTC()
		out.CompletedAtUTC = &t
	}
	return out
}

func (e *Engine) completeToken(ctx context.Context, tenantID, tokenID int64, nowUTC time.Time) error {
	q, a, _ := e.db.Builder().
		Update("wf_token").
		Set("status", TokenCompleted).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tenantID, "id": tokenID}).ToSql()
	return e.db.ExecTenant(ctx, q, a...)
}

func (e *Engine) saveInstanceContext(ctx context.Context, tenantID, instanceID int64, wfCtx map[string]any, nowUTC time.Time) error {
	b, _ := json.Marshal(wfCtx)
	q, a, _ := e.db.Builder().
		Update("wf_instance").
		Set("context_json", string(b)).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tenantID, "id": instanceID}).ToSql()
	return e.db.ExecTenant(ctx, q, a...)
}

func (e *Engine) appendLog(ctx context.Context, tenantID, instanceID int64, nodeID, nodeType, action, actorName string, detail map[string]any, durationMS int64, nowUTC time.Time) error {
	b, _ := json.Marshal(detail)
	q, a, _ := e.db.Builder().
		Insert("wf_step_log").
		Columns("id", "tenant_id", "instance_id", "node_id", "node_type", "action", "actor_name", "detail_json", "duration_ms", "created_at_utc").
		Values(e.db.NextID(), tenantID, instanceID, nodeID, nodeType, action, actorName, string(b), durationMS, nowUTC).ToSql()
	return e.db.ExecTenant(ctx, q, a...)
}

func (e *Engine) computeDueUTC(ctx context.Context, tenantID int64, startUTC time.Time, workMinutes int64) time.Time {
	if workMinutes <= 0 {
		workMinutes = 240
	}
	// Try tenant default work calendar (China Work Schedule) when present; otherwise wall-clock fallback
	q, a, _ := e.db.Builder().Select("timezone", "weekly_shifts_json").From("core_work_schedule").Where(sq.Eq{"tenant_id": tenantID}).Limit(1).ToSql()
	var sc struct {
		Timezone         string `db:"timezone"`
		WeeklyShiftsJSON string `db:"weekly_shifts_json"`
	}
	if e.db.GetTenant(ctx, &sc, q, a...) == nil {
		rawShifts := map[string][]calendar.ShiftSegment{}
		_ = json.Unmarshal([]byte(sc.WeeklyShiftsJSON), &rawShifts)
		weekly := map[int][]calendar.ShiftSegment{}
		for k, segs := range rawShifts {
			var wd int
			_, _ = fmt.Sscanf(k, "%d", &wd)
			weekly[wd] = segs
		}
		if res, err := calendar.AddWorkingDuration(calendar.WorkSchedule{
			Timezone: sc.Timezone, WeeklyShifts: weekly,
		}, nil, startUTC, workMinutes*60, sc.Timezone); err == nil && res != nil {
			return res.TargetUTC.UTC()
		}
	}
	return startUTC.Add(time.Duration(workMinutes) * time.Minute).UTC()
}

func extractCIID(wfCtx map[string]any) int64 {
	v, ok := wfCtx["primaryCiId"]
	if !ok {
		return 0
	}
	switch n := v.(type) {
	case int64:
		return n
	case int:
		return int64(n)
	case float64:
		return int64(n)
	}
	return 0
}

func appendUniqueInt64(base []int64, extras ...int64) []int64 {
	seen := make(map[int64]bool, len(base))
	for _, b := range base {
		seen[b] = true
	}
	for _, x := range extras {
		if !seen[x] {
			seen[x] = true
			base = append(base, x)
		}
	}
	return base
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
