package sla_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/sla"
)

func setupSLATest(t *testing.T) (*dialect.ScopedDB, *sla.Engine, context.Context) {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "sla_m3.db")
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

	ctx := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 1001, ActorID: "qa"})
	now := time.Now().UTC().Truncate(time.Second)

	// Seed China work schedule (Mon-Fri 09:00-12:00, 13:30-18:00) + Oct 1 Holiday + Oct 3 Makeup Workday
	qSched, argsSched, _ := scoped.Builder().
		Insert("core_work_schedule").
		Columns("id", "tenant_id", "code", "name_json", "timezone", "weekly_shifts_json", "created_at_utc").
		Values(1301, 1001, "CN_STD", `{"zh-CN":"中国标准日历","en-US":"China Std"}`, "Asia/Shanghai",
			`{"1":[{"start":"09:00","end":"12:00"},{"start":"13:30","end":"18:00"}],"2":[{"start":"09:00","end":"12:00"},{"start":"13:30","end":"18:00"}],"3":[{"start":"09:00","end":"12:00"},{"start":"13:30","end":"18:00"}],"4":[{"start":"09:00","end":"12:00"},{"start":"13:30","end":"18:00"}],"5":[{"start":"09:00","end":"12:00"},{"start":"13:30","end":"18:00"}]}`,
			now).ToSql()
	if err := scoped.ExecTenant(ctx, qSched, argsSched...); err != nil {
		t.Fatalf("seed schedule failed: %v", err)
	}

	// Seed 2 expr-driven SLA policies (P1 -> 120min, Default -> 480min)
	insertPol := func(id int64, code, exprStr string, resolveMin int64, order int) {
		q, args, _ := scoped.Builder().
			Insert("sla_policy").
			Columns("id", "tenant_id", "code", "name_json", "match_expr", "response_minutes", "resolve_minutes", "warn_percent", "schedule_id", "priority_order", "enabled", "created_at_utc").
			Values(id, 1001, code, `{"zh-CN":"`+code+`","en-US":"`+code+`"}`, exprStr, 15, resolveMin, 75, 1301, order, 1, now).
			ToSql()
		if err := scoped.ExecTenant(ctx, q, args...); err != nil {
			t.Fatalf("seed policy %s failed: %v", code, err)
		}
	}
	insertPol(5001, "SLA_P1_CRITICAL", `priority == "P1"`, 120, 10)
	insertPol(5002, "SLA_STANDARD", `true`, 480, 100)

	return scoped, sla.NewEngine(scoped), ctx
}

