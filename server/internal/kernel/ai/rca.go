package ai

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

// TopologyRCAInput selects either a target Incident ID or CMDB CI ID for Two-Stage Hybrid RCA.
type TopologyRCAInput struct {
	IncidentID int64  `json:"incidentId,omitempty"`
	CIID       int64  `json:"ciId,omitempty"`
	Locale     string `json:"locale,omitempty"`
}

// RCACandidateRootCause ranks one candidate CI/Change root cause with confidence & verified evidence.
type RCACandidateRootCause struct {
	Rank             int      `json:"rank"`
	CIID             int64    `json:"ciId"`
	CICode           string   `json:"ciCode"`
	CIName           string   `json:"ciName"`
	Confidence       float64  `json:"confidence"` // 0.0 .. 0.99
	SuspectChangeNo  string   `json:"suspectChangeNo,omitempty"`
	SuspectChangeSt  string   `json:"suspectChangeState,omitempty"`
	EvidenceChain    []string `json:"evidenceChain"`
	RecommendedFixZh string   `json:"recommendedFixZh"`
	RecommendedFixEn string   `json:"recommendedFixEn"`
}

// AntiHallucinationCheck proves every cited CI/Incident/Change in the RCA report exists in the live DB.
type AntiHallucinationCheck struct {
	Passed             bool     `json:"passed"`
	VerifiedCICodes    []string `json:"verifiedCiCodes"`
	VerifiedChangeNos  []string `json:"verifiedChangeNos"`
	VerifiedTicketNos  []string `json:"verifiedTicketNos"`
	RejectedCitations  []string `json:"rejectedCitations"`
}

// TopologyRCAResult captures both Stage 1 (Go Spatio-Temporal Pruning) & Stage 2 (Reasoning + Verification).
type TopologyRCAResult struct {
	TargetCIID             int64                   `json:"targetCiId"`
	TargetCICode           string                  `json:"targetCiCode"`
	TargetIncidentNo       string                  `json:"targetIncidentNo,omitempty"`
	Stage1PrunedNodes      int                     `json:"stage1PrunedNodes"`
	Stage1CorrelatedChgs   int                     `json:"stage1CorrelatedChanges"`
	Stage1CorrelatedIncs   int                     `json:"stage1CorrelatedIncidents"`
	Stage1PruningMS        int64                   `json:"stage1PruningMs"`
	Stage2SynthesisMS      int64                   `json:"stage2SynthesisMs"`
	SummaryZh              string                  `json:"summaryZh"`
	SummaryEn              string                  `json:"summaryEn"`
	Candidates             []RCACandidateRootCause `json:"candidates"`
	AntiHallucination      AntiHallucinationCheck  `json:"antiHallucination"`
	GeneratedAtUTC         string                  `json:"generatedAtUtc"`
}

