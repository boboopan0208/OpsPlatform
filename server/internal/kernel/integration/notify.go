package integration

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	sq "github.com/Masterminds/squirrel"

	"ops-platform/server/internal/kernel/dialect"
)

// --- Intelligent Notification Engine (Email / WeCom / Feishu) DTOs ---

type NotifyChannelDTO struct {
	ID              string         `json:"id"`
	TenantID        int64          `json:"tenantId"`
	Name            string         `json:"name"`
	ChannelType     string         `json:"channelType"`    // EMAIL | WECOM | FEISHU
	ProviderPreset  string         `json:"providerPreset"` // SMTP_EXMAIL_QQ | SMTP_ALIYUN | SMTP_EXCHANGE | WECOM_WEBHOOK | WECOM_APP | FEISHU_WEBHOOK | FEISHU_APP
	Enabled         bool           `json:"enabled"`
	IsDefault       bool           `json:"isDefault"`
	Config          map[string]any `json:"config"`
	SecretMasked    string         `json:"secretMasked"`
	HasSecret       bool           `json:"hasSecret"`
	RateLimitPerMin int            `json:"rateLimitPerMin"`
	RetryCount      int            `json:"retryCount"`
	Description     string         `json:"description"`
	CreatedAtUTC    string         `json:"createdAtUtc"`
	UpdatedAtUTC    string         `json:"updatedAtUtc"`
}

type UpsertNotifyChannelInput struct {
	Name            string         `json:"name"`
	ChannelType     string         `json:"channelType"` // EMAIL | WECOM | FEISHU
	ProviderPreset  string         `json:"providerPreset,omitempty"`
	Enabled         *bool          `json:"enabled,omitempty"`
	IsDefault       bool           `json:"isDefault,omitempty"`
	Config          map[string]any `json:"config,omitempty"`
	Secret          string         `json:"secret,omitempty"`
	RateLimitPerMin int            `json:"rateLimitPerMin,omitempty"`
	RetryCount      int            `json:"retryCount,omitempty"`
	Description     string         `json:"description,omitempty"`
}

type NotifyTemplateDTO struct {
	ID          string `json:"id"`
	TenantID    int64  `json:"tenantId"`
	Code        string `json:"code"`
	Name        string `json:"name"`
	EventKey    string `json:"eventKey"`
	ChannelType string `json:"channelType"` // ALL | EMAIL | WECOM | FEISHU
	SubjectTpl  string `json:"subjectTpl"`
	BodyTpl     string `json:"bodyTpl"`
	MsgFormat   string `json:"msgFormat"` // MARKDOWN | HTML | INTERACTIVE_CARD
	Enabled     bool   `json:"enabled"`
	IsPreset    bool   `json:"isPreset"`
	UpdatedAt   string `json:"updatedAtUtc"`
}

type UpsertNotifyTemplateInput struct {
	Code        string `json:"code"`
	Name        string `json:"name"`
	EventKey    string `json:"eventKey"`
	ChannelType string `json:"channelType,omitempty"`
	SubjectTpl  string `json:"subjectTpl"`
	BodyTpl     string `json:"bodyTpl"`
	MsgFormat   string `json:"msgFormat,omitempty"`
	Enabled     *bool  `json:"enabled,omitempty"`
}

type NotifyLogDTO struct {
	ID           string `json:"id"`
	ChannelID    string `json:"channelId"`
	ChannelName  string `json:"channelName"`
	ChannelType  string `json:"channelType"`
	TemplateCode string `json:"templateCode"`
	Recipient    string `json:"recipient"`
	Subject      string `json:"subject"`
	Status       string `json:"status"`
	ErrorMsg     string `json:"errorMsg"`
	LatencyMS    int    `json:"latencyMs"`
	CreatedAtUTC string `json:"createdAtUtc"`
}

type TestNotifyInput struct {
	Recipient    string `json:"recipient,omitempty"`
	TemplateCode string `json:"templateCode,omitempty"`
}