func TestEventDrivenSLATimerVersionAndDispatch(t *testing.T) {
	_, eng, ctx := setupSLATest(t)

	shanghai, _ := time.LoadLocation("Asia/Shanghai")
	// Start Wednesday 2026-09-23 09:00+08:00 (01:00Z) as P2 (SLA_STANDARD = 480 min = 8h)
	t0 := time.Date(2026, 9, 23, 9, 0, 0, 0, shanghai).UTC()
	tr1, err := eng.Start(ctx, "itsm.incident:incident", 7001, sla.MatchContext{Priority: "P2"}, t0)
	if err != nil {
		t.Fatalf("SLA Start failed: %v", err)
	}
	if tr1.PolicyCode != "SLA_STANDARD" || tr1.TimerVersion != 1 || tr1.Status != sla.StatusRunning {
		t.Fatalf("unexpected initial tracker: %+v", tr1)
	}

	// 1. Pause at 10:00+08:00 (1h = 3600s elapsed working time) -> timer_version MUST become 2!
	tPause := t0.Add(1 * time.Hour)
	tr2, err := eng.Pause(ctx, "itsm.incident:incident", 7001, tPause)
	if err != nil {
		t.Fatalf("SLA Pause failed: %v", err)
	}
	if tr2.Status != sla.StatusPaused || tr2.TimerVersion != 2 || tr2.ElapsedWorkSeconds != 3600 {
		t.Fatalf("unexpected paused tracker: %+v", tr2)
	}

	// 2. Resume at 11:00+08:00 (paused 1h MUST NOT count!) -> timer_version MUST become 3!
	tResume := t0.Add(2 * time.Hour)
	tr3, err := eng.Resume(ctx, "itsm.incident:incident", 7001, tResume)
	if err != nil {
		t.Fatalf("SLA Resume failed: %v", err)
	}
	if tr3.Status != sla.StatusRunning || tr3.TimerVersion != 3 || tr3.ElapsedWorkSeconds != 3600 {
		t.Fatalf("unexpected resumed tracker: %+v", tr3)
	}

	// 3. Escalate priority P2 -> P1 at 11:30+08:00 (+1800s => 5400s elapsed, P1 target = 7200s => 1800s left!)
	//    timer_version MUST become 4, and new breachAt MUST be 12:00+08:00 (04:00Z)!
	tEsc := tResume.Add(30 * time.Minute)
	tr4, err := eng.RecalculateOnPolicyChange(ctx, "itsm.incident:incident", 7001, sla.MatchContext{Priority: "P1"}, tEsc)
	if err != nil {
		t.Fatalf("RecalculateOnPolicyChange failed: %v", err)
	}
	if tr4.PolicyCode != "SLA_P1_CRITICAL" || tr4.TimerVersion != 4 || tr4.ElapsedWorkSeconds != 5400 {
		t.Fatalf("unexpected escalated tracker: %+v", tr4)
	}
	wantBreach := time.Date(2026, 9, 23, 12, 0, 0, 0, shanghai).UTC()
	if tr4.BreachAtUTC == nil || !tr4.BreachAtUTC.Equal(wantBreach) {
		t.Fatalf("BreachAtUTC = %v, want %v", tr4.BreachAtUTC, wantBreach)
	}

	// 4. Dispatch due triggers far in the future -> old v1 & v3 triggers MUST be marked OBSOLETE in O(1),
	//    and ONLY v4 WARN + BREACH triggers MUST fire!
	summary, err := eng.DispatchDueTriggers(ctx, wantBreach.Add(48*time.Hour), 50)
	if err != nil {
		t.Fatalf("DispatchDueTriggers failed: %v", err)
	}
	if summary.ObsoleteCount != 4 || summary.FiredCount != 2 {
		t.Fatalf("expected 4 OBSOLETE (v1+v3) and 2 FIRED (v4), got obsolete=%d fired=%d", summary.ObsoleteCount, summary.FiredCount)
	}

	// 5. Verify ListTriggers & Complete on a second ticket (MET before breach)
	trOk, err := eng.Start(ctx, "itsm.incident:incident", 7002, sla.MatchContext{Priority: "P1"}, t0)
	if err != nil || trOk.TimerVersion != 1 {
		t.Fatalf("second Start failed: %v", err)
	}
	trDone, err := eng.Complete(ctx, "itsm.incident:incident", 7002, t0.Add(30*time.Minute))
	if err != nil || trDone.Status != sla.StatusMet || trDone.TimerVersion != 2 {
		t.Fatalf("expected MET status on timely completion, got %+v err=%v", trDone, err)
	}
	trigs, err := eng.ListTriggers(ctx, "itsm.incident:incident", 7001)
	if err != nil || len(trigs) != 6 {
		t.Fatalf("expected 6 trigger audit rows for 7001, got %d (err=%v)", len(trigs), err)
	}

	// 6. Edge-case coverage: paused policy recalculation, idempotent pause/complete, breached completion, missing tenant guard
	if _, err := eng.Pause(ctx, "itsm.incident:incident", 7002, t0.Add(35*time.Minute)); err != nil {
		t.Fatalf("idempotent pause on completed tracker failed: %v", err)
	}
	if _, err := eng.Complete(ctx, "itsm.incident:incident", 7002, t0.Add(40*time.Minute)); err != nil {
		t.Fatalf("idempotent complete failed: %v", err)
	}
	if _, err := eng.Start(ctx, "itsm.incident:incident", 7003, sla.MatchContext{Priority: "P2"}, t0); err != nil {
		t.Fatalf("Start 7003 failed: %v", err)
	}
	if _, err := eng.Pause(ctx, "itsm.incident:incident", 7003, t0.Add(10*time.Minute)); err != nil {
		t.Fatalf("Pause 7003 failed: %v", err)
	}
	trPausedRecalc, err := eng.RecalculateOnPolicyChange(ctx, "itsm.incident:incident", 7003, sla.MatchContext{Priority: "P1"}, t0.Add(20*time.Minute))
	if err != nil || trPausedRecalc.Status != sla.StatusPaused || trPausedRecalc.PolicyCode != "SLA_P1_CRITICAL" {
		t.Fatalf("paused RecalculateOnPolicyChange unexpected: %+v err=%v", trPausedRecalc, err)
	}
	// Resume & complete after target exceeded -> BREACHED
	if _, err := eng.Resume(ctx, "itsm.incident:incident", 7003, t0.Add(30*time.Minute)); err != nil {
		t.Fatalf("Resume 7003 failed: %v", err)
	}
	trBreached, err := eng.Complete(ctx, "itsm.incident:incident", 7003, t0.Add(48*time.Hour))
	if err != nil || trBreached.Status != sla.StatusBreached {
		t.Fatalf("expected BREACHED on overdue completion, got %+v err=%v", trBreached, err)
	}
	if _, err := eng.ListPolicies(context.Background()); err == nil {
		t.Fatal("expected error when TenantContext missing")
	}
	if _, err := eng.Resume(ctx, "itsm.incident:incident", 7001, t0); err != nil {
		t.Fatalf("Resume 7001 failed: %v", err)
	}
	if _, err := eng.Resume(ctx, "itsm.incident:incident", 7001, t0); err != nil {
		t.Fatalf("idempotent Resume on running tracker failed: %v", err)
	}
	// RecalculateOnPolicyChange on untracked record auto-starts tracker
	if trNew, err := eng.RecalculateOnPolicyChange(ctx, "itsm.incident:incident", 7004, sla.MatchContext{Priority: "P1"}, time.Time{}); err != nil || trNew.TimerVersion != 1 {
		t.Fatalf("expected auto-start on RecalculateOnPolicyChange for new record, got %+v err=%v", trNew, err)
	}
	// Verify empty tenant policy error
	ctxEmpty := dialect.WithTenantContext(context.Background(), dialect.TenantContext{TenantID: 9999, ActorID: "qa"})
	if _, err := eng.MatchPolicy(ctxEmpty, sla.MatchContext{Priority: "P1"}); err == nil {
		t.Fatal("expected error when tenant has no SLA policies")
	}
}
