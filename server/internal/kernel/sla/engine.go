package sla

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"time"

	sq "github.com/Masterminds/squirrel"
	"github.com/expr-lang/expr"

	"ops-platform/server/internal/kernel/calendar"
	"ops-platform/server/internal/kernel/dialect"
	"ops-platform/server/internal/kernel/metadata"
)

type dbPolicyRow struct {
	ID              int64  `db:"id"`
	TenantID        int64  `db:"tenant_id"`
	Code            string `db:"code"`
	NameJSON        string `db:"name_json"`
	MatchExpr       string `db:"match_expr"`
	ResponseMinutes int64  `db:"response_minutes"`
	ResolveMinutes  int64  `db:"resolve_minutes"`
	WarnPercent     int    `db:"warn_percent"`
	ScheduleID      int64  `db:"schedule_id"`
	PriorityOrder   int    `db:"priority_order"`
	Enabled         int    `db:"enabled"`
}

type dbTrackerRow struct {
	ID                 int64        `db:"id"`
	TenantID           int64        `db:"tenant_id"`
	EntityRef          string       `db:"entity_ref"`
	RecordID           int64        `db:"record_id"`
	PolicyID           int64        `db:"policy_id"`
	MetricType         string       `db:"metric_type"`
	Status             string       `db:"status"`
	TimerVersion       int64        `db:"timer_version"`
	TargetSeconds      int64        `db:"target_seconds"`
	ElapsedWorkSeconds int64        `db:"elapsed_work_seconds"`
	LastStateChangeUTC time.Time    `db:"last_state_change_utc"`
	WarnAtUTC          sql.NullTime `db:"warn_at_utc"`
	BreachAtUTC        sql.NullTime `db:"breach_at_utc"`
	CompletedAtUTC     sql.NullTime `db:"completed_at_utc"`
	UpdatedAtUTC       time.Time    `db:"updated_at_utc"`
}

type dbTriggerRow struct {
	ID           int64        `db:"id"`
	TenantID     int64        `db:"tenant_id"`
	TrackerID    int64        `db:"tracker_id"`
	EntityRef    string       `db:"entity_ref"`
	RecordID     int64        `db:"record_id"`
	TriggerType  string       `db:"trigger_type"`
	TimerVersion int64        `db:"timer_version"`
	FireAtUTC    time.Time    `db:"fire_at_utc"`
	Status       string       `db:"status"`
	FiredAtUTC   sql.NullTime `db:"fired_at_utc"`
	PayloadJSON  string       `db:"payload_json"`
	CreatedAtUTC time.Time    `db:"created_at_utc"`
}

type dbSchedRow struct {
	ID               int64  `db:"id"`
	Code             string `db:"code"`
	Timezone         string `db:"timezone"`
	WeeklyShiftsJSON string `db:"weekly_shifts_json"`
}

type dbOvRow struct {
	ID           int64  `db:"id"`
	ScheduleID   int64  `db:"schedule_id"`
	OverrideDate string `db:"override_date"`
	OverrideType string `db:"override_type"`
	ShiftsJSON   string `db:"shifts_json"`
}

// Engine implements OpsPlatform's event-driven zero-polling SLA runtime:
//   - Zero full-table polling scans;
//   - Work-calendar-aware UTC deadline forward calculation (respecting holidays & MAKEUP_WORKDAY);
//   - O(1) lock-free invalidation via timer_version increment;
//   - sys_delay_trigger dispatch using SELECT ... FOR UPDATE SKIP LOCKED.
type Engine struct {
	db *dialect.ScopedDB
}

// NewEngine creates an event-driven SLA Engine.
func NewEngine(db *dialect.ScopedDB) *Engine {
	return &Engine{db: db}
}

func decodeI18n(raw string) metadata.I18nText {
	var out metadata.I18nText
	_ = json.Unmarshal([]byte(raw), &out)
	return out
}

