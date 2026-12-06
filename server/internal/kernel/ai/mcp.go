package ai

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/change"
	"ops-platform/server/internal/kernel/dialect"
)

const (
	RiskTierL0Read   = "L0_READ"
	RiskTierL1Collab = "L1_COLLAB"
	RiskTierL2HITL   = "L2_HITL"

	MCPApprovalPending  = "PENDING"
	MCPApprovalExecuted = "EXECUTED"
	MCPApprovalRejected = "REJECTED"
)

var (
	ErrMCPToolNotFound = errors.New("MCP tool not found")
	ErrMCPForbidden    = errors.New("MCP tool invocation denied by Zero-Privilege PermissionEnvelope")
)

// PermissionEnvelope carries the caller's exact zero-trust permissions into every MCP tool call.
type PermissionEnvelope struct {
	TenantID         int64    `json:"tenantId"`
	UserID           int64    `json:"userId"`
	Username         string   `json:"username"`
	Roles            []string `json:"roles"`
	AllowedResources []string `json:"allowedResources"` // e.g. ["cmdb:read","incident:write","change:write"]
	Locale           string   `json:"locale"`
}

func (p PermissionEnvelope) HasPermission(resource, action string) bool {
	for _, r := range p.Roles {
		u := strings.ToUpper(strings.TrimSpace(r))
		if u == "SUPER_ADMIN" || u == "TENANT_ADMIN" {
			return true
		}
	}
	target := strings.ToLower(resource + ":" + action)
	for _, a := range p.AllowedResources {
		if strings.ToLower(strings.TrimSpace(a)) == target || a == "*:*" {
			return true
		}
	}
	return false
}

// MCPToolSpec describes one zero-privilege MCP tool exposed to AI Agents.
type MCPToolSpec struct {
	Name             string `json:"name"`
	RiskTier         string `json:"riskTier"` // L0_READ | L1_COLLAB | L2_HITL
	RequiredResource string `json:"requiredResource"`
	RequiredAction   string `json:"requiredAction"`
	DescriptionZh    string `json:"descriptionZh"`
	DescriptionEn    string `json:"descriptionEn"`
	SampleArgsJSON   string `json:"sampleArgsJson"`
}

// MCPApprovalRecord mirrors ai_mcp_approval for L2 HITL mandatory human-in-the-loop confirmation.
type MCPApprovalRecord struct {
	ID                 int64              `json:"id,string"`
	TenantID           int64              `json:"tenantId"`
	ToolName           string             `json:"toolName"`
	RiskTier           string             `json:"riskTier"`
	CallerUserID       int64              `json:"callerUserId"`
	CallerName         string             `json:"callerName"`
	PermissionEnvelope PermissionEnvelope `json:"permissionEnvelope"`
	Args               map[string]any     `json:"args"`
	Status             string             `json:"status"` // PENDING | EXECUTED | REJECTED
	Result             any                `json:"result,omitempty"`
	DecidedBy          string             `json:"decidedBy,omitempty"`
	CreatedAtUTC       string             `json:"createdAtUtc"`
	DecidedAtUTC       string             `json:"decidedAtUtc,omitempty"`
}

// MCPInvokeResult returns either immediate L0/L1 execution output or an L2 HITL pending ticket.
type MCPInvokeResult struct {
	ToolName       string             `json:"toolName"`
	RiskTier       string             `json:"riskTier"`
	Status         string             `json:"status"` // EXECUTED | AWAITING_HITL_APPROVAL
	Output         any                `json:"output,omitempty"`
	ApprovalRecord *MCPApprovalRecord `json:"approvalRecord,omitempty"`
	AuditNote      string             `json:"auditNote"`
}

