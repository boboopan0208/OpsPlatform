import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Bell,
  CheckCircle2,
  Edit3,
  Eye,
  FileCode2,
  Mail,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { FormlessCard, StatusBadge } from "@opsplatform/formless-ui";
import {
  createNotifyChannel,
  createNotifyTemplate,
  deleteNotifyChannel,
  deleteNotifyTemplate,
  fetchNotifyChannels,
  fetchNotifyLogs,
  fetchNotifyTemplates,
  testNotifyChannel,
  updateNotifyChannel,
  updateNotifyTemplate,
  type NotifyChannelDTO,
  type NotifyTemplateDTO,
  type UpsertNotifyChannelInput,
} from "@opsplatform/api-client";
import { useShellStore } from "../store/useShellStore";

interface ChannelPreset {
  key: string;
  label: string;
  badge: string;
  channelType: "EMAIL" | "WECOM" | "FEISHU";
  providerPreset: string;
  config: Record<string, unknown>;
  description: string;
}

const CHANNEL_PRESETS: ChannelPreset[] = [
  {
    key: "qq-exmail",
    label: "腾讯企业邮箱 (SMTP SSL)",
    badge: "邮件 · 465 SSL",
    channelType: "EMAIL",
    providerPreset: "SMTP_EXMAIL_QQ",
    config: { smtpHost: "smtp.exmail.qq.com", smtpPort: 465, encryption: "SSL", fromEmail: "ops@company.com", fromName: "OpsPlatform 智能运维通知" },
    description: "预置腾讯企业邮 SSL 465 端口参数，支持 HTML 卡片与工单直达链接。",
  },
  {
    key: "aliyun-mail",
    label: "阿里企业邮箱 (SMTP SSL)",
    badge: "邮件 · 465 SSL",
    channelType: "EMAIL",
    providerPreset: "SMTP_ALIYUN",
    config: { smtpHost: "smtp.qiye.aliyun.com", smtpPort: 465, encryption: "SSL", fromEmail: "ops@company.com", fromName: "OpsPlatform 智能运维通知" },
    description: "预置阿里云企业邮箱 SSL 参数，内置限流与失败自动重试。",
  },
  {
    key: "office365",
    label: "Microsoft 365 / Exchange",
    badge: "邮件 · 587 STARTTLS",
    channelType: "EMAIL",
    providerPreset: "SMTP_EXCHANGE",
    config: { smtpHost: "smtp.office365.com", smtpPort: 587, encryption: "STARTTLS", fromEmail: "itsm-bot@contoso.com", fromName: "OpsPlatform ITSM" },
    description: "预置 Office 365 / Exchange Online STARTTLS 587 端口参数。",
  },
  {
    key: "wecom-bot",
    label: "企业微信群机器人 Webhook",
    badge: "企微 · 极速接入",
    channelType: "WECOM",
    providerPreset: "WECOM_WEBHOOK",
    config: { webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=YOUR_KEY", msgType: "markdown", mentionAllOnP1: true },
    description: "填入群机器人 Webhook URL 即可推送 Markdown 告警与审批卡片，P1 自动 @所有人。",
  },
  {
    key: "wecom-app",
    label: "企业微信自建应用 (个人精准推送)",
    badge: "企微 · App API",
    channelType: "WECOM",
    providerPreset: "WECOM_APP",
    config: { corpId: "ww_YOUR_CORP_ID", agentId: "1000002", apiBase: "https://qyapi.weixin.qq.com", msgType: "markdown" },
    description: "通过 CorpID + AgentID + Secret 精准推送工单待办到个人企业微信。",
  },
  {
    key: "feishu-bot",
    label: "飞书群机器人 Webhook (交互卡片)",
    badge: "飞书 · 富文本卡片",
    channelType: "FEISHU",
    providerPreset: "FEISHU_WEBHOOK",
    config: { webhookUrl: "https://open.feishu.cn/open-apis/bot/v2/hook/YOUR_HOOK", enableSign: true, cardTheme: "indigo" },
    description: "支持飞书交互式卡片与 HMAC-SHA256 安全签名校验，一键跳转审批。",
  },
  {
    key: "feishu-app",
    label: "飞书自建应用 (OpenAPI)",
    badge: "飞书 · App API",
    channelType: "FEISHU",
    providerPreset: "FEISHU_APP",
    config: { appId: "cli_YOUR_APP_ID", apiBase: "https://open.feishu.cn/open-apis", receiveIdType: "email" },
    description: "按企业邮箱自动匹配飞书个人账号，精准送达审批待办与 SLA 预警。",
  },
];

const TEMPLATE_VARS = [
  { token: "{{ticketNo}}", label: "单号" },
  { token: "{{title}}", label: "标题" },
  { token: "{{priority}}", label: "优先级" },
  { token: "{{assignee}}", label: "受理人" },
  { token: "{{requester}}", label: "申请人" },
  { token: "{{slaDue}}", label: "目标时间" },
  { token: "{{url}}", label: "详情链接" },
];

const SAMPLE_DATA: Record<string, string> = {
  "{{ticketNo}}": "INC-202612-0088",
  "{{title}}": "上海核心支付数据库主节点连接池耗尽告警",
  "{{priority}}": "P1 紧急",
  "{{assignee}}": "张明（华东运维工程师）",
  "{{requester}}": "王芳（核心业务客户）",
  "{{slaDue}}": "2026-12-06 23:45 (Asia/Shanghai)",
  "{{url}}": "http://localhost:8080/#/ops",
};

function renderPreview(tpl: string): string {
  let out = tpl;
  for (const [k, v] of Object.entries(SAMPLE_DATA)) {
    out = out.split(k).join(v);
  }
  return out;
}

export function NotifyEngineAdminPanel() {
  const queryClient = useQueryClient();
  const { locale, accessToken } = useShellStore();
  const isZh = locale === "zh-CN";

  const [showStats, setShowStats] = useState(true);
  const [subTab, setSubTab] = useState<"channels" | "templates" | "logs">("channels");
  const [banner, setBanner] = useState<{ ok: boolean; msg: string } | null>(null);
  const [testRecipient, setTestRecipient] = useState("ops-team@company.com");

  // Channel Modal
  const [chModalOpen, setChModalOpen] = useState(false);
  const [editingCh, setEditingCh] = useState<NotifyChannelDTO | null>(null);
  const [chName, setChName] = useState("");
  const [chType, setChType] = useState<"EMAIL" | "WECOM" | "FEISHU">("EMAIL");
  const [chPreset, setChPreset] = useState("SMTP_EXMAIL_QQ");
  const [chEnabled, setChEnabled] = useState(true);
  const [chDefault, setChDefault] = useState(false);
  const [chConfig, setChConfig] = useState<Record<string, unknown>>({});
  const [chSecret, setChSecret] = useState("");
  const [chRate, setChRate] = useState(60);
  const [chRetry, setChRetry] = useState(3);
  const [chDesc, setChDesc] = useState("");

  // Template Modal
  const [tplModalOpen, setTplModalOpen] = useState(false);
  const [editingTpl, setEditingTpl] = useState<NotifyTemplateDTO | null>(null);
  const [tplCode, setTplCode] = useState("");
  const [tplName, setTplName] = useState("");
  const [tplEvent, setTplEvent] = useState("INCIDENT_CREATED");
  const [tplChType, setTplChType] = useState("ALL");
  const [tplFormat, setTplFormat] = useState("MARKDOWN");
  const [tplSubject, setTplSubject] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [tplEnabled, setTplEnabled] = useState(true);

  const channelsQuery = useQuery({
    queryKey: ["admin-notify-channels", accessToken],
    queryFn: () => fetchNotifyChannels(accessToken!),
    enabled: Boolean(accessToken),
  });
  const templatesQuery = useQuery({
    queryKey: ["admin-notify-templates", accessToken],
    queryFn: () => fetchNotifyTemplates(accessToken!),
    enabled: Boolean(accessToken),
  });
  const logsQuery = useQuery({
    queryKey: ["admin-notify-logs", accessToken],
    queryFn: () => fetchNotifyLogs(accessToken!),
    enabled: Boolean(accessToken),
  });

  const channels = channelsQuery.data?.data.channels ?? [];
  const templates = templatesQuery.data?.data.templates ?? [];
  const logs = logsQuery.data?.data.logs ?? [];

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["admin-notify-channels"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-notify-templates"] });
    void queryClient.invalidateQueries({ queryKey: ["admin-notify-logs"] });
  };

  const applyChannelPreset = (p: ChannelPreset) => {
    setChName(p.label);
    setChType(p.channelType);
    setChPreset(p.providerPreset);
    setChConfig({ ...p.config });
    setChDesc(p.description);
  };

  const openCreateChannel = () => {
    setEditingCh(null);
    setChSecret("");
    setChEnabled(true);
    setChDefault(false);
    setChRate(60);
    setChRetry(3);
    applyChannelPreset(CHANNEL_PRESETS[0]);
    setChModalOpen(true);
  };

  const openEditChannel = (c: NotifyChannelDTO) => {
    setEditingCh(c);
    setChName(c.name);
    setChType(c.channelType);
    setChPreset(c.providerPreset);
    setChEnabled(c.enabled);
    setChDefault(c.isDefault);
    setChConfig({ ...(c.config ?? {}) });
    setChSecret("");
    setChRate(c.rateLimitPerMin || 60);
    setChRetry(c.retryCount || 3);
    setChDesc(c.description || "");
    setChModalOpen(true);
  };

  const handleSaveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !chName.trim()) return;
    const payload: UpsertNotifyChannelInput = {
      name: chName.trim(),
      channelType: chType,
      providerPreset: chPreset,
      enabled: chEnabled,
      isDefault: chDefault,
      config: chConfig,
      secret: chSecret.trim() || undefined,
      rateLimitPerMin: chRate,
      retryCount: chRetry,
      description: chDesc.trim(),
    };
    if (editingCh) {
      await updateNotifyChannel(accessToken, editingCh.id, payload);
      setBanner({ ok: true, msg: `已更新通知渠道「${payload.name}」。` });
    } else {
      await createNotifyChannel(accessToken, payload);
      setBanner({ ok: true, msg: `已新增通知渠道「${payload.name}」。` });
    }
    setChModalOpen(false);
    refreshAll();
  };

  const handleTestChannel = async (c: NotifyChannelDTO) => {
    if (!accessToken) return;
    const res = await testNotifyChannel(accessToken, c.id, {
      recipient: testRecipient,
      templateCode: templates[0]?.code || "TPL_INCIDENT_CREATED",
    });
    const l = res.data.log;
    setBanner({
      ok: l.status === "SENT",
      msg:
        l.status === "SENT"
          ? `✅ 测试通知发送成功：${c.name} -> ${l.recipient} (${l.latencyMs}ms)`
          : `❌ 测试发送失败：${l.errorMsg}`,
    });
    refreshAll();
  };

  const openCreateTemplate = () => {
    setEditingTpl(null);
    setTplCode("");
    setTplName("");
    setTplEvent("INCIDENT_CREATED");
    setTplChType("ALL");
    setTplFormat("MARKDOWN");
    setTplSubject("[{{priority}}] 新工单通知：{{ticketNo}} - {{title}}");
    setTplBody("### 工单提醒\n- **单号**：`{{ticketNo}}`\n- **标题**：{{title}}\n- **受理人**：{{assignee}}\n- **目标时间**：{{slaDue}}");
    setTplEnabled(true);
    setTplModalOpen(true);
  };

  const openEditTemplate = (t: NotifyTemplateDTO) => {
    setEditingTpl(t);
    setTplCode(t.code);
    setTplName(t.name);
    setTplEvent(t.eventKey);
    setTplChType(t.channelType);
    setTplFormat(t.msgFormat);
    setTplSubject(t.subjectTpl);
    setTplBody(t.bodyTpl);
    setTplEnabled(t.enabled);
    setTplModalOpen(true);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken || !tplName.trim() || !tplSubject.trim()) return;
    const payload = {
      code: tplCode.trim() || undefined,
      name: tplName.trim(),
      eventKey: tplEvent,
      channelType: tplChType,
      subjectTpl: tplSubject,
      bodyTpl: tplBody,
      msgFormat: tplFormat,
      enabled: tplEnabled,
    };
    if (editingTpl) {
      await updateNotifyTemplate(accessToken, editingTpl.id, payload);
      setBanner({ ok: true, msg: `已更新通知模板「${payload.name}」。` });
    } else {
      await createNotifyTemplate(accessToken, payload);
      setBanner({ ok: true, msg: `已新增通知模板「${payload.name}」。` });
    }
    setTplModalOpen(false);
    refreshAll();
  };

  const previewSubject = useMemo(() => renderPreview(tplSubject), [tplSubject]);
  const previewBody = useMemo(() => renderPreview(tplBody), [tplBody]);

  return (
    <div className="space-y-4">
      <FormlessCard
        title={
          <div className="flex flex-wrap items-center gap-2">
            <Bell className="h-4 w-4 text-indigo-600" />
            <span>{isZh ? "智能通知引擎配置（邮件 / 企业微信 / 飞书）" : "Intelligent Notification Engine"}</span>
            <button
              type="button"
              onClick={() => setShowStats((v) => !v)}
              className="ml-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 cursor-pointer"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              <span>{showStats ? (isZh ? "隐藏统计信息" : "Hide Stats") : isZh ? "显示统计信息" : "Show Stats"}</span>
            </button>
          </div>
        }
        subtitle={
          isZh
            ? "预置主流企业邮件 SMTP（腾讯/阿里/Exchange）、企业微信与飞书机器人/自建应用接入参数；内置可视化变量模板与实时效果预览。"
            : "Configure Email, WeCom, and Feishu notification channels with smart presets, variable templates, and live previews."
        }
        headerRight={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              {(
                [
                  ["channels", isZh ? `通知渠道 (${channels.length})` : `Channels (${channels.length})`],
                  ["templates", isZh ? `通知模板 (${templates.length})` : `Templates (${templates.length})`],
                  ["logs", isZh ? `发送日志 (${logs.length})` : `Logs (${logs.length})`],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSubTab(k)}
                  className={`rounded-lg px-3 py-1 cursor-pointer ${subTab === k ? "bg-white text-slate-900 shadow-2xs" : "text-slate-600"}`}
                >
                  {lbl}
                </button>
              ))}
            </div>
            {subTab === "templates" ? (
              <button
                type="button"
                onClick={openCreateTemplate}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isZh ? "新建模板" : "New Template"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={openCreateChannel}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{isZh ? "接入通知渠道" : "Add Channel"}</span>
              </button>
            )}
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {banner && (
            <div
              className={`flex items-center justify-between rounded-xl px-4 py-2.5 font-medium ring-1 ${
                banner.ok ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-rose-50 text-rose-700 ring-rose-200"
              }`}
            >
              <span>{banner.msg}</span>
              <button type="button" onClick={() => setBanner(null)} className="cursor-pointer">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {showStats && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">邮件 / 企微 / 飞书渠道</div>
                <div className="mt-1 font-mono text-xl font-bold text-indigo-700">
                  {channels.filter((c) => c.channelType === "EMAIL").length} /{" "}
                  {channels.filter((c) => c.channelType === "WECOM").length} /{" "}
                  {channels.filter((c) => c.channelType === "FEISHU").length}
                </div>
              </div>
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">已启用渠道数</div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-700">{channels.filter((c) => c.enabled).length}</div>
              </div>
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">智能通知模板数</div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900">{templates.length}</div>
              </div>
              <div className="rounded-2xl bg-white p-3.5 ring-1 ring-slate-200/80">
                <div className="text-slate-500">测试与投递日志</div>
                <div className="mt-1 font-mono text-xl font-bold text-teal-700">{logs.length}</div>
              </div>
            </div>
          )}

          {/* TAB 1: CHANNELS */}
          {subTab === "channels" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 p-2.5 ring-1 ring-slate-200/70">
                <span className="font-semibold text-slate-600">一键测试接收目标：</span>
                <input
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  placeholder="邮箱 / 群机器人 / 飞书账号"
                  className="w-64 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-mono"
                />
                <span className="text-slate-400">点击下方任意渠道「发送测试」即时校验配置与投递链路</span>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
                {channels.map((c) => (
                  <div key={c.id} className="flex flex-col justify-between rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 hover:ring-indigo-300 transition space-y-3">
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                              c.channelType === "EMAIL"
                                ? "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200"
                                : c.channelType === "WECOM"
                                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                                  : "bg-sky-50 text-sky-700 ring-1 ring-sky-200"
                            }`}
                          >
                            {c.channelType === "EMAIL" ? <Mail className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{c.name}</div>
                            <div className="text-[10px] font-mono text-slate-500">
                              {c.channelType} · {c.providerPreset}
                            </div>
                          </div>
                        </div>
                        <StatusBadge tone={c.enabled ? "ok" : "neutral"}>{c.enabled ? "启用" : "停用"}</StatusBadge>
                      </div>
                      <p className="text-[11px] text-slate-600 line-clamp-2">{c.description || "—"}</p>
                      <div className="rounded-xl bg-slate-50 p-2.5 text-[10px] font-mono text-slate-600 space-y-0.5 ring-1 ring-slate-200/60">
                        {Object.entries(c.config ?? {}).slice(0, 3).map(([k, v]) => (
                          <div key={k} className="truncate">
                            <span className="text-slate-400">{k}:</span> {String(v)}
                          </div>
                        ))}
                        <div>
                          <span className="text-slate-400">限流/重试:</span> {c.rateLimitPerMin}/min · {c.retryCount}x
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 border-t border-slate-100 pt-2.5">
                      <button
                        type="button"
                        onClick={() => void handleTestChannel(c)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 font-semibold text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100 cursor-pointer"
                      >
                        <Send className="h-3 w-3" />
                        <span>发送测试</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditChannel(c)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                      >
                        <Edit3 className="h-3 w-3" />
                        <span>配置</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!window.confirm(`确认删除通知渠道「${c.name}」吗？`)) return;
                          void deleteNotifyChannel(accessToken!, c.id).then(refreshAll);
                        }}
                        className="rounded-lg bg-rose-50 p-1.5 text-rose-600 hover:bg-rose-100 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: SMART TEMPLATES */}
          {subTab === "templates" && (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {templates.map((t) => (
                <div key={t.id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200/80 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <FileCode2 className="h-4 w-4 text-indigo-600 shrink-0" />
                        <span className="font-bold text-slate-900">{t.name}</span>
                        <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700">{t.code}</code>
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500">
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-700">{t.eventKey}</span>
                        <span>渠道: {t.channelType}</span>
                        <span>格式: {t.msgFormat}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditTemplate(t)}
                        className="rounded-lg bg-indigo-50 px-2.5 py-1 font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                      >
                        编辑 & 预览
                      </button>
                      {!t.isPreset && (
                        <button
                          type="button"
                          onClick={() => void deleteNotifyTemplate(accessToken!, t.id).then(refreshAll)}
                          className="rounded-lg bg-rose-50 p-1 text-rose-600 hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5 text-[11px] ring-1 ring-slate-200/60 space-y-1">
                    <div className="font-semibold text-slate-800 truncate">{renderPreview(t.subjectTpl)}</div>
                    <div className="text-slate-600 line-clamp-2 whitespace-pre-wrap">{renderPreview(t.bodyTpl)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 3: AUDIT LOGS */}
          {subTab === "logs" && (
            <div className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200/80">
              <table className="w-full table-fixed divide-y divide-slate-200 text-left">
                <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="w-[15%] px-3 py-2.5">发送时间</th>
                    <th className="w-[22%] px-3 py-2.5">通知渠道</th>
                    <th className="w-[16%] px-3 py-2.5">接收目标</th>
                    <th className="px-3 py-2.5">通知主题</th>
                    <th className="w-[10%] px-3 py-2.5 text-right">状态</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[11px]">
                  {logs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-mono text-[10px] text-slate-500 truncate">{l.createdAtUtc.slice(0, 16).replace("T", " ")}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-800 truncate">{l.channelName}</td>
                      <td className="px-3 py-2.5 font-mono text-slate-600 truncate">{l.recipient}</td>
                      <td className="px-3 py-2.5 text-slate-700 truncate" title={l.subject}>{l.subject}</td>
                      <td className="px-3 py-2.5 text-right">
                        <StatusBadge tone={l.status === "SENT" ? "ok" : "error"}>{l.status}</StatusBadge>
                      </td>
                    </tr>
                  ))}
                  {logs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">暂无投递日志，可前往「通知渠道」点击「发送测试」。</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </FormlessCard>

      {/* Channel Create/Edit Modal */}
      {chModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
          <form onSubmit={handleSaveChannel} className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-sm font-bold text-slate-900">{editingCh ? `编辑渠道：${editingCh.name}` : "新增通知渠道（智能预置主流接口参数）"}</h3>
              <button type="button" onClick={() => setChModalOpen(false)} className="cursor-pointer"><X className="h-5 w-5 text-slate-400" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/80 space-y-2">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600" />
                  <span>一键智能预置（邮件 / 企业微信 / 飞书）</span>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {CHANNEL_PRESETS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyChannelPreset(p)}
                      className={`rounded-xl p-2 text-left transition cursor-pointer ring-1 ${
                        chPreset === p.providerPreset ? "bg-indigo-50 ring-2 ring-indigo-600" : "bg-white ring-slate-200 hover:ring-indigo-300"
                      }`}
                    >
                      <div className="flex items-center justify-between font-bold text-slate-900">
                        <span className="truncate">{p.label}</span>
                        {chPreset === p.providerPreset && <CheckCircle2 className="h-3 w-3 text-indigo-600 shrink-0" />}
                      </div>
                      <div className="text-[10px] text-slate-500">{p.badge}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">渠道名称 *</span>
                  <input required value={chName} onChange={(e) => setChName(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">渠道类型</span>
                  <select value={chType} onChange={(e) => setChType(e.target.value as "EMAIL" | "WECOM" | "FEISHU")} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2">
                    <option value="EMAIL">邮件 (SMTP EMAIL)</option>
                    <option value="WECOM">企业微信 (WeCom)</option>
                    <option value="FEISHU">飞书 (Feishu / Lark)</option>
                  </select>
                </label>

                {chType === "EMAIL" ? (
                  <>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700">SMTP 服务器地址 *</span>
                      <input value={String(chConfig.smtpHost ?? "")} onChange={(e) => setChConfig((p) => ({ ...p, smtpHost: e.target.value }))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">端口</span>
                        <input type="number" value={Number(chConfig.smtpPort ?? 465)} onChange={(e) => setChConfig((p) => ({ ...p, smtpPort: Number(e.target.value) }))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                      </label>
                      <label className="space-y-1">
                        <span className="font-semibold text-slate-700">加密方式</span>
                        <select value={String(chConfig.encryption ?? "SSL")} onChange={(e) => setChConfig((p) => ({ ...p, encryption: e.target.value }))} className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                          <option value="SSL">SSL/TLS</option>
                          <option value="STARTTLS">STARTTLS</option>
                          <option value="NONE">无加密</option>
                        </select>
                      </label>
                    </div>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700">发件人邮箱</span>
                      <input value={String(chConfig.fromEmail ?? "")} onChange={(e) => setChConfig((p) => ({ ...p, fromEmail: e.target.value }))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700">发件显示名称</span>
                      <input value={String(chConfig.fromName ?? "")} onChange={(e) => setChConfig((p) => ({ ...p, fromName: e.target.value }))} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
                    </label>
                  </>
                ) : chPreset.endsWith("_APP") ? (
                  <>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700">{chType === "WECOM" ? "企业 CorpID *" : "飞书 App ID *"}</span>
                      <input
                        value={String(chType === "WECOM" ? chConfig.corpId ?? "" : chConfig.appId ?? "")}
                        onChange={(e) =>
                          setChConfig((p) => (chType === "WECOM" ? { ...p, corpId: e.target.value } : { ...p, appId: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="font-semibold text-slate-700">{chType === "WECOM" ? "应用 AgentID" : "接收 ID 类型"}</span>
                      <input
                        value={String(chType === "WECOM" ? chConfig.agentId ?? "" : chConfig.receiveIdType ?? "email")}
                        onChange={(e) =>
                          setChConfig((p) => (chType === "WECOM" ? { ...p, agentId: e.target.value } : { ...p, receiveIdType: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono"
                      />
                    </label>
                  </>
                ) : (
                  <label className="sm:col-span-2 space-y-1">
                    <span className="font-semibold text-slate-700">群机器人 Webhook URL *</span>
                    <input value={String(chConfig.webhookUrl ?? "")} onChange={(e) => setChConfig((p) => ({ ...p, webhookUrl: e.target.value }))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                  </label>
                )}

                <label className="sm:col-span-2 space-y-1">
                  <span className="font-semibold text-slate-700">
                    {chType === "EMAIL" ? "SMTP 授权码 / 密码" : "加签密钥 / App Secret"}{" "}
                    {editingCh?.hasSecret && <span className="text-emerald-700 font-normal">（已加密存储 {editingCh.secretMasked}）</span>}
                  </span>
                  <input type="password" value={chSecret} onChange={(e) => setChSecret(e.target.value)} placeholder="••••••••" className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                </label>

                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">流控上限 (条/分钟)</span>
                  <input type="number" value={chRate} onChange={(e) => setChRate(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-slate-700">失败自动重试次数</span>
                  <input type="number" value={chRetry} onChange={(e) => setChRetry(Number(e.target.value))} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                </label>
              </div>

              <div className="flex items-center gap-5">
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-indigo-700">
                  <input type="checkbox" checked={chEnabled} onChange={(e) => setChEnabled(e.target.checked)} />
                  <span>启用该通知渠道</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={chDefault} onChange={(e) => setChDefault(e.target.checked)} />
                  <span>设为该类型默认渠道</span>
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
              <button type="button" onClick={() => setChModalOpen(false)} className="rounded-xl bg-white px-4 py-2 font-semibold text-slate-700 ring-1 ring-slate-200 cursor-pointer">取消</button>
              <button type="submit" className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">保存渠道</button>
            </div>
          </form>
        </div>
      )}

      {/* Template Editor + Live Card Preview Modal */}
      {tplModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs">
          <form onSubmit={handleSaveTemplate} className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h3 className="text-sm font-bold text-slate-900">{editingTpl ? `编辑通知模板：${editingTpl.name}` : "新建智能通知模板"}</h3>
              <button type="button" onClick={() => setTplModalOpen(false)} className="cursor-pointer"><X className="h-5 w-5 text-slate-400" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7 space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-700">模板名称 *</span>
                    <input required value={tplName} onChange={(e) => setTplName(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2" />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-700">触发事件</span>
                    <select value={tplEvent} onChange={(e) => setTplEvent(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                      <option value="INCIDENT_CREATED">新建事件单分派</option>
                      <option value="INCIDENT_SLA_WARN">事件 SLA 临期预警</option>
                      <option value="INCIDENT_RESOLVED">事件解决关闭</option>
                      <option value="CHANGE_APPROVAL">变更 CAB 审批待办</option>
                      <option value="CHANGE_COMMITTED">变更闭环同步 CMDB</option>
                      <option value="WORKFLOW_TASK_ASSIGNED">工作流审批/拆单任务</option>
                      <option value="REQUEST_FULFILLED">服务请求履约完成</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-700">适用渠道</span>
                    <select value={tplChType} onChange={(e) => setTplChType(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                      <option value="ALL">全部渠道通用 (ALL)</option>
                      <option value="EMAIL">仅邮件 (EMAIL)</option>
                      <option value="WECOM">仅企业微信 (WECOM)</option>
                      <option value="FEISHU">仅飞书 (FEISHU)</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-slate-700">消息格式</span>
                    <select value={tplFormat} onChange={(e) => setTplFormat(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                      <option value="MARKDOWN">Markdown</option>
                      <option value="INTERACTIVE_CARD">交互式卡片</option>
                      <option value="HTML">HTML 富文本</option>
                    </select>
                  </label>
                </div>

                <div className="space-y-1">
                  <span className="font-semibold text-slate-700">点击插入智能变量：</span>
                  <div className="flex flex-wrap gap-1.5">
                    {TEMPLATE_VARS.map((v) => (
                      <button
                        key={v.token}
                        type="button"
                        onClick={() => setTplBody((b) => `${b} ${v.token}`)}
                        className="rounded-lg bg-indigo-50 px-2 py-1 font-mono text-[10px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100 cursor-pointer"
                      >
                        + {v.label} ({v.token})
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700">通知主题模板 *</span>
                  <input required value={tplSubject} onChange={(e) => setTplSubject(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono" />
                </label>
                <label className="block space-y-1">
                  <span className="font-semibold text-slate-700">正文模板 *</span>
                  <textarea rows={6} required value={tplBody} onChange={(e) => setTplBody(e.target.value)} className="w-full rounded-xl border border-slate-200 p-2.5 font-mono" />
                </label>
              </div>

              {/* Right 5 cols: Real-time Preview */}
              <div className="lg:col-span-5 rounded-2xl bg-slate-50 p-4 ring-1 ring-slate-200 space-y-3">
                <div className="flex items-center gap-1.5 font-bold text-slate-800">
                  <Eye className="h-4 w-4 text-indigo-600" />
                  <span>实时渲染预览 (模拟工单数据)</span>
                </div>
                <div className="rounded-xl bg-white p-4 shadow-xs ring-1 ring-slate-200 space-y-2.5">
                  <div className="border-l-4 border-indigo-600 pl-2.5 font-bold text-slate-900 text-xs">
                    {previewSubject || "（主题预览）"}
                  </div>
                  <div className="whitespace-pre-wrap text-[11px] leading-relaxed text-slate-700">
                    {previewBody || "（正文预览）"}
                  </div>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400">
                    <span>OpsPlatform 智能通知引擎</span>
                    <span className="text-indigo-600 font-semibold">立即处理 →</span>
                  </div>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-6 py-3.5">
              <button type="button" onClick={() => setTplModalOpen(false)} className="rounded-xl bg-white px-4 py-2 font-semibold text-slate-700 ring-1 ring-slate-200 cursor-pointer">取消</button>
              <button type="submit" className="rounded-xl bg-indigo-600 px-5 py-2 font-semibold text-white hover:bg-indigo-700 cursor-pointer">保存模板</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