// ListPolicies returns enabled tenant SLA policies ordered by priority_order ASC.
func (e *Engine) ListPolicies(ctx context.Context) ([]Policy, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, err := e.db.Builder().
		Select("id", "tenant_id", "code", "name_json", "match_expr", "response_minutes", "resolve_minutes", "warn_percent", "schedule_id", "priority_order", "enabled").
		From("sla_policy").
		Where(sq.Eq{"tenant_id": tc.TenantID, "enabled": 1}).
		OrderBy("priority_order ASC, id ASC").
		ToSql()
	if err != nil {
		return nil, err
	}
	var rows []dbPolicyRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]Policy, 0, len(rows))
	for _, r := range rows {
		out = append(out, Policy{
			ID:              r.ID,
			TenantID:        r.TenantID,
			Code:            r.Code,
			Name:            decodeI18n(r.NameJSON),
			MatchExpr:       r.MatchExpr,
			ResponseMinutes: r.ResponseMinutes,
			ResolveMinutes:  r.ResolveMinutes,
			WarnPercent:     r.WarnPercent,
			ScheduleID:      r.ScheduleID,
			PriorityOrder:   r.PriorityOrder,
			Enabled:         r.Enabled == 1,
		})
	}
	return out, nil
}

// MatchPolicy evaluates tenant SLA policies via expr-lang/expr and returns the highest-priority match.
func (e *Engine) MatchPolicy(ctx context.Context, mc MatchContext) (*Policy, error) {
	policies, err := e.ListPolicies(ctx)
	if err != nil {
		return nil, err
	}
	for i := range policies {
		program, err := expr.Compile(policies[i].MatchExpr, expr.Env(mc), expr.AsBool())
		if err != nil {
			continue
		}
		res, err := expr.Run(program, mc)
		if err != nil {
			continue
		}
		if matched, ok := res.(bool); ok && matched {
			return &policies[i], nil
		}
	}
	if len(policies) > 0 {
		return &policies[len(policies)-1], nil
	}
	return nil, fmt.Errorf("no enabled SLA policy found for tenant")
}

// loadCalendar loads the tenant's work schedule and overrides (falls back to 24x7 UTC if scheduleId=0).
func (e *Engine) loadCalendar(ctx context.Context, tenantID, scheduleID int64) (calendar.WorkSchedule, []calendar.ScheduleOverride) {
	if scheduleID > 0 {
		qS, argsS, _ := e.db.Builder().
			Select("id", "code", "timezone", "weekly_shifts_json").
			From("core_work_schedule").
			Where(sq.Eq{"tenant_id": tenantID, "id": scheduleID}).
			Limit(1).ToSql()
		var sr dbSchedRow
		if err := e.db.GetTenant(ctx, &sr, qS, argsS...); err == nil {
			weekly := make(map[int][]calendar.ShiftSegment)
			_ = json.Unmarshal([]byte(sr.WeeklyShiftsJSON), &weekly)
			qOv, argsOv, _ := e.db.Builder().
				Select("id", "schedule_id", "override_date", "override_type", "shifts_json").
				From("core_schedule_override").
				Where(sq.Eq{"tenant_id": tenantID, "schedule_id": sr.ID}).
				OrderBy("override_date ASC").ToSql()
			var ovRows []dbOvRow
			_ = e.db.SelectTenant(ctx, &ovRows, qOv, argsOv...)
			overrides := make([]calendar.ScheduleOverride, 0, len(ovRows))
			for _, o := range ovRows {
				var segs []calendar.ShiftSegment
				_ = json.Unmarshal([]byte(o.ShiftsJSON), &segs)
				overrides = append(overrides, calendar.ScheduleOverride{
					ID:           o.ID,
					ScheduleID:   o.ScheduleID,
					OverrideDate: o.OverrideDate,
					OverrideType: calendar.OverrideType(o.OverrideType),
					Shifts:       segs,
				})
			}
			return calendar.WorkSchedule{
				ID:           sr.ID,
				Code:         sr.Code,
				Timezone:     sr.Timezone,
				WeeklyShifts: weekly,
			}, overrides
		}
	}

	// Fallback 24x7 UTC schedule
	fullDay := []calendar.ShiftSegment{{Start: "00:00", End: "24:00"}}
	return calendar.WorkSchedule{
		ID:       0,
		Code:     "UTC_24X7",
		Timezone: "UTC",
		WeeklyShifts: map[int][]calendar.ShiftSegment{
			0: fullDay, 1: fullDay, 2: fullDay, 3: fullDay, 4: fullDay, 5: fullDay, 6: fullDay,
		},
	}, nil
}