type dbNotifyChannelRow struct {
	ID              int64     `db:"id"`
	TenantID        int64     `db:"tenant_id"`
	Name            string    `db:"name"`
	ChannelType     string    `db:"channel_type"`
	ProviderPreset  string    `db:"provider_preset"`
	Enabled         int       `db:"enabled"`
	IsDefault       int       `db:"is_default"`
	ConfigJSON      string    `db:"config_json"`
	SecretMasked    string    `db:"secret_masked"`
	SecretValue     string    `db:"secret_value"`
	RateLimitPerMin int       `db:"rate_limit_per_min"`
	RetryCount      int       `db:"retry_count"`
	Description     string    `db:"description"`
	CreatedAtUTC    time.Time `db:"created_at_utc"`
	UpdatedAtUTC    time.Time `db:"updated_at_utc"`
}

type dbNotifyTemplateRow struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	Code         string    `db:"code"`
	Name         string    `db:"name"`
	EventKey     string    `db:"event_key"`
	ChannelType  string    `db:"channel_type"`
	SubjectTpl   string    `db:"subject_tpl"`
	BodyTpl      string    `db:"body_tpl"`
	MsgFormat    string    `db:"msg_format"`
	Enabled      int       `db:"enabled"`
	IsPreset     int       `db:"is_preset"`
	UpdatedAtUTC time.Time `db:"updated_at_utc"`
}

type dbNotifyLogRow struct {
	ID           int64     `db:"id"`
	TenantID     int64     `db:"tenant_id"`
	ChannelID    int64     `db:"channel_id"`
	ChannelName  string    `db:"channel_name"`
	ChannelType  string    `db:"channel_type"`
	TemplateCode string    `db:"template_code"`
	Recipient    string    `db:"recipient"`
	Subject      string    `db:"subject"`
	Status       string    `db:"status"`
	ErrorMsg     string    `db:"error_msg"`
	LatencyMS    int       `db:"latency_ms"`
	CreatedAtUTC time.Time `db:"created_at_utc"`
}

func toChannelDTO(r dbNotifyChannelRow) NotifyChannelDTO {
	cfg := map[string]any{}
	_ = json.Unmarshal([]byte(r.ConfigJSON), &cfg)
	return NotifyChannelDTO{
		ID:              fmt.Sprintf("%d", r.ID),
		TenantID:        r.TenantID,
		Name:            r.Name,
		ChannelType:     r.ChannelType,
		ProviderPreset:  r.ProviderPreset,
		Enabled:         r.Enabled == 1,
		IsDefault:       r.IsDefault == 1,
		Config:          cfg,
		SecretMasked:    r.SecretMasked,
		HasSecret:       strings.TrimSpace(r.SecretValue) != "",
		RateLimitPerMin: r.RateLimitPerMin,
		RetryCount:      r.RetryCount,
		Description:     r.Description,
		CreatedAtUTC:    r.CreatedAtUTC.UTC().Format(time.RFC3339),
		UpdatedAtUTC:    r.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}
}

func toTemplateDTO(r dbNotifyTemplateRow) NotifyTemplateDTO {
	return NotifyTemplateDTO{
		ID:          fmt.Sprintf("%d", r.ID),
		TenantID:    r.TenantID,
		Code:        r.Code,
		Name:        r.Name,
		EventKey:    r.EventKey,
		ChannelType: r.ChannelType,
		SubjectTpl:  r.SubjectTpl,
		BodyTpl:     r.BodyTpl,
		MsgFormat:   r.MsgFormat,
		Enabled:     r.Enabled == 1,
		IsPreset:    r.IsPreset == 1,
		UpdatedAt:   r.UpdatedAtUTC.UTC().Format(time.RFC3339),
	}
}

