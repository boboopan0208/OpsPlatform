package incident

import (
	"context"
	"fmt"
	"strings"
	"time"
)

// AIAssistInput configures grounded AI summarization, field polishing, or Ask OpsAI queries.
type AIAssistInput struct {
	Action string // SUMMARIZE | POLISH | ASK
	Field  string // title | description | resolutionNote (for POLISH)
	Text   string // current user text (for POLISH) or prompt (for ASK)
	Locale string // zh-CN | en-US
}

// AIAssistResult returns structured, evidence-grounded AI suggestions ready for 1-click apply.
type AIAssistResult struct {
	Action        string   `json:"action"`
	Field         string   `json:"field,omitempty"`
	ResultText    string   `json:"resultText"`
	BulletPoints  []string `json:"bulletPoints"`
	GroundedFacts []string `json:"groundedFacts"`
	EngineMode    string   `json:"engineMode"`
	GeneratedUTC  string   `json:"generatedUtc"`
}

// AIAssist provides grounded incident summarization, ITIL field polishing (title/description/resolutionNote),
// and contextual Ask OpsAI guidance using live incident + SLA + CMDB topology facts.
func (s *Service) AIAssist(ctx context.Context, incidentID int64, in AIAssistInput, nowUTC time.Time) (*AIAssistResult, error) {
	detail, err := s.GetDetail(ctx, incidentID)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}

	inc := detail.Incident
	isEn := strings.EqualFold(strings.TrimSpace(in.Locale), "en-US")
	action := strings.ToUpper(strings.TrimSpace(in.Action))
	if action == "" {
		action = "SUMMARIZE"
	}

	facts := []string{
		fmt.Sprintf("Ticket %s [%s / %s]", inc.TicketNo, inc.Priority, inc.State),
	}
	if inc.SLA != nil {
		facts = append(facts, fmt.Sprintf("SLA %s (v%d, elapsed %dm / target %dm)",
			inc.SLA.Status, inc.SLA.TimerVersion, inc.SLA.ElapsedWorkSeconds/60, inc.SLA.TargetSeconds/60))
	}
	if detail.LinkedCI != nil {
		facts = append(facts, fmt.Sprintf("CMDB CI %s (%d upstream services impacted)", detail.LinkedCI.CICode, detail.LinkedCI.UpstreamCount))
	}

	switch action {
	case "POLISH":
		return polishField(detail, strings.TrimSpace(in.Field), strings.TrimSpace(in.Text), isEn, facts, nowUTC), nil
	case "ASK":
		return answerOpsAI(detail, strings.TrimSpace(in.Text), isEn, facts, nowUTC), nil
	default:
		return summarizeIncident(detail, isEn, facts, nowUTC), nil
	}
}