// Start creates a new sla_runtime_tracker (timer_version=1) and schedules WARN & BREACH delay triggers.
func (e *Engine) Start(ctx context.Context, entityRef string, recordID int64, mc MatchContext, nowUTC time.Time) (*Tracker, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	if nowUTC.IsZero() {
		nowUTC = time.Now().UTC().Truncate(time.Second)
	} else {
		nowUTC = nowUTC.UTC().Truncate(time.Second)
	}

	pol, err := e.MatchPolicy(ctx, mc)
	if err != nil {
		return nil, err
	}

	sched, overrides := e.loadCalendar(ctx, tc.TenantID, pol.ScheduleID)
	targetSec := pol.ResolveMinutes * 60
	warnSec := (targetSec * int64(pol.WarnPercent)) / 100

	warnRes, err := calendar.AddWorkingDuration(sched, overrides, nowUTC, warnSec, sched.Timezone)
	if err != nil {
		return nil, err
	}
	breachRes, err := calendar.AddWorkingDuration(sched, overrides, nowUTC, targetSec, sched.Timezone)
	if err != nil {
		return nil, err
	}

	trackerID := e.db.NextID()
	warnAt := warnRes.TargetUTC.UTC().Truncate(time.Second)
	breachAt := breachRes.TargetUTC.UTC().Truncate(time.Second)

	qIns, argsIns, err := e.db.Builder().
		Insert("sla_runtime_tracker").
		Columns("id", "tenant_id", "entity_ref", "record_id", "policy_id", "metric_type", "status", "timer_version", "target_seconds", "elapsed_work_seconds", "last_state_change_utc", "warn_at_utc", "breach_at_utc", "updated_at_utc").
		Values(trackerID, tc.TenantID, entityRef, recordID, pol.ID, "RESOLUTION", StatusRunning, 1, targetSec, 0, nowUTC, warnAt, breachAt, nowUTC).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, qIns, argsIns...); err != nil {
		return nil, err
	}

	if err := e.enqueueTriggers(ctx, tc.TenantID, trackerID, entityRef, recordID, 1, warnAt, breachAt, nowUTC); err != nil {
		return nil, err
	}
	return e.GetTracker(ctx, entityRef, recordID)
}

func (e *Engine) enqueueTriggers(ctx context.Context, tenantID, trackerID int64, entityRef string, recordID, timerVersion int64, warnAt, breachAt, nowUTC time.Time) error {
	items := []struct {
		trigType string
		fireAt   time.Time
	}{
		{TriggerWarn, warnAt},
		{TriggerBreach, breachAt},
	}
	for _, it := range items {
		payload := fmt.Sprintf(`{"triggerType":"%s","timerVersion":%d}`, it.trigType, timerVersion)
		q, args, err := e.db.Builder().
			Insert("sys_delay_trigger").
			Columns("id", "tenant_id", "tracker_id", "entity_ref", "record_id", "trigger_type", "timer_version", "fire_at_utc", "status", "payload_json", "created_at_utc").
			Values(e.db.NextID(), tenantID, trackerID, entityRef, recordID, it.trigType, timerVersion, it.fireAt.UTC().Truncate(time.Second), TriggerStatusPending, payload, nowUTC).
			ToSql()
		if err != nil {
			return err
		}
		if err := e.db.ExecTenant(ctx, q, args...); err != nil {
			return err
		}
	}
	return nil
}

func (e *Engine) getRawTracker(ctx context.Context, tenantID int64, entityRef string, recordID int64) (*dbTrackerRow, error) {
	q, args, err := e.db.Builder().
		Select("id", "tenant_id", "entity_ref", "record_id", "policy_id", "metric_type", "status", "timer_version", "target_seconds", "elapsed_work_seconds", "last_state_change_utc", "warn_at_utc", "breach_at_utc", "completed_at_utc", "updated_at_utc").
		From("sla_runtime_tracker").
		Where(sq.Eq{"tenant_id": tenantID, "entity_ref": entityRef, "record_id": recordID}).
		Limit(1).
		ToSql()
	if err != nil {
		return nil, err
	}
	var row dbTrackerRow
	if err := e.db.GetTenant(ctx, &row, q, args...); err != nil {
		return nil, err
	}
	return &row, nil
}

func (e *Engine) getPolicyByID(ctx context.Context, tenantID, policyID int64) (*Policy, error) {
	policies, err := e.ListPolicies(ctx)
	if err != nil {
		return nil, err
	}
	for i := range policies {
		if policies[i].ID == policyID {
			return &policies[i], nil
		}
	}
	return nil, fmt.Errorf("policy %d not found in tenant %d", policyID, tenantID)
}