type dbMCPApprovalRow struct {
	ID                     int64        `db:"id"`
	TenantID               int64        `db:"tenant_id"`
	ToolName               string       `db:"tool_name"`
	RiskTier               string       `db:"risk_tier"`
	CallerUserID           int64        `db:"caller_user_id"`
	CallerName             string       `db:"caller_name"`
	PermissionEnvelopeJSON string       `db:"permission_envelope_json"`
	ArgsJSON               string       `db:"args_json"`
	Status                 string       `db:"status"`
	ResultJSON             string       `db:"result_json"`
	DecidedBy              string       `db:"decided_by"`
	CreatedAtUTC           time.Time    `db:"created_at_utc"`
	DecidedAtUTC           sql.NullTime `db:"decided_at_utc"`
}

// ListMCPTools returns the catalog of zero-privilege MCP tools across L0/L1/L2 tiers.
func ListMCPTools() []MCPToolSpec {
	return []MCPToolSpec{
		{
			Name: "cmdb.get_topology_impact", RiskTier: RiskTierL0Read,
			RequiredResource: "cmdb", RequiredAction: "read",
			DescriptionZh:  "查询指定 CI 在 CMDB 5 跳闭包中的上游业务爆炸半径（只读）",
			DescriptionEn:  "Query upstream CMDB blast radius within 5-hop closure (read-only)",
			SampleArgsJSON: `{"ciId":3210}`,
		},
		{
			Name: "incident.list_recent", RiskTier: RiskTierL0Read,
			RequiredResource: "incident", RequiredAction: "read",
			DescriptionZh:  "检索当前租户权限范围内的最近事件单列表（只读）",
			DescriptionEn:  "List recent tenant incidents within caller's permission envelope",
			SampleArgsJSON: `{"limit":5}`,
		},
		{
			Name: "change.list_staged_cis", RiskTier: RiskTierL0Read,
			RequiredResource: "change", RequiredAction: "read",
			DescriptionZh:  "查询在途变更单及其关联 CI 暂存属性修改清单（只读）",
			DescriptionEn:  "Inspect open change requests and staged CI attribute diffs",
			SampleArgsJSON: `{}`,
		},
		{
			Name: "incident.add_public_note", RiskTier: RiskTierL1Collab,
			RequiredResource: "incident", RequiredAction: "write",
			DescriptionZh:  "向指定事件单追加 AI 协同排查进度说明（L1 低危协同）",
			DescriptionEn:  "Append an AI troubleshooting note to an incident (L1 low-risk collab)",
			SampleArgsJSON: `{"incidentId":"0","content":"AI 已完成拓扑初筛，正在核对近期变更窗口。"}`,
		},
		{
			Name: "change.create_emergency_draft", RiskTier: RiskTierL2HITL,
			RequiredResource: "change", RequiredAction: "write",
			DescriptionZh:  "创建紧急止血变更单草稿并关联目标 CI（L2 高危：必须经人工 HITL 二次批准）",
			DescriptionEn:  "Create an Emergency Change draft linked to a CI (L2 high-risk: mandatory HITL)",
			SampleArgsJSON: `{"title":"紧急变更：回滚支付主库异常参数","ciId":3210,"rollbackPlan":"恢复基线配置"}`,
		},
		{
			Name: "cmdb.stage_ci_maintenance", RiskTier: RiskTierL2HITL,
			RequiredResource: "change", RequiredAction: "write",
			DescriptionZh:  "在变更暂存表中将 CI 预置为维护态，不直接写 CMDB 生产库（L2 高危：强制 HITL）",
			DescriptionEn:  "Stage CI maintenance status in change staging table without mutating production CMDB (L2 HITL)",
			SampleArgsJSON: `{"ciId":3210,"title":"计划内数据库维护变更"}`,
		},
	}
}

func findToolSpec(name string) (MCPToolSpec, bool) {
	for _, t := range ListMCPTools() {
		if t.Name == name {
			return t, true
		}
	}
	return MCPToolSpec{}, false
}