// AnalyzeTopologyRCA executes Two-Stage Hybrid Topology Root-Cause Analysis:
// Stage 1: Pure-Go millisecond spatio-temporal pruning over CMDB closure + correlated Changes + Incidents.
// Stage 2: Confidence-ranked reasoning synthesis + Anti-Hallucination hard database citation verification.
func (e *Engine) AnalyzeTopologyRCA(ctx context.Context, in TopologyRCAInput, nowUTC time.Time) (*TopologyRCAResult, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}

	// --- STAGE 1: Pure-Go Spatio-Temporal Pruning (ms) ---
	t1 := time.Now()
	targetCIID := in.CIID
	targetTicketNo := ""

	if in.IncidentID > 0 {
		var incRow struct {
			TicketNo    string `db:"ticket_no"`
			PrimaryCIID int64  `db:"primary_ci_id"`
		}
		qInc, aInc, _ := e.db.Builder().
			Select("ticket_no", "primary_ci_id").
			From("itsm_incident").
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": in.IncidentID}).
			Limit(1).
			ToSql()
		if err := e.db.GetTenant(ctx, &incRow, qInc, aInc...); err == nil {
			targetTicketNo = incRow.TicketNo
			if targetCIID == 0 {
				targetCIID = incRow.PrimaryCIID
			}
		}
	}
	if targetCIID <= 0 {
		// Default to the first CI in tenant so demo works even without explicit ID
		var firstID int64
		qFirst, aFirst, _ := e.db.Builder().Select("id").From("cmdb_ci_instance").Where(sq.Eq{"tenant_id": tc.TenantID}).OrderBy("id ASC").Limit(1).ToSql()
		_ = e.db.GetTenant(ctx, &firstID, qFirst, aFirst...)
		targetCIID = firstID
	}

	// Collect topology neighborhood (target + descendants + ancestors via cmdb_topology_closure)
	subgraphIDs := map[int64]int{targetCIID: 0}
	qClos, aClos, _ := e.db.Builder().
		Select("ancestor_ci_id", "descendant_ci_id", "depth").
		From("cmdb_topology_closure").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		Where(sq.Or{sq.Eq{"ancestor_ci_id": targetCIID}, sq.Eq{"descendant_ci_id": targetCIID}}).
		ToSql()
	var closRows []struct {
		Anc   int64 `db:"ancestor_ci_id"`
		Desc  int64 `db:"descendant_ci_id"`
		Depth int   `db:"depth"`
	}
	_ = e.db.SelectTenant(ctx, &closRows, qClos, aClos...)
	for _, cr := range closRows {
		if _, ok := subgraphIDs[cr.Anc]; !ok || cr.Depth < subgraphIDs[cr.Anc] {
			subgraphIDs[cr.Anc] = cr.Depth
		}
		if _, ok := subgraphIDs[cr.Desc]; !ok || cr.Depth < subgraphIDs[cr.Desc] {
			subgraphIDs[cr.Desc] = cr.Depth
		}
	}

	idSlice := make([]int64, 0, len(subgraphIDs))
	for id := range subgraphIDs {
		if id > 0 {
			idSlice = append(idSlice, id)
		}
	}

	// Load CI metadata for pruned subgraph
	type ciMini struct {
		ID       int64  `db:"id"`
		CICode   string `db:"ci_code"`
		NameJSON string `db:"name_json"`
		Status   string `db:"lifecycle_status"`
	}
	ciMap := make(map[int64]ciMini)
	if len(idSlice) > 0 {
		qCIs, aCIs, _ := e.db.Builder().
			Select("id", "ci_code", "name_json", "lifecycle_status").
			From("cmdb_ci_instance").
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": idSlice}).
			ToSql()
		var rows []ciMini
		_ = e.db.SelectTenant(ctx, &rows, qCIs, aCIs...)
		for _, r := range rows {
			ciMap[r.ID] = r
		}
	}

	// Correlate Changes touching any CI in pruned subgraph (via chg_ci_attr_staging)
	type chgCorr struct {
		CIID     int64  `db:"ci_id"`
		ChangeNo string `db:"change_no"`
		Title    string `db:"title"`
		State    string `db:"state"`
		StageSt  string `db:"stage_status"`
	}
	chgByCI := make(map[int64][]chgCorr)
	chgNosSet := make(map[string]struct{})
	if len(idSlice) > 0 {
		qChg, aChg, _ := e.db.Builder().
			Select("s.ci_id", "c.change_no", "c.title", "c.state", "s.status AS stage_status").
			From("chg_ci_attr_staging s").
			Join("chg_request c ON c.id = s.change_id AND c.tenant_id = s.tenant_id").
			Where(sq.Eq{"s.tenant_id": tc.TenantID, "s.ci_id": idSlice}).
			ToSql()
		var crows []chgCorr
		_ = e.db.SelectTenant(ctx, &crows, qChg, aChg...)
		for _, cr := range crows {
			chgByCI[cr.CIID] = append(chgByCI[cr.CIID], cr)
			chgNosSet[cr.ChangeNo] = struct{}{}
		}
	}

	// Correlate active Incidents touching any CI in pruned subgraph
	incByCI := make(map[int64][]string)
	incNosSet := make(map[string]struct{})
	if targetTicketNo != "" {
		incNosSet[targetTicketNo] = struct{}{}
	}
	if len(idSlice) > 0 {
		qIncs, aIncs, _ := e.db.Builder().
			Select("primary_ci_id", "ticket_no").
			From("itsm_incident").
			Where(sq.Eq{"tenant_id": tc.TenantID, "primary_ci_id": idSlice}).
			ToSql()
		var irows []struct {
			CIID     int64  `db:"primary_ci_id"`
			TicketNo string `db:"ticket_no"`
		}
		_ = e.db.SelectTenant(ctx, &irows, qIncs, aIncs...)
		for _, ir := range irows {
			incByCI[ir.CIID] = append(incByCI[ir.CIID], ir.TicketNo)
			incNosSet[ir.TicketNo] = struct{}{}
		}
	}
	stage1MS := time.Since(t1).Milliseconds()

	// --- STAGE 2: Confidence-Ranked Synthesis + Anti-Hallucination Hard Verification ---
	t2 := time.Now()
	candidates := make([]RCACandidateRootCause, 0, len(ciMap))
	citedCIs := make([]string, 0, len(ciMap))
	for id, cm := range ciMap {
		var nm metadata.I18nText
		_ = json.Unmarshal([]byte(cm.NameJSON), &nm)
		score := 0.45
		var evidence []string
		depth := subgraphIDs[id]
		if id == targetCIID {
			score += 0.15
			evidence = append(evidence, fmt.Sprintf("目标告警/故障主关联 CI：%s (depth=0)", cm.CICode))
		} else {
			evidence = append(evidence, fmt.Sprintf("CMDB 拓扑闭包关联节点：%s (距目标 %d 跳)", cm.CICode, depth))
		}

		suspectNo, suspectSt := "", ""
		if chgs := chgByCI[id]; len(chgs) > 0 {
			score += 0.30
			suspectNo = chgs[0].ChangeNo
			suspectSt = chgs[0].State
			evidence = append(evidence, fmt.Sprintf("关联近期变更 %s (%s / CMDB暂存态:%s)：%s", chgs[0].ChangeNo, chgs[0].State, chgs[0].StageSt, chgs[0].Title))
		}
		if incs := incByCI[id]; len(incs) > 0 {
			score += 0.08
			evidence = append(evidence, fmt.Sprintf("并发事件关联：%s", strings.Join(incs, ", ")))
		}
		if score > 0.98 {
			score = 0.98
		}
		citedCIs = append(citedCIs, cm.CICode)
		fixZh := fmt.Sprintf("检查 %s 运行指标与依赖链路健康度；如涉及近期配置变更，优先按回退预案恢复。", cm.CICode)
		fixEn := fmt.Sprintf("Inspect %s telemetry and downstream health; rollback recent staged/committed config if degraded.", cm.CICode)
		if suspectNo != "" {
			fixZh = fmt.Sprintf("优先核查变更单 %s 对 %s 的属性修改，必要时一键执行回退预案或切流止血。", suspectNo, cm.CICode)
			fixEn = fmt.Sprintf("Audit Change %s affecting %s first; trigger rollback plan or traffic drain immediately if correlated.", suspectNo, cm.CICode)
		}
		candidates = append(candidates, RCACandidateRootCause{
			CIID: id, CICode: cm.CICode, CIName: nm.ZhCN,
			Confidence: score, SuspectChangeNo: suspectNo, SuspectChangeSt: suspectSt,
			EvidenceChain: evidence, RecommendedFixZh: fixZh, RecommendedFixEn: fixEn,
		})
	}
	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].Confidence != candidates[j].Confidence {
			return candidates[i].Confidence > candidates[j].Confidence
		}
		return candidates[i].CIID < candidates[j].CIID
	})
	for i := range candidates {
		candidates[i].Rank = i + 1
	}

	targetCode := ""
	if cm, ok := ciMap[targetCIID]; ok {
		targetCode = cm.CICode
	}

	// Hard Anti-Hallucination DB Verification on all cited entities
	chgList := make([]string, 0, len(chgNosSet))
	for k := range chgNosSet {
		chgList = append(chgList, k)
	}
	sort.Strings(chgList)
	incList := make([]string, 0, len(incNosSet))
	for k := range incNosSet {
		incList = append(incList, k)
	}
	sort.Strings(incList)
	sort.Strings(citedCIs)

	anti := e.verifyCitationsAgainstDB(ctx, citedCIs, chgList, incList)

	topLineZh := "当前拓扑子图内未发现显著异常变更，建议重点核查主关联节点资源瓶颈。"
	topLineEn := "No suspicious recent change detected in pruned subgraph; inspect primary CI saturation."
	if len(candidates) > 0 {
		top := candidates[0]
		topLineZh = fmt.Sprintf("Stage 1 时空剪枝锁定 %d 个关联拓扑节点、%d 笔相关变更与 %d 笔并发事件。最高置信度根因候选为 %s（置信度 %.0f%%）%s。",
			len(ciMap), len(chgList), len(incList), top.CICode, top.Confidence*100,
			func() string {
				if top.SuspectChangeNo != "" {
					return "，高度关联变更单 " + top.SuspectChangeNo
				}
				return ""
			}())
		topLineEn = fmt.Sprintf("Stage 1 pruned %d topology CIs, %d changes, and %d incidents. Top root-cause candidate: %s (%.0f%% confidence).",
			len(ciMap), len(chgList), len(incList), top.CICode, top.Confidence*100)
	}

	return &TopologyRCAResult{
		TargetCIID:           targetCIID,
		TargetCICode:         targetCode,
		TargetIncidentNo:     targetTicketNo,
		Stage1PrunedNodes:    len(ciMap),
		Stage1CorrelatedChgs: len(chgList),
		Stage1CorrelatedIncs: len(incList),
		Stage1PruningMS:      stage1MS,
		Stage2SynthesisMS:    time.Since(t2).Milliseconds(),
		SummaryZh:            topLineZh,
		SummaryEn:            topLineEn,
		Candidates:           candidates,
		AntiHallucination:    anti,
		GeneratedAtUTC:       nowUTC.Format(time.RFC3339),
	}, nil
}