// GetTracker returns the current SLA tracker enriched with policy metadata and remaining seconds.
func (e *Engine) GetTracker(ctx context.Context, entityRef string, recordID int64) (*Tracker, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	row, err := e.getRawTracker(ctx, tc.TenantID, entityRef, recordID)
	if err != nil {
		return nil, err
	}
	pol, _ := e.getPolicyByID(ctx, tc.TenantID, row.PolicyID)
	rem := row.TargetSeconds - row.ElapsedWorkSeconds
	if rem < 0 {
		rem = 0
	}
	t := &Tracker{
		ID:                 row.ID,
		TenantID:           row.TenantID,
		EntityRef:          row.EntityRef,
		RecordID:           row.RecordID,
		PolicyID:           row.PolicyID,
		MetricType:         row.MetricType,
		Status:             row.Status,
		TimerVersion:       row.TimerVersion,
		TargetSeconds:      row.TargetSeconds,
		ElapsedWorkSeconds: row.ElapsedWorkSeconds,
		RemainingSeconds:   rem,
		LastStateChangeUTC: row.LastStateChangeUTC.UTC(),
		UpdatedAtUTC:       row.UpdatedAtUTC.UTC(),
	}
	if pol != nil {
		t.PolicyCode = pol.Code
		t.PolicyName = pol.Name
	}
	if row.WarnAtUTC.Valid {
		v := row.WarnAtUTC.Time.UTC()
		t.WarnAtUTC = &v
	}
	if row.BreachAtUTC.Valid {
		v := row.BreachAtUTC.Time.UTC()
		t.BreachAtUTC = &v
	}
	if row.CompletedAtUTC.Valid {
		v := row.CompletedAtUTC.Time.UTC()
		t.CompletedAtUTC = &v
	}
	return t, nil
}

// ListTriggers returns all sys_delay_trigger rows (PENDING / OBSOLETE / FIRED) for a record.
func (e *Engine) ListTriggers(ctx context.Context, entityRef string, recordID int64) ([]DelayTrigger, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	q, args, err := e.db.Builder().
		Select("id", "tenant_id", "tracker_id", "entity_ref", "record_id", "trigger_type", "timer_version", "fire_at_utc", "status", "fired_at_utc", "payload_json", "created_at_utc").
		From("sys_delay_trigger").
		Where(sq.Eq{"tenant_id": tc.TenantID, "entity_ref": entityRef, "record_id": recordID}).
		OrderBy("timer_version DESC, id ASC").
		ToSql()
	if err != nil {
		return nil, err
	}
	var rows []dbTriggerRow
	if err := e.db.SelectTenant(ctx, &rows, q, args...); err != nil {
		return nil, err
	}
	out := make([]DelayTrigger, 0, len(rows))
	for _, r := range rows {
		dt := DelayTrigger{
			ID:           r.ID,
			TenantID:     r.TenantID,
			TrackerID:    r.TrackerID,
			EntityRef:    r.EntityRef,
			RecordID:     r.RecordID,
			TriggerType:  r.TriggerType,
			TimerVersion: r.TimerVersion,
			FireAtUTC:    r.FireAtUTC.UTC(),
			Status:       r.Status,
			PayloadJSON:  r.PayloadJSON,
			CreatedAtUTC: r.CreatedAtUTC.UTC(),
		}
		if r.FiredAtUTC.Valid {
			v := r.FiredAtUTC.Time.UTC()
			dt.FiredAtUTC = &v
		}
		out = append(out, dt)
	}
	return out, nil
}