// InvokeMCPTool enforces Zero-Privilege PermissionEnvelope checks and routes L2 tools through mandatory HITL approval.
func (e *Engine) InvokeMCPTool(ctx context.Context, env PermissionEnvelope, toolName string, args map[string]any, nowUTC time.Time) (*MCPInvokeResult, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	spec, ok := findToolSpec(strings.TrimSpace(toolName))
	if !ok {
		return nil, fmt.Errorf("%w: %s", ErrMCPToolNotFound, toolName)
	}
	if !env.HasPermission(spec.RequiredResource, spec.RequiredAction) {
		return nil, fmt.Errorf("%w: caller %s lacks %s:%s", ErrMCPForbidden, env.Username, spec.RequiredResource, spec.RequiredAction)
	}
	if args == nil {
		args = map[string]any{}
	}

	// L2 High-Risk tools MUST pause for Human-in-the-Loop (HITL) approval!
	if spec.RiskTier == RiskTierL2HITL {
		id := e.db.NextID()
		envB, _ := json.Marshal(env)
		argsB, _ := json.Marshal(args)
		qIns, aIns, _ := e.db.Builder().
			Insert("ai_mcp_approval").
			Columns("id", "tenant_id", "tool_name", "risk_tier", "caller_user_id", "caller_name", "permission_envelope_json", "args_json", "status", "result_json", "decided_by", "created_at_utc").
			Values(id, tc.TenantID, spec.Name, spec.RiskTier, env.UserID, env.Username, string(envB), string(argsB), MCPApprovalPending, `{}`, "", nowUTC).
			ToSql()
		if err := e.db.ExecTenant(ctx, qIns, aIns...); err != nil {
			return nil, err
		}
		rec := &MCPApprovalRecord{
			ID: id, TenantID: tc.TenantID, ToolName: spec.Name, RiskTier: spec.RiskTier,
			CallerUserID: env.UserID, CallerName: env.Username, PermissionEnvelope: env,
			Args: args, Status: MCPApprovalPending, CreatedAtUTC: nowUTC.Format(time.RFC3339),
		}
		return &MCPInvokeResult{
			ToolName:       spec.Name,
			RiskTier:       spec.RiskTier,
			Status:         "AWAITING_HITL_APPROVAL",
			ApprovalRecord: rec,
			AuditNote:      fmt.Sprintf("L2 高危工具 %s 已拦截，等待人工二次确认 (HITL Approval ID: %d)", spec.Name, id),
		}, nil
	}

	out, err := e.executeAuthorizedTool(ctx, env, spec.Name, args, nowUTC)
	if err != nil {
		return nil, err
	}
	return &MCPInvokeResult{
		ToolName:  spec.Name,
		RiskTier:  spec.RiskTier,
		Status:    "EXECUTED",
		Output:    out,
		AuditNote: fmt.Sprintf("零特权透传校验通过 (%s -> %s:%s)", env.Username, spec.RequiredResource, spec.RequiredAction),
	}, nil
}

func toInt64Arg(v any) int64 {
	switch x := v.(type) {
	case float64:
		return int64(x)
	case int64:
		return x
	case int:
		return int64(x)
	case string:
		n, _ := strconv.ParseInt(strings.TrimSpace(x), 10, 64)
		return n
	default:
		return 0
	}
}