func summarizeIncident(d *IncidentDetail, isEn bool, facts []string, nowUTC time.Time) *AIAssistResult {
	inc := d.Incident
	ciLineZh := "未关联配置项，建议先在 CMDB 拓扑绑定受影响核心 CI。"
	ciLineEn := "No primary CI bound yet; bind an affected CMDB CI to compute blast radius."
	if d.LinkedCI != nil {
		if len(d.LinkedCI.TopImpactedCode) > 0 {
			ciLineZh = fmt.Sprintf("核心故障点位于 %s（%s），经拓扑闭包推演已波及上游 %d 个关联节点（%s）。",
				d.LinkedCI.CICode, d.LinkedCI.Name.ZhCN, d.LinkedCI.UpstreamCount, strings.Join(d.LinkedCI.TopImpactedCode, "、"))
			ciLineEn = fmt.Sprintf("Primary fault CI is %s (%s), impacting %d upstream services via topology closure (%s).",
				d.LinkedCI.CICode, d.LinkedCI.Name.EnUS, d.LinkedCI.UpstreamCount, strings.Join(d.LinkedCI.TopImpactedCode, ", "))
		} else {
			ciLineZh = fmt.Sprintf("已关联配置项 %s（%s），当前暂未检测到上游级联故障扩散。", d.LinkedCI.CICode, d.LinkedCI.Name.ZhCN)
			ciLineEn = fmt.Sprintf("Linked to CI %s (%s) with zero upstream cascading impact detected.", d.LinkedCI.CICode, d.LinkedCI.Name.EnUS)
		}
	}

	slaLineZh := "尚未绑定 SLA 计时器。"
	slaLineEn := "No SLA tracker attached."
	if inc.SLA != nil {
		pct := int64(0)
		if inc.SLA.TargetSeconds > 0 {
			pct = (inc.SLA.ElapsedWorkSeconds * 100) / inc.SLA.TargetSeconds
			if pct > 100 {
				pct = 100
			}
		}
		slaLineZh = fmt.Sprintf("当前 SLA 策略「%s」处于 %s 状态（进度 %d%%，剩余 %d 分钟，timer_version=v%d）。",
			inc.SLA.PolicyName.ZhCN, inc.SLA.Status, pct, inc.SLA.RemainingSeconds/60, inc.SLA.TimerVersion)
		slaLineEn = fmt.Sprintf("SLA policy '%s' is %s (%d%% elapsed, %d min remaining, timer_version=v%d).",
			inc.SLA.PolicyName.EnUS, inc.SLA.Status, pct, inc.SLA.RemainingSeconds/60, inc.SLA.TimerVersion)
	}

	latestNoteZh := "暂无工程师排查日志。"
	latestNoteEn := "No engineer activity notes recorded yet."
	if len(d.Activities) > 0 {
		latest := d.Activities[0]
		latestNoteZh = fmt.Sprintf("最新协同进展（%s）：%s", latest.ActorName, latest.Content)
		latestNoteEn = fmt.Sprintf("Latest update (%s): %s", latest.ActorName, latest.Content)
	}

	nextStepZh := "建议确认处置方案并记录根因，随后推进状态至「已解决」。"
	nextStepEn := "Confirm remediation steps, document root cause in Resolution Note, and advance to RESOLVED."
	if inc.State == StatePending {
		nextStepZh = "当前处于等待状态（SLA 已暂停），请跟进客户或业务方确认窗口后恢复处理。"
		nextStepEn = "Ticket is PENDING (SLA paused); follow up with the customer window and resume to IN_PROGRESS."
	} else if inc.Priority == "P1" {
		nextStepZh = "该单为 P1 重大故障，建议立即启动应急协同群并每 15 分钟同步客户业务影响面。"
		nextStepEn = "P1 Critical incident: convene War Room bridge and post customer status updates every 15 minutes."
	}

	if isEn {
		summary := fmt.Sprintf("[%s · %s] %s — Reported by %s (%s). %s %s %s",
			inc.TicketNo, inc.Priority, inc.Title, inc.CustomerName, inc.SiteRegion, ciLineEn, slaLineEn, nextStepEn)
		return &AIAssistResult{
			Action:        "SUMMARIZE",
			ResultText:    summary,
			BulletPoints:  []string{ciLineEn, slaLineEn, latestNoteEn, "Recommended Next Step: " + nextStepEn},
			GroundedFacts: facts,
			EngineMode:    "grounded-kernel-v1",
			GeneratedUTC:  nowUTC.Format(time.RFC3339),
		}
	}

	summary := fmt.Sprintf("【%s · %s】%s — 影响客户 %s（区域 %s）。%s %s %s",
		inc.TicketNo, inc.Priority, inc.Title, inc.CustomerName, inc.SiteRegion, ciLineZh, slaLineZh, nextStepZh)
	return &AIAssistResult{
		Action:        "SUMMARIZE",
		ResultText:    summary,
		BulletPoints:  []string{ciLineZh, slaLineZh, latestNoteZh, "建议下一步：" + nextStepZh},
		GroundedFacts: facts,
		EngineMode:    "grounded-kernel-v1",
		GeneratedUTC:  nowUTC.Format(time.RFC3339),
	}
}