// Pause accumulates elapsed working seconds, pauses the clock, and increments timer_version (O(1) invalidation).
func (e *Engine) Pause(ctx context.Context, entityRef string, recordID int64, nowUTC time.Time) (*Tracker, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	nowUTC = normalizeNow(nowUTC)
	row, err := e.getRawTracker(ctx, tc.TenantID, entityRef, recordID)
	if err != nil {
		return nil, err
	}
	if row.Status != StatusRunning {
		return e.GetTracker(ctx, entityRef, recordID)
	}

	pol, _ := e.getPolicyByID(ctx, tc.TenantID, row.PolicyID)
	var schedID int64
	if pol != nil {
		schedID = pol.ScheduleID
	}
	sched, overrides := e.loadCalendar(ctx, tc.TenantID, schedID)
	deltaSec, _ := calendar.ElapsedWorkingSeconds(sched, overrides, row.LastStateChangeUTC.UTC(), nowUTC)
	newElapsed := row.ElapsedWorkSeconds + deltaSec
	newVersion := row.TimerVersion + 1

	qUpd, argsUpd, err := e.db.Builder().
		Update("sla_runtime_tracker").
		Set("status", StatusPaused).
		Set("timer_version", newVersion).
		Set("elapsed_work_seconds", newElapsed).
		Set("last_state_change_utc", nowUTC).
		Set("warn_at_utc", nil).
		Set("breach_at_utc", nil).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": row.ID}).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, qUpd, argsUpd...); err != nil {
		return nil, err
	}
	return e.GetTracker(ctx, entityRef, recordID)
}

// Resume restarts a PAUSED or MET tracker from accumulated working seconds, recomputes UTC deadlines,
// increments timer_version, and enqueues fresh WARN & BREACH triggers.
func (e *Engine) Resume(ctx context.Context, entityRef string, recordID int64, nowUTC time.Time) (*Tracker, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	nowUTC = normalizeNow(nowUTC)
	row, err := e.getRawTracker(ctx, tc.TenantID, entityRef, recordID)
	if err != nil {
		return nil, err
	}
	if row.Status == StatusRunning {
		return e.GetTracker(ctx, entityRef, recordID)
	}

	pol, _ := e.getPolicyByID(ctx, tc.TenantID, row.PolicyID)
	var schedID int64
	warnPct := 75
	if pol != nil {
		schedID = pol.ScheduleID
		warnPct = pol.WarnPercent
	}
	sched, overrides := e.loadCalendar(ctx, tc.TenantID, schedID)

	remBreach := row.TargetSeconds - row.ElapsedWorkSeconds
	if remBreach < 0 {
		remBreach = 0
	}
	warnTarget := (row.TargetSeconds * int64(warnPct)) / 100
	remWarn := warnTarget - row.ElapsedWorkSeconds
	if remWarn < 0 {
		remWarn = 0
	}

	warnRes, err := calendar.AddWorkingDuration(sched, overrides, nowUTC, remWarn, sched.Timezone)
	if err != nil {
		return nil, err
	}
	breachRes, err := calendar.AddWorkingDuration(sched, overrides, nowUTC, remBreach, sched.Timezone)
	if err != nil {
		return nil, err
	}

	newVersion := row.TimerVersion + 1
	warnAt := warnRes.TargetUTC.UTC().Truncate(time.Second)
	breachAt := breachRes.TargetUTC.UTC().Truncate(time.Second)

	qUpd, argsUpd, err := e.db.Builder().
		Update("sla_runtime_tracker").
		Set("status", StatusRunning).
		Set("timer_version", newVersion).
		Set("last_state_change_utc", nowUTC).
		Set("warn_at_utc", warnAt).
		Set("breach_at_utc", breachAt).
		Set("completed_at_utc", nil).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": row.ID}).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, qUpd, argsUpd...); err != nil {
		return nil, err
	}
	if err := e.enqueueTriggers(ctx, tc.TenantID, row.ID, entityRef, recordID, newVersion, warnAt, breachAt, nowUTC); err != nil {
		return nil, err
	}
	return e.GetTracker(ctx, entityRef, recordID)
}