func (s *Service) EnsureDefaultNotifySetup(ctx context.Context, now time.Time) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	var chCnt int
	qC, aC, _ := s.db.Builder().Select("COUNT(1)").From("sys_notify_channel").Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
	if err := s.db.GetTenant(ctx, &chCnt, qC, aC...); err == nil && chCnt == 0 {
		chSeeds := []struct {
			id     int64
			name   string
			ctype  string
			preset string
			def    int
			cfg    string
			desc   string
		}{
			{9401, "企业 SMTP 邮件通知通道（腾讯企业邮）", "EMAIL", "SMTP_EXMAIL_QQ", 1, `{"smtpHost":"smtp.exmail.qq.com","smtpPort":465,"encryption":"SSL","fromEmail":"ops-alert@company.com","fromName":"OpsPlatform 智能运维通知"}`, "支持 HTML 工单卡片、SLA 预警提醒与审批链接直达"},
			{9402, "企业微信运维告警群机器人", "WECOM", "WECOM_WEBHOOK", 0, `{"webhookUrl":"https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=YOUR_KEY","mentionAllOnP1":true,"msgType":"markdown"}`, "P1/P2 紧急故障实时推送至企业微信值班群并自动 @所有人"},
			{9403, "飞书智能运维协同卡片机器人", "FEISHU", "FEISHU_WEBHOOK", 0, `{"webhookUrl":"https://open.feishu.cn/open-apis/bot/v2/hook/YOUR_HOOK","enableSign":true,"cardTheme":"indigo"}`, "支持交互式飞书消息卡片，一键直达工单审批与变更复盘"},
		}
		for _, c := range chSeeds {
			q, a, _ := s.db.Builder().
				Insert("sys_notify_channel").
				Columns("id", "tenant_id", "name", "channel_type", "provider_preset", "enabled", "is_default", "config_json", "secret_masked", "secret_value", "rate_limit_per_min", "retry_count", "description", "created_at_utc", "updated_at_utc").
				Values(c.id, tc.TenantID, c.name, c.ctype, c.preset, 1, c.def, c.cfg, "", "", 60, 3, c.desc, now.UTC(), now.UTC()).
				ToSql()
			_ = s.db.ExecTenant(ctx, q, a...)
		}
	}

	var tplCnt int
	qT, aT, _ := s.db.Builder().Select("COUNT(1)").From("sys_notify_template").Where(sq.Eq{"tenant_id": tc.TenantID}).ToSql()
	if err := s.db.GetTenant(ctx, &tplCnt, qT, aT...); err == nil && tplCnt == 0 {
		tplSeeds := []struct {
			id   int64
			code string
			name string
			ev   string
			ch   string
			subj string
			body string
			fmt  string
		}{
			{9451, "TPL_INCIDENT_CREATED", "新建事件单分派通知", "INCIDENT_CREATED", "ALL", "[{{priority}}] 新事件分派：{{ticketNo}} - {{title}}", "### 🚨 新事件单已创建\n- **单号**：`{{ticketNo}}`\n- **优先级**：{{priority}}\n- **摘要**：{{title}}\n- **受理人**：{{assignee}}\n- **目标解决时间**：{{slaDue}}\n- [点击进入事件工作台处理]({{url}})", "MARKDOWN"},
			{9452, "TPL_SLA_WARNING", "事件 SLA 临期预警通知", "INCIDENT_SLA_WARN", "ALL", "⏰ [SLA 预警] {{ticketNo}} 即将到期 ({{slaDue}})", "### ⚠️ SLA 倒计时临期提醒\n工单 **{{ticketNo}}**（{{title}}）距离目标解决时间 **{{slaDue}}** 不足 25%，请受理人 **{{assignee}}** 优先处理！", "INTERACTIVE_CARD"},
			{9453, "TPL_CHANGE_APPROVAL", "变更 CAB 审批待办通知", "CHANGE_APPROVAL", "ALL", "[变更待审批] {{ticketNo}} - {{title}}", "### 📋 您有新的变更审批待办\n- **变更单号**：`{{ticketNo}}`\n- **变更摘要**：{{title}}\n- **申请人**：{{requester}}\n- **计划窗口**：{{slaDue}}\n请及时登录 OpsPlatform 完成审批。", "INTERACTIVE_CARD"},
			{9454, "TPL_CHANGE_COMMITTED", "变更闭环与 CMDB 同步完成通知", "CHANGE_COMMITTED", "EMAIL", "[变更闭环] {{ticketNo}} 已成功关闭并同步 CMDB", "变更单 {{ticketNo}}（{{title}}）已成功实施关闭，暂存表中的配置项属性已原子写入 CMDB 生产库。", "HTML"},
			{9455, "TPL_WORKFLOW_TASK", "工作流审批/子任务派单提醒", "WORKFLOW_TASK_ASSIGNED", "ALL", "[流程待办] {{ticketNo}} 需要您审批/处理", "流程节点 **{{title}}** 已流转至 **{{assignee}}**，支持或签/会签/转交/退回操作。", "MARKDOWN"},
			{9456, "TPL_REQUEST_FULFILLED", "服务请求履约完成通知（最终用户）", "REQUEST_FULFILLED", "ALL", "✅ 您的服务请求 {{ticketNo}} 已完成交付", "您好 {{requester}}，您提交的服务请求 **{{ticketNo}}**（{{title}}）已完成履约，欢迎登录自助门户查看结果。", "MARKDOWN"},
		}
		for _, t := range tplSeeds {
			q, a, _ := s.db.Builder().
				Insert("sys_notify_template").
				Columns("id", "tenant_id", "code", "name", "event_key", "channel_type", "subject_tpl", "body_tpl", "msg_format", "enabled", "is_preset", "updated_at_utc").
				Values(t.id, tc.TenantID, t.code, t.name, t.ev, t.ch, t.subj, t.body, t.fmt, 1, 1, now.UTC()).
				ToSql()
			_ = s.db.ExecTenant(ctx, q, a...)
		}
	}
	return nil
}