func polishField(d *IncidentDetail, field, rawText string, isEn bool, facts []string, nowUTC time.Time) *AIAssistResult {
	inc := d.Incident
	ciTag := inc.PrimaryCICode
	if ciTag == "" && d.LinkedCI != nil {
		ciTag = d.LinkedCI.CICode
	}

	switch field {
	case "title":
		src := rawText
		if src == "" {
			src = inc.Title
		}
		src = strings.TrimSpace(strings.TrimSuffix(src, "。"))
		var polished string
		if isEn {
			if ciTag != "" && !strings.Contains(src, ciTag) {
				polished = fmt.Sprintf("[%s][%s] %s (%s)", inc.Priority, ciTag, src, inc.SiteRegion)
			} else {
				polished = fmt.Sprintf("[%s] %s — Service Impact", inc.Priority, src)
			}
		} else {
			if ciTag != "" && !strings.Contains(src, ciTag) {
				polished = fmt.Sprintf("【%s|%s】%s（%s）", inc.Priority, ciTag, src, inc.SiteRegion)
			} else if !strings.HasPrefix(src, "【") {
				polished = fmt.Sprintf("【%s事件】%s（影响区域：%s）", inc.Priority, src, inc.SiteRegion)
			} else {
				polished = src
			}
		}
		bullets := []string{"已按 ITIL 事件标题规范补充优先级、关联配置项及区域标签，便于控制台快速检索与分级处置。"}
		if isEn {
			bullets = []string{"Standardized with ITIL priority, CI identifier, and site tags for faster triage and console filtering."}
		}
		return &AIAssistResult{
			Action:        "POLISH",
			Field:         "title",
			ResultText:    polished,
			BulletPoints:  bullets,
			GroundedFacts: facts,
			EngineMode:    "grounded-kernel-v1",
			GeneratedUTC:  nowUTC.Format(time.RFC3339),
		}

	case "resolutionNote":
		src := rawText
		if src == "" {
			src = inc.ResolutionNote
		}
		ciRef := ciTag
		if ciRef == "" {
			ciRef = "受影响服务节点"
		}
		var polished string
		if isEn {
			body := src
			if body == "" {
				body = fmt.Sprintf("Isolated fault on %s, applied service mitigation, and verified end-to-end transaction latency returned to normal baseline.", ciRef)
			}
			polished = fmt.Sprintf("1. Root Cause: Fault isolated on %s under ticket %s.\n2. Remediation Action: %s\n3. Verification: Service health probes green and customer %s confirmed normal operation.",
				ciRef, inc.TicketNo, body, inc.CustomerName)
		} else {
			body := src
			if body == "" {
				body = fmt.Sprintf("已定位 %s 异常根因并执行限流/切流处置，业务指标恢复至正常基线。", ciRef)
			}
			polished = fmt.Sprintf("【根因定位】经排查确认故障源于 %s（关联单号 %s）。\n【处置措施】%s\n【恢复验证】核心服务健康探针与监控指标已恢复正常，客户（%s）业务验证通过。",
				ciRef, inc.TicketNo, body, inc.CustomerName)
		}
		bullets := []string{"已按「根因定位 → 处置措施 → 恢复验证」三段式闭环结构润色，可直接沉淀为知识库条目。"}
		if isEn {
			bullets = []string{"Structured into Root Cause → Remediation → Verification format suitable for knowledge base publication."}
		}
		return &AIAssistResult{
			Action:        "POLISH",
			Field:         "resolutionNote",
			ResultText:    polished,
			BulletPoints:  bullets,
			GroundedFacts: facts,
			EngineMode:    "grounded-kernel-v1",
			GeneratedUTC:  nowUTC.Format(time.RFC3339),
		}

	default: // description
		src := rawText
		if src == "" {
			src = inc.Description
		}
		impactStr := "待进一步确认上游影响面"
		if d.LinkedCI != nil && d.LinkedCI.UpstreamCount > 0 {
			impactStr = fmt.Sprintf("已关联配置项 %s，预估波及上游 %d 个服务节点（%s）",
				d.LinkedCI.CICode, d.LinkedCI.UpstreamCount, strings.Join(d.LinkedCI.TopImpactedCode, "、"))
		}
		var polished string
		if isEn {
			polished = fmt.Sprintf("[Symptom] %s\n[Affected Scope] Customer: %s | Region: %s | CI: %s\n[Immediate Action] Assigned to %s (%s) under %s priority SLA.",
				src, inc.CustomerName, inc.SiteRegion, ciTag, inc.AssigneeName.EnUS, inc.SupportGroupName.EnUS, inc.Priority)
		} else {
			polished = fmt.Sprintf("【故障现象】%s\n【影响范围】客户：%s｜区域：%s｜%s。\n【处置状态】当前优先级 %s，由 %s（%s）跟进排查中。",
				src, inc.CustomerName, inc.SiteRegion, impactStr, inc.Priority, inc.AssigneeName.ZhCN, inc.SupportGroupName.ZhCN)
		}
		bullets := []string{"已结构化梳理「故障现象 / 影响范围 / 处置状态」，并自动融合 CMDB 拓扑影响面证据。"}
		if isEn {
			bullets = []string{"Reorganized into Symptom / Affected Scope / Immediate Action with verified CMDB blast-radius facts."}
		}
		return &AIAssistResult{
			Action:        "POLISH",
			Field:         "description",
			ResultText:    polished,
			BulletPoints:  bullets,
			GroundedFacts: facts,
			EngineMode:    "grounded-kernel-v1",
			GeneratedUTC:  nowUTC.Format(time.RFC3339),
		}
	}
}

func answerOpsAI(d *IncidentDetail, prompt string, isEn bool, facts []string, nowUTC time.Time) *AIAssistResult {
	lower := strings.ToLower(prompt)
	if strings.Contains(lower, "customer") || strings.Contains(lower, "客户") || strings.Contains(lower, "安抚") {
		msg := fmt.Sprintf("尊敬的 %s 您好：关于您反馈的「%s」（单号 %s），我们的 %s 团队正在全力排查处理（当前状态：%s）。目前进展顺利，如有进一步恢复节点我们将第一时间同步您。",
			d.Incident.CustomerName, d.Incident.Title, d.Incident.TicketNo, d.Incident.SupportGroupName.ZhCN, d.Incident.State)
		if isEn {
			msg = fmt.Sprintf("Dear %s, our %s team is actively resolving '%s' (%s, status: %s). We will share the next milestone update shortly.",
				d.Incident.CustomerName, d.Incident.SupportGroupName.EnUS, d.Incident.Title, d.Incident.TicketNo, d.Incident.State)
		}
		return &AIAssistResult{
			Action:        "ASK",
			ResultText:    msg,
			BulletPoints:  []string{"客户沟通草稿已生成，可直接复制发送至活动日志（公开回复）。"},
			GroundedFacts: facts,
			EngineMode:    "grounded-kernel-v1",
			GeneratedUTC:  nowUTC.Format(time.RFC3339),
		}
	}
	if strings.Contains(lower, "resol") || strings.Contains(lower, "解决") || strings.Contains(lower, "方案") {
		res := polishField(d, "resolutionNote", d.Incident.ResolutionNote, isEn, facts, nowUTC)
		res.Action = "ASK"
		return res
	}
	res := summarizeIncident(d, isEn, facts, nowUTC)
	res.Action = "ASK"
	return res
}