// RecalculateOnPolicyChange re-evaluates expr SLA policies when priority or routing changes,
// increments timer_version (O(1) invalidating old triggers), and reschedules deadlines cleanly.
func (e *Engine) RecalculateOnPolicyChange(ctx context.Context, entityRef string, recordID int64, mc MatchContext, nowUTC time.Time) (*Tracker, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	nowUTC = normalizeNow(nowUTC)
	row, err := e.getRawTracker(ctx, tc.TenantID, entityRef, recordID)
	if err != nil {
		return e.Start(ctx, entityRef, recordID, mc, nowUTC)
	}

	newPol, err := e.MatchPolicy(ctx, mc)
	if err != nil {
		return nil, err
	}

	sched, overrides := e.loadCalendar(ctx, tc.TenantID, newPol.ScheduleID)
	elapsed := row.ElapsedWorkSeconds
	if row.Status == StatusRunning {
		delta, _ := calendar.ElapsedWorkingSeconds(sched, overrides, row.LastStateChangeUTC.UTC(), nowUTC)
		elapsed += delta
	}

	newTarget := newPol.ResolveMinutes * 60
	newVersion := row.TimerVersion + 1

	if row.Status != StatusRunning {
		qUpd, argsUpd, _ := e.db.Builder().
			Update("sla_runtime_tracker").
			Set("policy_id", newPol.ID).
			Set("target_seconds", newTarget).
			Set("timer_version", newVersion).
			Set("elapsed_work_seconds", elapsed).
			Set("last_state_change_utc", nowUTC).
			Set("updated_at_utc", nowUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": row.ID}).
			ToSql()
		if err := e.db.ExecTenant(ctx, qUpd, argsUpd...); err != nil {
			return nil, err
		}
		return e.GetTracker(ctx, entityRef, recordID)
	}

	remBreach := newTarget - elapsed
	if remBreach < 0 {
		remBreach = 0
	}
	remWarn := ((newTarget * int64(newPol.WarnPercent)) / 100) - elapsed
	if remWarn < 0 {
		remWarn = 0
	}

	warnRes, err := calendar.AddWorkingDuration(sched, overrides, nowUTC, remWarn, sched.Timezone)
	if err != nil {
		return nil, err
	}
	breachRes, err := calendar.AddWorkingDuration(sched, overrides, nowUTC, remBreach, sched.Timezone)
	if err != nil {
		return nil, err
	}
	warnAt := warnRes.TargetUTC.UTC().Truncate(time.Second)
	breachAt := breachRes.TargetUTC.UTC().Truncate(time.Second)

	qUpd, argsUpd, err := e.db.Builder().
		Update("sla_runtime_tracker").
		Set("policy_id", newPol.ID).
		Set("target_seconds", newTarget).
		Set("timer_version", newVersion).
		Set("elapsed_work_seconds", elapsed).
		Set("last_state_change_utc", nowUTC).
		Set("warn_at_utc", warnAt).
		Set("breach_at_utc", breachAt).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": row.ID}).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, qUpd, argsUpd...); err != nil {
		return nil, err
	}
	if err := e.enqueueTriggers(ctx, tc.TenantID, row.ID, entityRef, recordID, newVersion, warnAt, breachAt, nowUTC); err != nil {
		return nil, err
	}
	return e.GetTracker(ctx, entityRef, recordID)
}

// Complete finalizes the SLA tracker on ticket resolution, incrementing timer_version to invalidate pending triggers.
func (e *Engine) Complete(ctx context.Context, entityRef string, recordID int64, nowUTC time.Time) (*Tracker, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	nowUTC = normalizeNow(nowUTC)
	row, err := e.getRawTracker(ctx, tc.TenantID, entityRef, recordID)
	if err != nil {
		return nil, err
	}
	if row.Status == StatusMet || row.Status == StatusBreached {
		return e.GetTracker(ctx, entityRef, recordID)
	}

	pol, _ := e.getPolicyByID(ctx, tc.TenantID, row.PolicyID)
	var schedID int64
	if pol != nil {
		schedID = pol.ScheduleID
	}
	sched, overrides := e.loadCalendar(ctx, tc.TenantID, schedID)

	elapsed := row.ElapsedWorkSeconds
	if row.Status == StatusRunning {
		delta, _ := calendar.ElapsedWorkingSeconds(sched, overrides, row.LastStateChangeUTC.UTC(), nowUTC)
		elapsed += delta
	}

	finalStatus := StatusMet
	if elapsed > row.TargetSeconds {
		finalStatus = StatusBreached
	}
	newVersion := row.TimerVersion + 1

	qUpd, argsUpd, err := e.db.Builder().
		Update("sla_runtime_tracker").
		Set("status", finalStatus).
		Set("timer_version", newVersion).
		Set("elapsed_work_seconds", elapsed).
		Set("last_state_change_utc", nowUTC).
		Set("completed_at_utc", nowUTC).
		Set("updated_at_utc", nowUTC).
		Where(sq.Eq{"tenant_id": tc.TenantID, "id": row.ID}).
		ToSql()
	if err != nil {
		return nil, err
	}
	if err := e.db.ExecTenant(ctx, qUpd, argsUpd...); err != nil {
		return nil, err
	}
	return e.GetTracker(ctx, entityRef, recordID)
}