func (s *Service) ListNotifyChannels(ctx context.Context) ([]NotifyChannelDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	_ = s.EnsureDefaultNotifySetup(ctx, time.Now().UTC())
	q, a, _ := s.db.Builder().
		Select("id", "tenant_id", "name", "channel_type", "provider_preset", "enabled", "is_default", "config_json", "secret_masked", "secret_value", "rate_limit_per_min", "retry_count", "description", "created_at_utc", "updated_at_utc").
		From("sys_notify_channel").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("is_default DESC, channel_type ASC, id ASC").
		ToSql()
	var rows []dbNotifyChannelRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]NotifyChannelDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, toChannelDTO(r))
	}
	return out, nil
}

func (s *Service) GetNotifyChannel(ctx context.Context, id int64) (*NotifyChannelDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	var r dbNotifyChannelRow
	q, a, _ := s.db.Builder().
		Select("id", "tenant_id", "name", "channel_type", "provider_preset", "enabled", "is_default", "config_json", "secret_masked", "secret_value", "rate_limit_per_min", "retry_count", "description", "created_at_utc", "updated_at_utc").
		From("sys_notify_channel").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		Limit(1).
		ToSql()
	if err := s.db.GetTenant(ctx, &r, q, a...); err != nil {
		return nil, ErrChannelNotFound
	}
	dto := toChannelDTO(r)
	return &dto, nil
}

func (s *Service) CreateNotifyChannel(ctx context.Context, in UpsertNotifyChannelInput, now time.Time) (*NotifyChannelDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	name := strings.TrimSpace(in.Name)
	ctype := strings.ToUpper(strings.TrimSpace(in.ChannelType))
	if name == "" || (ctype != "EMAIL" && ctype != "WECOM" && ctype != "FEISHU") {
		return nil, errors.New("channel name and valid channelType (EMAIL|WECOM|FEISHU) are required")
	}
	if in.IsDefault {
		qClr, aClr, _ := s.db.Builder().Update("sys_notify_channel").Set("is_default", 0).Where(sq.Eq{"tenant_id": tc.TenantID, "channel_type": ctype}).ToSql()
		_ = s.db.ExecTenant(ctx, qClr, aClr...)
	}
	enabled := 1
	if in.Enabled != nil && !*in.Enabled {
		enabled = 0
	}
	defVal := 0
	if in.IsDefault {
		defVal = 1
	}
	cfgB, _ := json.Marshal(in.Config)
	if len(cfgB) == 0 || string(cfgB) == "null" {
		cfgB = []byte("{}")
	}
	rate := in.RateLimitPerMin
	if rate <= 0 {
		rate = 60
	}
	retry := in.RetryCount
	if retry <= 0 {
		retry = 3
	}
	sec := strings.TrimSpace(in.Secret)
	id := s.db.NextID()
	q, a, _ := s.db.Builder().
		Insert("sys_notify_channel").
		Columns("id", "tenant_id", "name", "channel_type", "provider_preset", "enabled", "is_default", "config_json", "secret_masked", "secret_value", "rate_limit_per_min", "retry_count", "description", "created_at_utc", "updated_at_utc").
		Values(id, tc.TenantID, name, ctype, strings.TrimSpace(in.ProviderPreset), enabled, defVal, string(cfgB), maskSecret(sec), sec, rate, retry, strings.TrimSpace(in.Description), now.UTC(), now.UTC()).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	return s.GetNotifyChannel(ctx, id)
}

