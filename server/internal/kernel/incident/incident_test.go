package incident_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/cmdb"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/incident"
	"ops-platform/server/internal/kernel/sla"
)

func setupIncidentTest(t *testing.T) (*incident.Service, *sla.Engine, context.Context) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "incident_m3.db")
	scoped, err := dialect.OpenScopedDB(dialect.Config{
		Dialect: string(dialect.DialectSQLite),
		DSN:     dbPath,
		Mode:    "embedded-sqlite",
	})
	if err != nil {
		t.Fatalf("OpenScopedDB failed: %v", err)
	}
	t.Cleanup(func() { _ = scoped.Close() })

	migDir := filepath.Join("..", "..", "..", "..", "db", "migrations")
	if _, err := dialect.NewMigrator(scoped, os.DirFS(migDir)).Up(context.Background()); err != nil {
		t.Fatalf("migrate up failed: %v", err)
	}

	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 1001, ActorID: "ops_east"})
	now := time.Now().UTC().Truncate(time.Second)

	// Seed 2 SLA policies (P1 -> 120m, Default -> 480m)
	for _, p := range []struct {
		id  int64
		key string
		ex  string
		min int64
		ord int
	}{
		{5001, "SLA_P1", `priority == "P1"`, 120, 10},
		{5002, "SLA_STD", `true`, 480, 100},
	} {
		q, args, _ := scoped.Builder().
			Insert("sla_policy").
			Columns("id", "tenant_id", "code", "name_json", "match_expr", "response_minutes", "resolve_minutes", "warn_percent", "schedule_id", "priority_order", "enabled", "created_at_utc").
			Values(p.id, 1001, p.key, `{"zh-CN":"`+p.key+`","en-US":"`+p.key+`"}`, p.ex, 15, p.min, 75, 0, p.ord, 1, now).
			ToSql()
		if err := scoped.ExecTenant(ctx, q, args...); err != nil {
			t.Fatalf("seed policy failed: %v", err)
		}
	}

	slaEng := sla.NewEngine(scoped)
	cmdbEng := cmdb.NewEngine(scoped)
	return incident.NewService(scoped, slaEng, cmdbEng), slaEng, ctx
}