func (e *Engine) executeAuthorizedTool(ctx context.Context, env PermissionEnvelope, toolName string, args map[string]any, nowUTC time.Time) (any, error) {
	switch toolName {
	case "cmdb.get_topology_impact":
		ciID := toInt64Arg(args["ciId"])
		if ciID <= 0 {
			ciID = 3210
		}
		if e.cmdbEng == nil {
			return map[string]any{"ciId": ciID, "impacted": []any{}}, nil
		}
		return e.cmdbEng.AnalyzeImpact(ctx, ciID, 5)

	case "incident.list_recent":
		if e.incidentSvc == nil {
			return []any{}, nil
		}
		items, err := e.incidentSvc.List(ctx, "", "")
		if err != nil {
			return nil, err
		}
		limit := int(toInt64Arg(args["limit"]))
		if limit <= 0 || limit > len(items) {
			limit = len(items)
		}
		return items[:limit], nil

	case "change.list_staged_cis":
		if e.changeSvc == nil {
			return []any{}, nil
		}
		return e.changeSvc.ListChanges(ctx, "", "")

	case "incident.add_public_note":
		incID := toInt64Arg(args["incidentId"])
		content := strings.TrimSpace(fmt.Sprintf("%v", args["content"]))
		if content == "" || content == "<nil>" {
			content = "AI MCP 协同分析已记录排查建议。"
		}
		if incID <= 0 && e.incidentSvc != nil {
			if list, err := e.incidentSvc.List(ctx, "", ""); err == nil && len(list) > 0 {
				incID = list[0].ID
			}
		}
		if incID <= 0 || e.incidentSvc == nil {
			return map[string]any{"recorded": false, "reason": "no incident available"}, nil
		}
		return e.incidentSvc.AddActivity(ctx, incID, env.Username+" (AI-MCP)", "PUBLIC", content, nowUTC)

	case "change.create_emergency_draft":
		if e.changeSvc == nil {
			return nil, errors.New("change service unavailable")
		}
		title := strings.TrimSpace(fmt.Sprintf("%v", args["title"]))
		if title == "" || title == "<nil>" {
			title = "AI-MCP 触发的紧急止血变更"
		}
		ciID := toInt64Arg(args["ciId"])
		var ciIDs []int64
		if ciID > 0 {
			ciIDs = []int64{ciID}
		}
		rb := strings.TrimSpace(fmt.Sprintf("%v", args["rollbackPlan"]))
		if rb == "" || rb == "<nil>" {
			rb = "按 CMDB 变更前快照一键回退"
		}
		return e.changeSvc.CreateChange(ctx, change.CreateChangeInput{
			Title:           title,
			Description:     "由零特权 MCP L2 HITL 经人工批准后自动创建。",
			Category:        change.CategoryEmergency,
			RollbackPlan:    rb,
			RequesterUserID: env.UserID,
			RequesterName:   env.Username,
			InitialCIIDs:    ciIDs,
		}, nowUTC)

	case "cmdb.stage_ci_maintenance":
		if e.changeSvc == nil {
			return nil, errors.New("change service unavailable")
		}
		ciID := toInt64Arg(args["ciId"])
		if ciID <= 0 {
			ciID = 3210
		}
		title := strings.TrimSpace(fmt.Sprintf("%v", args["title"]))
		if title == "" || title == "<nil>" {
			title = fmt.Sprintf("AI-MCP 变更暂存：CI #%d 维护态调整", ciID)
		}
		det, err := e.changeSvc.CreateChange(ctx, change.CreateChangeInput{
			Title:           title,
			Description:     "通过 MCP L2 HITL 审批创建，属性先写入变更暂存表，不直接修改生产 CMDB。",
			Category:        change.CategoryNormal,
			RequesterUserID: env.UserID,
			RequesterName:   env.Username,
		}, nowUTC)
		if err != nil {
			return nil, err
		}
		staged, err := e.changeSvc.StageCIAttributes(ctx, det.Change.ID, change.StageCIAttributesInput{
			CIID:  ciID,
			Patch: change.CISnapshot{LifecycleStatus: "MAINTENANCE", CustomFields: map[string]any{"mcpStagedBy": env.Username}},
		}, env.Username, nowUTC)
		if err != nil {
			return nil, err
		}
		return map[string]any{"changeNo": det.Change.ChangeNo, "staged": staged}, nil

	default:
		return nil, ErrMCPToolNotFound
	}
}