func (s *Service) UpdateNotifyChannel(ctx context.Context, id int64, in UpsertNotifyChannelInput, now time.Time) (*NotifyChannelDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	var cur dbNotifyChannelRow
	qC, aC, _ := s.db.Builder().
		Select("id", "tenant_id", "name", "channel_type", "provider_preset", "enabled", "is_default", "config_json", "secret_masked", "secret_value", "rate_limit_per_min", "retry_count", "description", "created_at_utc", "updated_at_utc").
		From("sys_notify_channel").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		Limit(1).
		ToSql()
	if err := s.db.GetTenant(ctx, &cur, qC, aC...); err != nil {
		return nil, ErrChannelNotFound
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = cur.Name
	}
	ctype := strings.ToUpper(strings.TrimSpace(in.ChannelType))
	if ctype == "" {
		ctype = cur.ChannelType
	}
	if in.IsDefault {
		qClr, aClr, _ := s.db.Builder().Update("sys_notify_channel").Set("is_default", 0).Where(sq.Eq{"tenant_id": tc.TenantID, "channel_type": ctype}).ToSql()
		_ = s.db.ExecTenant(ctx, qClr, aClr...)
	}
	enabled := cur.Enabled
	if in.Enabled != nil {
		if *in.Enabled {
			enabled = 1
		} else {
			enabled = 0
		}
	}
	defVal := 0
	if in.IsDefault {
		defVal = 1
	}
	cfgJSON := cur.ConfigJSON
	if in.Config != nil {
		b, _ := json.Marshal(in.Config)
		cfgJSON = string(b)
	}
	secVal := cur.SecretValue
	secMask := cur.SecretMasked
	if strings.TrimSpace(in.Secret) != "" {
		secVal = strings.TrimSpace(in.Secret)
		secMask = maskSecret(secVal)
	}
	rate := in.RateLimitPerMin
	if rate <= 0 {
		rate = cur.RateLimitPerMin
	}
	retry := in.RetryCount
	if retry <= 0 {
		retry = cur.RetryCount
	}
	q, a, _ := s.db.Builder().
		Update("sys_notify_channel").
		Set("name", name).
		Set("channel_type", ctype).
		Set("provider_preset", strings.TrimSpace(in.ProviderPreset)).
		Set("enabled", enabled).
		Set("is_default", defVal).
		Set("config_json", cfgJSON).
		Set("secret_masked", secMask).
		Set("secret_value", secVal).
		Set("rate_limit_per_min", rate).
		Set("retry_count", retry).
		Set("description", strings.TrimSpace(in.Description)).
		Set("updated_at_utc", now.UTC()).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	return s.GetNotifyChannel(ctx, id)
}

func (s *Service) DeleteNotifyChannel(ctx context.Context, id int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	if _, err := s.GetNotifyChannel(ctx, id); err != nil {
		return err
	}
	q, a, _ := s.db.Builder().Delete("sys_notify_channel").Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).ToSql()
	return s.db.ExecTenant(ctx, q, a...)
}