func TestIncidentLifecycleInlineEditAndSLAHooks(t *testing.T) {
	svc, _, ctx := setupIncidentTest(t)

	t0 := time.Date(2026, 9, 23, 2, 0, 0, 0, time.UTC)
	detail, err := svc.Create(ctx, incident.CreateInput{
		Title:           "Core DB High CPU",
		Description:     "CPU above 95% on primary DB",
		Priority:        "P2",
		RequesterUserID: 1502,
		AssigneeUserID:  1502,
		SiteRegion:      "CN-EAST",
		CustomFields:    map[string]any{"symptom_source": "Prometheus"},
		ActorName:       "Ming Zhang",
	}, t0)
	if err != nil {
		t.Fatalf("Create incident failed: %v", err)
	}
	incID := detail.Incident.ID
	if detail.Incident.State != incident.StateAssigned || detail.Incident.SLA == nil || detail.Incident.SLA.TimerVersion != 1 {
		t.Fatalf("unexpected created incident: %+v", detail.Incident)
	}

	// 1. Invalid transition ASSIGNED -> CLOSED must fail
	if _, err := svc.Transition(ctx, incID, incident.StateClosed, "", "Ming", t0); !errors.Is(err, incident.ErrInvalidTransition) {
		t.Fatalf("expected ErrInvalidTransition for ASSIGNED->CLOSED, got %v", err)
	}

	// 2. Inline priority escalation P2 -> P1 recalculates SLA & bumps timer_version to 2
	p1 := "P1"
	newTitle := "Core DB High CPU (Escalated)"
	newDesc := "Updated root symptom details"
	custName := "Wang Fang"
	custEmail := "fang@ops.cn"
	custPhone := "+86 13800138000"
	incType := "INFRASTRUCTURE_EVENT"
	repSrc := "Zabbix"
	sent := "NEGATIVE"
	resNote := "Scaled PgBouncer pool"
	major := true
	assigneeID := int64(1501)
	sgID := int64(1401)
	updated, err := svc.UpdateInline(ctx, incID, incident.UpdateInlineInput{
		Title:          &newTitle,
		Description:    &newDesc,
		Priority:       &p1,
		AssigneeUserID: &assigneeID,
		SupportGroupID: &sgID,
		CustomerName:   &custName,
		CustomerEmail:  &custEmail,
		CustomerPhone:  &custPhone,
		IncidentType:   &incType,
		ReportedSource: &repSrc,
		Sentiment:      &sent,
		ResolutionNote: &resNote,
		MajorIncident:  &major,
		CustomFields:   map[string]any{"customer_impact_summary": "Checkout latency increased"},
	}, t0.Add(15*time.Minute))
	if err != nil {
		t.Fatalf("UpdateInline failed: %v", err)
	}
	if updated.Incident.Priority != "P1" || updated.Incident.SLA.TimerVersion != 2 || updated.Incident.SLA.PolicyCode != "SLA_P1" {
		t.Fatalf("expected P1 SLA recalculation with timer_version=2, got %+v", updated.Incident.SLA)
	}

	// 3. ASSIGNED -> IN_PROGRESS -> PENDING (SLA PAUSED, timer_version=3) -> IN_PROGRESS (SLA RESUMED, timer_version=4)
	if _, err := svc.Transition(ctx, incID, incident.StateInProgress, "Investigating", "Ming", t0.Add(20*time.Minute)); err != nil {
		t.Fatalf("to IN_PROGRESS failed: %v", err)
	}
	paused, err := svc.Transition(ctx, incID, incident.StatePending, "Waiting DBA logs", "Ming", t0.Add(30*time.Minute))
	if err != nil || paused.Incident.SLA.Status != sla.StatusPaused || paused.Incident.SLA.TimerVersion != 3 {
		t.Fatalf("expected SLA PAUSED timer_version=3, got %+v err=%v", paused, err)
	}
	resumed, err := svc.Transition(ctx, incID, incident.StateInProgress, "Logs received", "Ming", t0.Add(60*time.Minute))
	if err != nil || resumed.Incident.SLA.Status != sla.StatusRunning || resumed.Incident.SLA.TimerVersion != 4 {
		t.Fatalf("expected SLA RESUMED timer_version=4, got %+v err=%v", resumed, err)
	}

	// 4. Add internal work note & public comment
	if _, err := svc.AddActivity(ctx, incID, "Ming", "INTERNAL", "Index rebuild scheduled", t0.Add(65*time.Minute)); err != nil {
		t.Fatalf("AddActivity failed: %v", err)
	}

	// 5. Resolve (SLA MET, timer_version=5) -> Close -> inline edit MUST be locked!
	resolved, err := svc.Transition(ctx, incID, incident.StateResolved, "Index fixed", "Ming", t0.Add(75*time.Minute))
	if err != nil || resolved.Incident.SLA.Status != sla.StatusMet || resolved.Incident.SLA.TimerVersion != 5 {
		t.Fatalf("expected SLA MET timer_version=5, got %+v err=%v", resolved, err)
	}
	if _, err := svc.Transition(ctx, incID, incident.StateClosed, "Verified", "Ming", t0.Add(80*time.Minute)); err != nil {
		t.Fatalf("to CLOSED failed: %v", err)
	}
	if _, err := svc.UpdateInline(ctx, incID, incident.UpdateInlineInput{Title: &newTitle}, t0.Add(85*time.Minute)); !errors.Is(err, incident.ErrClosedTicketLock) {
		t.Fatalf("expected ErrClosedTicketLock on closed incident, got %v", err)
	}

	// 6. Verify List filter & L0 isolation
	closedList, err := svc.List(ctx, "CLOSED", "P1")
	if err != nil || len(closedList) != 1 {
		t.Fatalf("expected 1 CLOSED P1 incident, got %d (err=%v)", len(closedList), err)
	}
	ctxOther := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 2002, ActorID: "sub"})
	otherList, err := svc.List(ctxOther, "", "")
	if err != nil || len(otherList) != 0 {
		t.Fatalf("L0 isolation violated! tenant 2002 saw %d incidents", len(otherList))
	}

	// 7. Verify Grounded AI Assist (SUMMARIZE, POLISH title/description/resolutionNote, ASK) & ListAssignees
	sumZh, err := svc.AIAssist(ctx, incID, incident.AIAssistInput{Action: "SUMMARIZE", Locale: "zh-CN"}, t0)
	if err != nil || sumZh.ResultText == "" || len(sumZh.BulletPoints) < 3 {
		t.Fatalf("AIAssist SUMMARIZE zh failed: %+v err=%v", sumZh, err)
	}
	sumEn, err := svc.AIAssist(ctx, incID, incident.AIAssistInput{Action: "SUMMARIZE", Locale: "en-US"}, t0)
	if err != nil || sumEn.ResultText == "" {
		t.Fatalf("AIAssist SUMMARIZE en failed: %+v err=%v", sumEn, err)
	}
	for _, field := range []string{"title", "description", "resolutionNote"} {
		for _, loc := range []string{"zh-CN", "en-US"} {
			pol, err := svc.AIAssist(ctx, incID, incident.AIAssistInput{Action: "POLISH", Field: field, Text: "sample text", Locale: loc}, t0)
			if err != nil || pol.ResultText == "" {
				t.Fatalf("AIAssist POLISH %s/%s failed: %v", field, loc, err)
			}
		}
	}
	for _, q := range []string{"生成客户安抚回复", "起草解决方案", "分析根因"} {
		ask, err := svc.AIAssist(ctx, incID, incident.AIAssistInput{Action: "ASK", Text: q, Locale: "zh-CN"}, t0)
		if err != nil || ask.ResultText == "" {
			t.Fatalf("AIAssist ASK %q failed: %v", q, err)
		}
	}
	if _, _, err := svc.ListAssignees(ctx); err != nil {
		t.Fatalf("ListAssignees failed: %v", err)
	}
}
