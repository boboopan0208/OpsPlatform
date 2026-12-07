package integration

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/dialect"
)

func setupIntegrationTestDB(t *testing.T) (*dialect.ScopedDB, context.Context) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "integration_test.db")
	db, err := dialect.OpenScopedDB(dialect.Config{
		Dialect: "sqlite",
		DSN:     dbPath,
		Mode:    "embedded-sqlite",
	})
	if err != nil {
		t.Fatalf("open sqlite db: %v", err)
	}
	t.Cleanup(func() { _ = db.Close() })

	mig := dialect.NewMigrator(db, os.DirFS(filepath.Join("..", "..", "..", "..", "db", "migrations")))
	if _, err := mig.Up(context.Background()); err != nil {
		t.Fatalf("migrate up: %v", err)
	}
	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{
		TenantID: 1001,
		ActorID:  "admin",
		Locale:   "zh-CN",
	})
	return db, ctx
}

func TestHelpersAndMissingTenantGuards(t *testing.T) {
	db, _ := setupIntegrationTestDB(t)
	svc := NewService(db)
	bg := context.Background()
	now := time.Now().UTC()

	if got := maskSecret(""); got != "" {
		t.Fatalf("expected empty mask, got %q", got)
	}
	if got := maskSecret("123456"); got != "••••••••" {
		t.Fatalf("expected 8 dots for short secret, got %q", got)
	}
	if got := maskSecret("sk-abcdef123456"); got != "sk-a••••3456" {
		t.Fatalf("unexpected mask: %q", got)
	}
	for _, tc := range []struct {
		freq   string
		custom string
		want   string
	}{
		{"EVERY_15M", "", "*/15 * * * *"},
		{"HOURLY", "", "0 * * * *"},
		{"DAILY_0200", "", "0 2 * * *"},
		{"WEEKLY", "", "0 3 * * 0"},
		{"CUSTOM", "*/30 * * * *", "*/30 * * * *"},
		{"CUSTOM", "", "0 2 * * *"},
		{"MANUAL", "", ""},
	} {
		if got := freqToCron(tc.freq, tc.custom); got != tc.want {
			t.Fatalf("freqToCron(%q,%q)=%q want %q", tc.freq, tc.custom, got, tc.want)
		}
	}
	if len(defaultAttrMappings("AZURE_AD")) < 5 || len(defaultAttrMappings("AD_LDAP")) < 5 {
		t.Fatalf("expected default attribute mappings")
	}

	// Verify all tenant-scoped methods reject missing TenantContext
	if err := svc.EnsureDefaultDirectories(bg, now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.ListDirectories(bg); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.GetDirectory(bg, 1); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.CreateDirectory(bg, UpsertDirectoryConfigInput{}, now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.UpdateDirectory(bg, 1, UpsertDirectoryConfigInput{}, now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if err := svc.DeleteDirectory(bg, 1); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.TriggerDirectorySync(bg, 1, "a", now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.ListDirectorySyncLogs(bg); err == nil {
		t.Fatalf("expected tenant error")
	}
	if err := svc.EnsureDefaultNotifySetup(bg, now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.ListNotifyChannels(bg); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.GetNotifyChannel(bg, 1); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.CreateNotifyChannel(bg, UpsertNotifyChannelInput{}, now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.UpdateNotifyChannel(bg, 1, UpsertNotifyChannelInput{}, now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if err := svc.DeleteNotifyChannel(bg, 1); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.TestNotifyChannel(bg, 1, TestNotifyInput{}, now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.ListNotifyTemplates(bg); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.CreateNotifyTemplate(bg, UpsertNotifyTemplateInput{}, now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.UpdateNotifyTemplate(bg, 1, UpsertNotifyTemplateInput{}, now); err == nil {
		t.Fatalf("expected tenant error")
	}
	if err := svc.DeleteNotifyTemplate(bg, 1); err == nil {
		t.Fatalf("expected tenant error")
	}
	if _, err := svc.ListNotifyLogs(bg); err == nil {
		t.Fatalf("expected tenant error")
	}
}

func TestDirectoryLifecycle(t *testing.T) {
	db, ctx := setupIntegrationTestDB(t)
	svc := NewService(db)
	now := time.Now().UTC()

	// Seeded defaults
	dirs, err := svc.ListDirectories(ctx)
	if err != nil {
		t.Fatalf("ListDirectories: %v", err)
	}
	if len(dirs) < 2 {
		t.Fatalf("expected >=2 seeded directories, got %d", len(dirs))
	}

	// Validation failure
	if _, err := svc.CreateDirectory(ctx, UpsertDirectoryConfigInput{Name: ""}, now); err == nil {
		t.Fatalf("expected validation error for empty name")
	}

	// Create AD_LDAP with disabled + non-TLS + custom scope/attrs + fallback type
	enFalse := false
	tlsFalse := false
	created, err := svc.CreateDirectory(ctx, UpsertDirectoryConfigInput{
		Name:          "Branch Office AD",
		DirectoryType: "INVALID_FALLBACK",
		Enabled:       &enFalse,
		ServerURL:     "ldaps://ad-branch.corp.local:636",
		TenantDomain:  "branch.corp.local",
		BindIdentity:  "CN=svc_sync,DC=branch,DC=corp,DC=local",
		Secret:        "SuperSecretLdapPass99",
		BaseDN:        "OU=Staff,DC=branch,DC=corp,DC=local",
		UseTLS:        &tlsFalse,
		SyncScope:     &DirectorySyncScopeDTO{TargetOUs: []string{"OU=Ops"}, SyncUsers: true},
	}, now)
	if err != nil {
		t.Fatalf("CreateDirectory AD: %v", err)
	}
	if !created.HasSecret || created.SecretMasked == "" || created.DirectoryType != "AD_LDAP" {
		t.Fatalf("unexpected created directory: %+v", created)
	}
	id, _ := strconv.ParseInt(created.ID, 10, 64)

	// Test AD connection (OK)
	resOK, err := svc.TestDirectory(ctx, id)
	if err != nil || !resOK.OK {
		t.Fatalf("TestDirectory AD expected OK, got %+v err=%v", resOK, err)
	}

	// Update keeping empty defaults + toggling enabled=true, useTLS=true, updating scope & attrs & secret
	enTrue := true
	tlsTrue := true
	updated, err := svc.UpdateDirectory(ctx, id, UpsertDirectoryConfigInput{
		Enabled:          &enTrue,
		UseTLS:           &tlsTrue,
		Secret:           "RotatedSecretValue999",
		SyncScope:        &DirectorySyncScopeDTO{TargetOUs: []string{"OU=IT"}, TargetGroups: []string{"CN=Ops"}, SyncUsers: true},
		AttributeMapping: defaultAttrMappings("AD_LDAP"),
		BindIdentity:     "cn=admin,dc=corp,dc=local",
		BaseDN:           "dc=corp,dc=local",
	}, now.Add(time.Minute))
	if err != nil {
		t.Fatalf("UpdateDirectory: %v", err)
	}
	if !updated.Enabled || !updated.UseTLS || !updated.HasSecret {
		t.Fatalf("unexpected updated directory: %+v", updated)
	}

	// Update with bad URL and missing baseDN to test failure branches of TestDirectory
	_, _ = svc.UpdateDirectory(ctx, id, UpsertDirectoryConfigInput{
		Name:          "Bad URL AD",
		DirectoryType: "OPENLDAP",
		Enabled:       &enFalse,
		UseTLS:        &tlsFalse,
		ServerURL:     "http://invalid-ldap.local",
		SyncFrequency: "CUSTOM",
		CronExpr:      "0 */4 * * *",
	}, now.Add(2*time.Minute))
	resBadURL, _ := svc.TestDirectory(ctx, id)
	if resBadURL.OK {
		t.Fatalf("expected bad LDAP URL test to fail")
	}

	_, _ = svc.UpdateDirectory(ctx, id, UpsertDirectoryConfigInput{
		ServerURL: "ldap://valid-ldap.local:389",
		BaseDN:    "",
	}, now.Add(3*time.Minute))
	resNoBaseDN, _ := svc.TestDirectory(ctx, id)
	if resNoBaseDN.OK {
		t.Fatalf("expected missing BaseDN test to fail")
	}

	// Trigger sync & list sync logs
	syncLog, err := svc.TriggerDirectorySync(ctx, id, "admin", now.Add(4*time.Minute))
	if err != nil || syncLog.Status != "SUCCESS" {
		t.Fatalf("TriggerDirectorySync expected SUCCESS, got %+v err=%v", syncLog, err)
	}
	logs, err := svc.ListDirectorySyncLogs(ctx)
	if err != nil || len(logs) == 0 {
		t.Fatalf("ListDirectorySyncLogs expected >=1 log, got %d err=%v", len(logs), err)
	}

	// Create Azure AD with invalid URL -> fail, then missing secret -> fail & PARTIAL sync, then with secret -> OK
	aad, err := svc.CreateDirectory(ctx, UpsertDirectoryConfigInput{
		Name:          "Entra ID Staging",
		DirectoryType: "AZURE_AD",
		ServerURL:     "http://not-https.local",
		SyncFrequency: "HOURLY",
	}, now)
	if err != nil {
		t.Fatalf("CreateDirectory AAD: %v", err)
	}
	aadID, _ := strconv.ParseInt(aad.ID, 10, 64)
	aadBadURL, _ := svc.TestDirectory(ctx, aadID)
	if aadBadURL.OK {
		t.Fatalf("expected AAD non-https URL test to fail")
	}

	_, _ = svc.UpdateDirectory(ctx, aadID, UpsertDirectoryConfigInput{
		ServerURL:    "https://graph.microsoft.com/v1.0",
		TenantDomain: "staging.onmicrosoft.com",
		BindIdentity: "client-id-1234",
	}, now)
	aadTest, err := svc.TestDirectory(ctx, aadID)
	if err != nil || aadTest.OK {
		t.Fatalf("expected AAD test fail without secret, got %+v err=%v", aadTest, err)
	}
	aadSync, err := svc.TriggerDirectorySync(ctx, aadID, "admin", now)
	if err != nil || aadSync.Status != "PARTIAL" {
		t.Fatalf("expected PARTIAL sync for AAD without secret, got %+v err=%v", aadSync, err)
	}

	if _, err := svc.UpdateDirectory(ctx, aadID, UpsertDirectoryConfigInput{
		Name:          "Entra ID Staging",
		DirectoryType: "AZURE_AD",
		ServerURL:     "https://graph.microsoft.com/v1.0",
		TenantDomain:  "staging.onmicrosoft.com",
		BindIdentity:  "client-id-1234",
		Secret:        "entra-secret-value-9999",
		SyncFrequency: "DAILY_0200",
	}, now); err != nil {
		t.Fatalf("UpdateDirectory AAD: %v", err)
	}
	aadTestOK, err := svc.TestDirectory(ctx, aadID)
	if err != nil || !aadTestOK.OK {
		t.Fatalf("expected AAD test OK with secret, got %+v err=%v", aadTestOK, err)
	}

	// Delete & not-found checks
	if err := svc.DeleteDirectory(ctx, id); err != nil {
		t.Fatalf("DeleteDirectory: %v", err)
	}
	if err := svc.DeleteDirectory(ctx, 9999999); err != ErrDirectoryNotFound {
		t.Fatalf("expected ErrDirectoryNotFound, got %v", err)
	}
	if _, err := svc.UpdateDirectory(ctx, 9999999, UpsertDirectoryConfigInput{Name: "X"}, now); err != ErrDirectoryNotFound {
		t.Fatalf("expected ErrDirectoryNotFound on update, got %v", err)
	}
	if _, err := svc.TestDirectory(ctx, 9999999); err != ErrDirectoryNotFound {
		t.Fatalf("expected ErrDirectoryNotFound on test, got %v", err)
	}
	if _, err := svc.TriggerDirectorySync(ctx, 9999999, "admin", now); err != ErrDirectoryNotFound {
		t.Fatalf("expected ErrDirectoryNotFound on sync, got %v", err)
	}
}

func TestNotificationEngineLifecycle(t *testing.T) {
	db, ctx := setupIntegrationTestDB(t)
	svc := NewService(db)
	now := time.Now().UTC()

	// Seeded channels & templates
	chs, err := svc.ListNotifyChannels(ctx)
	if err != nil || len(chs) < 3 {
		t.Fatalf("ListNotifyChannels expected >=3, got %d err=%v", len(chs), err)
	}
	tpls, err := svc.ListNotifyTemplates(ctx)
	if err != nil || len(tpls) < 6 {
		t.Fatalf("ListNotifyTemplates expected >=6, got %d err=%v", len(tpls), err)
	}

	// Validation error
	if _, err := svc.CreateNotifyChannel(ctx, UpsertNotifyChannelInput{Name: "Bad", ChannelType: "SMS"}, now); err == nil {
		t.Fatalf("expected invalid channelType error")
	}

	// Create EMAIL channel (disabled + default) & test missing smtpHost failure + success
	enFalse := false
	emailCh, err := svc.CreateNotifyChannel(ctx, UpsertNotifyChannelInput{
		Name:           "Aliyun SMTP",
		ChannelType:    "EMAIL",
		ProviderPreset: "SMTP_ALIYUN",
		Enabled:        &enFalse,
		IsDefault:      true,
		Secret:         "smtp-pass-987654321",
	}, now)
	if err != nil {
		t.Fatalf("CreateNotifyChannel EMAIL: %v", err)
	}
	emailID, _ := strconv.ParseInt(emailCh.ID, 10, 64)

	logEmailFail, err := svc.TestNotifyChannel(ctx, emailID, TestNotifyInput{}, now)
	if err != nil || logEmailFail.Status != "FAILED" {
		t.Fatalf("expected FAILED when smtpHost missing, got %+v err=%v", logEmailFail, err)
	}

	// Update channel with enabled=true, smtpHost, rotated secret
	enTrue := true
	if _, err := svc.UpdateNotifyChannel(ctx, emailID, UpsertNotifyChannelInput{
		Enabled:   &enTrue,
		IsDefault: true,
		Secret:    "rotated-smtp-pass-111",
		Config:    map[string]any{"smtpHost": "smtpdm.aliyun.com", "smtpPort": 465, "fromEmail": "ops@company.com"},
	}, now.Add(time.Minute)); err != nil {
		t.Fatalf("UpdateNotifyChannel: %v", err)
	}
	if _, err := svc.UpdateNotifyChannel(ctx, emailID, UpsertNotifyChannelInput{
		Enabled: &enFalse,
	}, now.Add(2*time.Minute)); err != nil {
		t.Fatalf("UpdateNotifyChannel disable: %v", err)
	}
	logEmail, err := svc.TestNotifyChannel(ctx, emailID, TestNotifyInput{Recipient: "ops@corp.local", TemplateCode: "TPL_INCIDENT_CREATED"}, now)
	if err != nil || logEmail.Status != "SENT" {
		t.Fatalf("TestNotifyChannel EMAIL expected SENT, got %+v err=%v", logEmail, err)
	}

	// Create WECOM + FEISHU and test both valid and empty config
	wecomCh, err := svc.CreateNotifyChannel(ctx, UpsertNotifyChannelInput{
		Name:        "WeCom Alert Bot",
		ChannelType: "WECOM",
		Config:      map[string]any{"webhookUrl": "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc123456"},
	}, now)
	if err != nil {
		t.Fatalf("CreateNotifyChannel WECOM: %v", err)
	}
	wecomID, _ := strconv.ParseInt(wecomCh.ID, 10, 64)
	logWecom, err := svc.TestNotifyChannel(ctx, wecomID, TestNotifyInput{}, now)
	if err != nil || logWecom.Status != "SENT" {
		t.Fatalf("TestNotifyChannel WECOM expected SENT, got %+v err=%v", logWecom, err)
	}

	feishuBad, err := svc.CreateNotifyChannel(ctx, UpsertNotifyChannelInput{
		Name:        "Feishu Incomplete",
		ChannelType: "FEISHU",
		Config:      map[string]any{},
	}, now)
	if err != nil {
		t.Fatalf("CreateNotifyChannel FEISHU: %v", err)
	}
	feishuID, _ := strconv.ParseInt(feishuBad.ID, 10, 64)
	logFeishuFail, err := svc.TestNotifyChannel(ctx, feishuID, TestNotifyInput{}, now)
	if err != nil || logFeishuFail.Status != "FAILED" {
		t.Fatalf("TestNotifyChannel FEISHU empty config expected FAILED, got %+v err=%v", logFeishuFail, err)
	}

	// Logs check
	logs, err := svc.ListNotifyLogs(ctx)
	if err != nil || len(logs) < 4 {
		t.Fatalf("ListNotifyLogs expected >=4, got %d err=%v", len(logs), err)
	}

	// Delete channels & not found checks
	if err := svc.DeleteNotifyChannel(ctx, feishuID); err != nil {
		t.Fatalf("DeleteNotifyChannel: %v", err)
	}
	if err := svc.DeleteNotifyChannel(ctx, 8888888); err != ErrChannelNotFound {
		t.Fatalf("expected ErrChannelNotFound, got %v", err)
	}
	if _, err := svc.UpdateNotifyChannel(ctx, 8888888, UpsertNotifyChannelInput{Name: "X"}, now); err != ErrChannelNotFound {
		t.Fatalf("expected ErrChannelNotFound on update, got %v", err)
	}
	if _, err := svc.TestNotifyChannel(ctx, 8888888, TestNotifyInput{}, now); err != ErrChannelNotFound {
		t.Fatalf("expected ErrChannelNotFound on test, got %v", err)
	}

	// Template CRUD
	if _, err := svc.CreateNotifyTemplate(ctx, UpsertNotifyTemplateInput{Name: ""}, now); err == nil {
		t.Fatalf("expected validation error for empty template")
	}
	tpl, err := svc.CreateNotifyTemplate(ctx, UpsertNotifyTemplateInput{
		Name:       "自定义变更提醒",
		SubjectTpl: "[变更] {{ticketNo}} {{title}}",
		BodyTpl:    "请审批 {{ticketNo}}",
		Enabled:    &enFalse,
	}, now)
	if err != nil {
		t.Fatalf("CreateNotifyTemplate: %v", err)
	}
	tplID, _ := strconv.ParseInt(tpl.ID, 10, 64)
	// Update with empty fields (fallback to current) + enabled=true
	if _, err := svc.UpdateNotifyTemplate(ctx, tplID, UpsertNotifyTemplateInput{
		SubjectTpl: "[变更v1] {{ticketNo}}",
		BodyTpl:    "v1",
		Enabled:    &enTrue,
	}, now); err != nil {
		t.Fatalf("UpdateNotifyTemplate fallback: %v", err)
	}
	updTpl, err := svc.UpdateNotifyTemplate(ctx, tplID, UpsertNotifyTemplateInput{
		Name:        "自定义变更提醒 v2",
		EventKey:    "CHANGE_COMMITTED",
		ChannelType: "FEISHU",
		MsgFormat:   "INTERACTIVE_CARD",
		SubjectTpl:  "[变更完成] {{ticketNo}}",
		BodyTpl:     "已完成",
		Enabled:     &enFalse,
	}, now)
	if err != nil || updTpl.Enabled || updTpl.ChannelType != "FEISHU" {
		t.Fatalf("UpdateNotifyTemplate unexpected: %+v err=%v", updTpl, err)
	}
	if _, err := svc.UpdateNotifyTemplate(ctx, 7777777, UpsertNotifyTemplateInput{Name: "X"}, now); err != ErrTemplateNotFound {
		t.Fatalf("expected ErrTemplateNotFound on update, got %v", err)
	}
	if err := svc.DeleteNotifyTemplate(ctx, tplID); err != nil {
		t.Fatalf("DeleteNotifyTemplate: %v", err)
	}
	if err := svc.DeleteNotifyTemplate(ctx, 7777777); err != ErrTemplateNotFound {
		t.Fatalf("expected ErrTemplateNotFound, got %v", err)
	}
}