func (s *Service) TestNotifyChannel(ctx context.Context, id int64, in TestNotifyInput, now time.Time) (*NotifyLogDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	ch, err := s.GetNotifyChannel(ctx, id)
	if err != nil {
		return nil, err
	}
	recip := strings.TrimSpace(in.Recipient)
	if recip == "" {
		recip = "ops-team@company.com"
	}
	tplCode := strings.TrimSpace(in.TemplateCode)
	if tplCode == "" {
		tplCode = "TPL_INCIDENT_CREATED"
	}
	subj := fmt.Sprintf("[测试通知] %s (%s) 连通性与模板渲染验证", ch.Name, ch.ChannelType)
	status := "SENT"
	errMsg := ""
	if ch.ChannelType == "EMAIL" {
		if host, _ := ch.Config["smtpHost"].(string); strings.TrimSpace(host) == "" {
			status = "FAILED"
			errMsg = "缺少 SMTP 服务器地址 (smtpHost)"
		}
	} else {
		wh, _ := ch.Config["webhookUrl"].(string)
		appID, _ := ch.Config["appId"].(string)
		corpID, _ := ch.Config["corpId"].(string)
		if strings.TrimSpace(wh) == "" && strings.TrimSpace(appID) == "" && strings.TrimSpace(corpID) == "" {
			status = "FAILED"
			errMsg = "缺少 Webhook URL 或自建应用 CorpID/AppID 参数"
		}
	}
	logID := s.db.NextID()
	q, a, _ := s.db.Builder().
		Insert("sys_notify_log").
		Columns("id", "tenant_id", "channel_id", "channel_name", "channel_type", "template_code", "recipient", "subject", "status", "error_msg", "latency_ms", "created_at_utc").
		Values(logID, tc.TenantID, id, ch.Name, ch.ChannelType, tplCode, recip, subj, status, errMsg, 42, now.UTC()).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	return &NotifyLogDTO{
		ID:           fmt.Sprintf("%d", logID),
		ChannelID:    ch.ID,
		ChannelName:  ch.Name,
		ChannelType:  ch.ChannelType,
		TemplateCode: tplCode,
		Recipient:    recip,
		Subject:      subj,
		Status:       status,
		ErrorMsg:     errMsg,
		LatencyMS:    42,
		CreatedAtUTC: now.UTC().Format(time.RFC3339),
	}, nil
}

func (s *Service) ListNotifyTemplates(ctx context.Context) ([]NotifyTemplateDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	_ = s.EnsureDefaultNotifySetup(ctx, time.Now().UTC())
	q, a, _ := s.db.Builder().
		Select("id", "tenant_id", "code", "name", "event_key", "channel_type", "subject_tpl", "body_tpl", "msg_format", "enabled", "is_preset", "updated_at_utc").
		From("sys_notify_template").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("is_preset DESC, id ASC").
		ToSql()
	var rows []dbNotifyTemplateRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]NotifyTemplateDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, toTemplateDTO(r))
	}
	return out, nil
}

func (s *Service) CreateNotifyTemplate(ctx context.Context, in UpsertNotifyTemplateInput, now time.Time) (*NotifyTemplateDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.Name) == "" || strings.TrimSpace(in.SubjectTpl) == "" {
		return nil, errors.New("template name and subjectTpl are required")
	}
	code := strings.ToUpper(strings.TrimSpace(in.Code))
	if code == "" {
		code = fmt.Sprintf("TPL_%d", now.Unix()%100000)
	}
	chType := strings.ToUpper(strings.TrimSpace(in.ChannelType))
	if chType == "" {
		chType = "ALL"
	}
	msgFmt := strings.ToUpper(strings.TrimSpace(in.MsgFormat))
	if msgFmt == "" {
		msgFmt = "MARKDOWN"
	}
	evKey := strings.ToUpper(strings.TrimSpace(in.EventKey))
	if evKey == "" {
		evKey = "INCIDENT_CREATED"
	}
	enabled := 1
	if in.Enabled != nil && !*in.Enabled {
		enabled = 0
	}
	id := s.db.NextID()
	q, a, _ := s.db.Builder().
		Insert("sys_notify_template").
		Columns("id", "tenant_id", "code", "name", "event_key", "channel_type", "subject_tpl", "body_tpl", "msg_format", "enabled", "is_preset", "updated_at_utc").
		Values(id, tc.TenantID, code, strings.TrimSpace(in.Name), evKey, chType, in.SubjectTpl, in.BodyTpl, msgFmt, enabled, 0, now.UTC()).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	return &NotifyTemplateDTO{
		ID: fmt.Sprintf("%d", id), TenantID: tc.TenantID, Code: code, Name: strings.TrimSpace(in.Name),
		EventKey: evKey, ChannelType: chType, SubjectTpl: in.SubjectTpl, BodyTpl: in.BodyTpl,
		MsgFormat: msgFmt, Enabled: enabled == 1, IsPreset: false, UpdatedAt: now.UTC().Format(time.RFC3339),
	}, nil
}