func hydrateMCPApproval(r dbMCPApprovalRow) MCPApprovalRecord {
	var env PermissionEnvelope
	args := map[string]any{}
	var res any
	_ = json.Unmarshal([]byte(r.PermissionEnvelopeJSON), &env)
	_ = json.Unmarshal([]byte(r.ArgsJSON), &args)
	if r.ResultJSON != "" && r.ResultJSON != "{}" {
		_ = json.Unmarshal([]byte(r.ResultJSON), &res)
	}
	rec := MCPApprovalRecord{
		ID: r.ID, TenantID: r.TenantID, ToolName: r.ToolName, RiskTier: r.RiskTier,
		CallerUserID: r.CallerUserID, CallerName: r.CallerName, PermissionEnvelope: env,
		Args: args, Status: r.Status, Result: res, DecidedBy: r.DecidedBy,
		CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
	}
	if r.DecidedAtUTC.Valid {
		rec.DecidedAtUTC = r.DecidedAtUTC.Time.UTC().Format(time.RFC3339)
	}
	return rec
}

// ListMCPApprovals returns L2 HITL approval records for the tenant.
func (e *Engine) ListMCPApprovals(ctx context.Context, status string) ([]MCPApprovalRecord, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	qb := e.db.Builder().
		Select("id", "tenant_id", "tool_name", "risk_tier", "caller_user_id", "caller_name", "permission_envelope_json", "args_json", "status", "result_json", "decided_by", "created_at_utc", "decided_at_utc").
		From("ai_mcp_approval").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("created_at_utc DESC, id DESC")
	if st := strings.ToUpper(strings.TrimSpace(status)); st != "" {
		qb = qb.Where(sq.Eq{"status": st})
	}
	q, a, _ := qb.ToSql()
	var rows []dbMCPApprovalRow
	if err := e.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]MCPApprovalRecord, 0, len(rows))
	for _, r := range rows {
		out = append(out, hydrateMCPApproval(r))
	}
	return out, nil
}

// DecideMCPApproval approves (and executes!) or rejects a pending L2 HITL tool call.
func (e *Engine) DecideMCPApproval(ctx context.Context, approvalID int64, approve bool, deciderName string, nowUTC time.Time) (*MCPApprovalRecord, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	qGet, aGet, _ := e.db.Builder().
		Select("id", "tenant_id", "tool_name", "risk_tier", "caller_user_id", "caller_name", "permission_envelope_json", "args_json", "status", "result_json", "decided_by", "created_at_utc", "decided_at_utc").
		From("ai_mcp_approval").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": approvalID}).
		Limit(1).
		ToSql()
	var row dbMCPApprovalRow
	if err := e.db.GetTenant(ctx, &row, qGet, aGet...); err != nil {
		return nil, fmt.Errorf("MCP approval %d not found", approvalID)
	}
	if row.Status != MCPApprovalPending {
		return nil, fmt.Errorf("MCP approval %d already finalized (%s)", approvalID, row.Status)
	}
	rec := hydrateMCPApproval(row)

	finalStatus := MCPApprovalRejected
	var resPayload any = map[string]any{"rejected": true}
	if approve {
		execOut, err := e.executeAuthorizedTool(ctx, rec.PermissionEnvelope, rec.ToolName, rec.Args, nowUTC)
		if err != nil {
			return nil, fmt.Errorf("HITL approved execution failed: %w", err)
		}
		finalStatus = MCPApprovalExecuted
		resPayload = execOut
	}
	resB, _ := json.Marshal(resPayload)
	qUpd, aUpd, _ := e.db.Builder().
		Update("ai_mcp_approval").
		Set("status", finalStatus).
		Set("result_json", string(resB)).
		Set("decided_by", deciderName).
		Set("decided_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": approvalID}).
		ToSql()
	if err := e.db.ExecTenant(ctx, qUpd, aUpd...); err != nil {
		return nil, err
	}
	rec.Status = finalStatus
	rec.Result = resPayload
	rec.DecidedBy = deciderName
	rec.DecidedAtUTC = nowUTC.Format(time.RFC3339)
	return &rec, nil
}