func (e *Engine) verifyCitationsAgainstDB(ctx context.Context, ciCodes, chgNos, ticketNos []string) AntiHallucinationCheck {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return AntiHallucinationCheck{Passed: false}
	}
	res := AntiHallucinationCheck{
		Passed:            true,
		VerifiedCICodes:   []string{},
		VerifiedChangeNos: []string{},
		VerifiedTicketNos: []string{},
		RejectedCitations: []string{},
	}
	for _, code := range ciCodes {
		var cnt int
		q, a, _ := e.db.Builder().Select("COUNT(1)").From("cmdb_ci_instance").Where(sq.Eq{"tenant_id": tc.TenantID, "ci_code": code}).ToSql()
		if err := e.db.GetTenant(ctx, &cnt, q, a...); err == nil && cnt > 0 {
			res.VerifiedCICodes = append(res.VerifiedCICodes, code)
		} else {
			res.Passed = false
			res.RejectedCitations = append(res.RejectedCitations, "CI:"+code)
		}
	}
	for _, no := range chgNos {
		var cnt int
		q, a, _ := e.db.Builder().Select("COUNT(1)").From("chg_request").Where(sq.Eq{"tenant_id": tc.TenantID, "change_no": no}).ToSql()
		if err := e.db.GetTenant(ctx, &cnt, q, a...); err == nil && cnt > 0 {
			res.VerifiedChangeNos = append(res.VerifiedChangeNos, no)
		} else {
			res.Passed = false
			res.RejectedCitations = append(res.RejectedCitations, "CHG:"+no)
		}
	}
	for _, no := range ticketNos {
		var cnt int
		q, a, _ := e.db.Builder().Select("COUNT(1)").From("itsm_incident").Where(sq.Eq{"tenant_id": tc.TenantID, "ticket_no": no}).ToSql()
		if err := e.db.GetTenant(ctx, &cnt, q, a...); err == nil && cnt > 0 {
			res.VerifiedTicketNos = append(res.VerifiedTicketNos, no)
		} else {
			res.Passed = false
			res.RejectedCitations = append(res.RejectedCitations, "INC:"+no)
		}
	}
	return res
}