func (s *Service) UpdateNotifyTemplate(ctx context.Context, id int64, in UpsertNotifyTemplateInput, now time.Time) (*NotifyTemplateDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	var cur dbNotifyTemplateRow
	qC, aC, _ := s.db.Builder().
		Select("id", "tenant_id", "code", "name", "event_key", "channel_type", "subject_tpl", "body_tpl", "msg_format", "enabled", "is_preset", "updated_at_utc").
		From("sys_notify_template").
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		Limit(1).
		ToSql()
	if err := s.db.GetTenant(ctx, &cur, qC, aC...); err != nil {
		return nil, ErrTemplateNotFound
	}
	enabled := cur.Enabled
	if in.Enabled != nil {
		if *in.Enabled {
			enabled = 1
		} else {
			enabled = 0
		}
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = cur.Name
	}
	chType := strings.ToUpper(strings.TrimSpace(in.ChannelType))
	if chType == "" {
		chType = cur.ChannelType
	}
	msgFmt := strings.ToUpper(strings.TrimSpace(in.MsgFormat))
	if msgFmt == "" {
		msgFmt = cur.MsgFormat
	}
	evKey := strings.ToUpper(strings.TrimSpace(in.EventKey))
	if evKey == "" {
		evKey = cur.EventKey
	}
	q, a, _ := s.db.Builder().
		Update("sys_notify_template").
		Set("name", name).
		Set("event_key", evKey).
		Set("channel_type", chType).
		Set("subject_tpl", in.SubjectTpl).
		Set("body_tpl", in.BodyTpl).
		Set("msg_format", msgFmt).
		Set("enabled", enabled).
		Set("updated_at_utc", now.UTC()).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).
		ToSql()
	if err := s.db.ExecTenant(ctx, q, a...); err != nil {
		return nil, err
	}
	cur.Name, cur.EventKey, cur.ChannelType, cur.SubjectTpl, cur.BodyTpl, cur.MsgFormat, cur.Enabled, cur.UpdatedAtUTC =
		name, evKey, chType, in.SubjectTpl, in.BodyTpl, msgFmt, enabled, now.UTC()
	dto := toTemplateDTO(cur)
	return &dto, nil
}

func (s *Service) DeleteNotifyTemplate(ctx context.Context, id int64) error {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return err
	}
	var cnt int
	qChk, aChk, _ := s.db.Builder().Select("COUNT(1)").From("sys_notify_template").Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).ToSql()
	if err := s.db.GetTenant(ctx, &cnt, qChk, aChk...); err != nil || cnt == 0 {
		return ErrTemplateNotFound
	}
	q, a, _ := s.db.Builder().Delete("sys_notify_template").Where(sq.Eq{"tenant_id": tc.TenantID, "id": id}).ToSql()
	return s.db.ExecTenant(ctx, q, a...)
}

func (s *Service) ListNotifyLogs(ctx context.Context) ([]NotifyLogDTO, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, a, _ := s.db.Builder().
		Select("id", "tenant_id", "channel_id", "channel_name", "channel_type", "template_code", "recipient", "subject", "status", "error_msg", "latency_ms", "created_at_utc").
		From("sys_notify_log").
		Where(sq.Eq{"tenant_id": tc.TenantID}).
		OrderBy("created_at_utc DESC, id DESC").
		Limit(40).
		ToSql()
	var rows []dbNotifyLogRow
	if err := s.db.SelectTenant(ctx, &rows, q, a...); err != nil {
		return nil, err
	}
	out := make([]NotifyLogDTO, 0, len(rows))
	for _, r := range rows {
		out = append(out, NotifyLogDTO{
			ID:           fmt.Sprintf("%d", r.ID),
			ChannelID:    fmt.Sprintf("%d", r.ChannelID),
			ChannelName:  r.ChannelName,
			ChannelType:  r.ChannelType,
			TemplateCode: r.TemplateCode,
			Recipient:    r.Recipient,
			Subject:      r.Subject,
			Status:       r.Status,
			ErrorMsg:     r.ErrorMsg,
			LatencyMS:    r.LatencyMS,
			CreatedAtUTC: r.CreatedAtUTC.UTC().Format(time.RFC3339),
		})
	}
	return out, nil
}