// DispatchDueTriggers claims due PENDING rows in sys_delay_trigger using SELECT ... FOR UPDATE SKIP LOCKED
// (on Postgres/MySQL; portable fallback on local SQLite), discards stale timer_version rows in O(1)
// as OBSOLETE, and fires active WARN/BREACH triggers.
func (e *Engine) DispatchDueTriggers(ctx context.Context, asOfUTC time.Time, limit int) (*DispatchSummary, error) {
	tc, err := dialect.TenantFromContext(ctx)
	if err != nil {
		return nil, err
	}
	asOfUTC = normalizeNow(asOfUTC)
	if limit <= 0 {
		limit = 50
	}

	qb := e.db.Builder().
		Select("id", "tenant_id", "tracker_id", "entity_ref", "record_id", "trigger_type", "timer_version", "fire_at_utc", "status", "fired_at_utc", "payload_json", "created_at_utc").
		From("sys_delay_trigger").
		Where(sq.Eq{"tenant_id": tc.TenantID, "status": TriggerStatusPending}).
		Where(sq.LtOrEq{"fire_at_utc": asOfUTC}).
		OrderBy("fire_at_utc ASC, id ASC").
		Limit(uint64(limit))

	strategy := "SELECT ... FOR UPDATE SKIP LOCKED"
	if e.db.Dialect().Name() == dialect.DialectPostgres || e.db.Dialect().Name() == dialect.DialectMySQL {
		qb = qb.Suffix("FOR UPDATE SKIP LOCKED")
	} else {
		strategy = "SQLite serialized lock (FOR UPDATE SKIP LOCKED on PG/MySQL)"
	}

	q, args, err := qb.ToSql()
	if err != nil {
		return nil, err
	}

	var dueRows []dbTriggerRow
	if err := e.db.SelectTenant(ctx, &dueRows, q, args...); err != nil {
		return nil, err
	}

	summary := &DispatchSummary{
		ScannedCount: len(dueRows),
		Events:       []DispatchEvent{},
		SQLStrategy:  strategy,
	}

	for _, trig := range dueRows {
		// O(1) timer_version freshness check against sla_runtime_tracker
		trackerRow, tErr := e.getRawTracker(ctx, tc.TenantID, trig.EntityRef, trig.RecordID)
		if tErr != nil || trackerRow.Status != StatusRunning || trackerRow.TimerVersion != trig.TimerVersion {
			qObs, argsObs, _ := e.db.Builder().
				Update("sys_delay_trigger").
				Set("status", TriggerStatusObsolete).
				Set("fired_at_utc", asOfUTC).
				Where(sq.Eq{"tenant_id": tc.TenantID, "id": trig.ID}).
				ToSql()
			_ = e.db.ExecTenant(ctx, qObs, argsObs...)
			summary.ObsoleteCount++
			continue
		}

		qFire, argsFire, _ := e.db.Builder().
			Update("sys_delay_trigger").
			Set("status", TriggerStatusFired).
			Set("fired_at_utc", asOfUTC).
			Where(sq.Eq{"tenant_id": tc.TenantID, "id": trig.ID}).
			ToSql()
		if err := e.db.ExecTenant(ctx, qFire, argsFire...); err != nil {
			return summary, err
		}

		if trig.TriggerType == TriggerBreach {
			qBr, argsBr, _ := e.db.Builder().
				Update("sla_runtime_tracker").
				Set("status", StatusBreached).
				Set("updated_at_utc", asOfUTC).
				Where(sq.Eq{"tenant_id": tc.TenantID, "id": trackerRow.ID}).
				ToSql()
			_ = e.db.ExecTenant(ctx, qBr, argsBr...)
		}

		summary.FiredCount++
		summary.Events = append(summary.Events, DispatchEvent{
			TriggerID:    trig.ID,
			TrackerID:    trig.TrackerID,
			EntityRef:    trig.EntityRef,
			RecordID:     trig.RecordID,
			TriggerType:  trig.TriggerType,
			TimerVersion: trig.TimerVersion,
			FireAtUTC:    trig.FireAtUTC.UTC(),
		})
	}
	return summary, nil
}

func normalizeNow(t time.Time) time.Time {
	if t.IsZero() {
		return time.Now().UTC().Truncate(time.Second)
	}
	return t.UTC().Truncate(time.Second)
}
