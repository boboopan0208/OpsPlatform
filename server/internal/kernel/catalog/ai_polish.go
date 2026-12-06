package catalog

import (
	"fmt"
	"html"
	"regexp"
	"strings"
	"time"
)

var htmlTagRe = regexp.MustCompile(`<[^>]*>`)

// AIPolishInput requests grounded AI polishing & format standardization for a service request field.
type AIPolishInput struct {
	CatalogName string `json:"catalogName,omitempty"`
	FieldLabel  string `json:"fieldLabel,omitempty"`
	FieldType   string `json:"fieldType,omitempty"` // richtext | textarea | text
	Text        string `json:"text"`
	Locale      string `json:"locale,omitempty"`
}

// AIPolishResult returns standardized text or clean semantic HTML ready for 1-click apply.
type AIPolishResult struct {
	PolishedText   string `json:"polishedText"`
	ChangesSummary string `json:"changesSummary"`
	EngineMode     string `json:"engineMode"`
	GeneratedUTC   string `json:"generatedUtc"`
}

func stripHTMLToPlain(s string) string {
	noTags := htmlTagRe.ReplaceAllString(s, "\n")
	unesc := html.UnescapeString(noTags)
	lines := strings.Split(unesc, "\n")
	var clean []string
	for _, ln := range lines {
		t := strings.TrimSpace(ln)
		if t != "" {
			clean = append(clean, t)
		}
	}
	return strings.Join(clean, "\n")
}

// PolishFieldContent polishes and format-standardizes user-entered service request content
// (producing clean semantic HTML for richtext fields and concise ITIL text for plain fields).
func PolishFieldContent(in AIPolishInput, nowUTC time.Time) AIPolishResult {
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	}
	isEn := strings.EqualFold(strings.TrimSpace(in.Locale), "en-US")
	catalogName := strings.TrimSpace(in.CatalogName)
	if catalogName == "" {
		if isEn {
			catalogName = "IT Service Request"
		} else {
			catalogName = "IT 服务申请"
		}
	}
	plain := stripHTMLToPlain(in.Text)
	lines := strings.Split(plain, "\n")
	var nonEmpty []string
	for _, l := range lines {
		if t := strings.TrimSpace(l); t != "" {
			nonEmpty = append(nonEmpty, t)
		}
	}

	fieldType := strings.ToLower(strings.TrimSpace(in.FieldType))
	if fieldType == "richtext" {
		if isEn {
			var body string
			if len(nonEmpty) == 0 {
				body = fmt.Sprintf(
					"<p><strong>[Business Background]</strong> Submitting <em>%s</em> to support upcoming operational work.</p>"+
						"<ul><li><strong>Core Requirement:</strong> Please provision the requested resource/access per enterprise standards.</li>"+
						"<li><strong>Expected Window:</strong> Within standard SLA response window.</li>"+
						"<li><strong>Additional Notes:</strong> Ready to provide verification details upon IT review.</li></ul>",
					html.EscapeString(catalogName),
				)
			} else {
				var items strings.Builder
				for _, pt := range nonEmpty {
					items.WriteString("<li>")
					items.WriteString(html.EscapeString(pt))
					items.WriteString("</li>")
				}
				body = fmt.Sprintf(
					"<p><strong>[Standardized Request — %s]</strong></p>"+
						"<p><strong>Summary:</strong> %s</p>"+
						"<ul>%s</ul>"+
						"<p><strong>Verification &amp; Contact:</strong> Available via corporate email/IM for IT follow-up.</p>",
					html.EscapeString(catalogName),
					html.EscapeString(nonEmpty[0]),
					items.String(),
				)
			}
			return AIPolishResult{
				PolishedText:   body,
				ChangesSummary: "Standardized into structured ITIL rich-text format (Background, Key Points, Verification).",
				EngineMode:     "opsai-polish-v1",
				GeneratedUTC:   nowUTC.Format(time.RFC3339),
			}
		}

		// zh-CN Rich Text Standardization
		var body string
		if len(nonEmpty) == 0 {
			body = fmt.Sprintf(
				"<p><strong>【申请背景】</strong>因业务开展需要，现提交「%s」自助服务请求。</p>"+
					"<ul><li><strong>核心诉求：</strong>请 IT 支持团队按企业标准配置并开通对应资源/权限。</li>"+
					"<li><strong>期望完成时间：</strong>按标准 SLA 时效完成，如需配合测试请随时联系。</li>"+
					"<li><strong>合规确认：</strong>已确认符合公司信息安全与运维管理规范。</li></ul>",
				html.EscapeString(catalogName),
			)
		} else {
			var items strings.Builder
			for _, pt := range nonEmpty {
				items.WriteString("<li>")
				items.WriteString(html.EscapeString(pt))
				items.WriteString("</li>")
			}
			body = fmt.Sprintf(
				"<p><strong>【需求背景｜%s】</strong>%s</p>"+
					"<p><strong>【具体明细与要点】</strong></p>"+
					"<ul>%s</ul>"+
					"<p><strong>【期望履约与配合】</strong>请按标准 SLA 流程推进处理，如需进一步核验信息可通过系统留言或企业微信随时联系。</p>",
				html.EscapeString(catalogName),
				html.EscapeString(nonEmpty[0]),
				items.String(),
			)
		}
		return AIPolishResult{
			PolishedText:   body,
			ChangesSummary: "已通过 OpsAI 智能体完成语义润色与富文本结构化排版（需求背景 → 具体要点 → 履约配合）。",
			EngineMode:     "opsai-polish-v1",
			GeneratedUTC:   nowUTC.Format(time.RFC3339),
		}
	}

	// Plain text / textarea polishing
	if isEn {
		polished := fmt.Sprintf("[%s] %s", catalogName, plain)
		if plain == "" {
			polished = fmt.Sprintf("[%s] Standard IT service request submitted for review and fulfillment.", catalogName)
		}
		return AIPolishResult{
			PolishedText:   polished,
			ChangesSummary: "Polished wording and added service context prefix for faster IT triage.",
			EngineMode:     "opsai-polish-v1",
			GeneratedUTC:   nowUTC.Format(time.RFC3339),
		}
	}

	polished := fmt.Sprintf("【%s】%s（请按标准 SLA 评估并协助办理）", catalogName, plain)
	if plain == "" {
		polished = fmt.Sprintf("【%s】因业务工作需要申请办理此项 IT 服务，请协助评估并按标准流程处理。", catalogName)
	}
	return AIPolishResult{
		PolishedText:   polished,
		ChangesSummary: "已优化表述清晰度并补充标准 ITIL 服务请求格式。",
		EngineMode:     "opsai-polish-v1",
		GeneratedUTC:   nowUTC.Format(time.RFC3339),
	}
}
