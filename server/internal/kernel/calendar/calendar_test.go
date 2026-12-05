package calendar_test

import (
	"testing"
	"time"

	"ops-platform/server/internal/kernel/calendar"
)

func standardChinaSchedule() calendar.WorkSchedule {
	shifts := calendar.StandardChinaWorkShifts() // 09:00-12:00 (3h), 13:30-18:00 (4.5h) = 7.5h/day
	return calendar.WorkSchedule{
		ID:       1,
		Code:     "CN_STD_5X7_5",
		Timezone: "Asia/Shanghai",
		WeeklyShifts: map[int][]calendar.ShiftSegment{
			1: shifts,
			2: shifts,
			3: shifts,
			4: shifts,
			5: shifts,
		},
	}
}

func TestResolveEffectiveTimezoneFallbackChain(t *testing.T) {
	ref := time.Date(2026, 10, 1, 0, 0, 0, 0, time.UTC)

	r1 := calendar.ResolveEffectiveTimezone("America/New_York", "Asia/Singapore", "Asia/Shanghai", ref)
	if r1.EffectiveTimezone != "America/New_York" || r1.Source != "USER_PREFERENCE" {
		t.Fatalf("expected user preference timezone, got %+v", r1)
	}

	r2 := calendar.ResolveEffectiveTimezone("", "Asia/Singapore", "Asia/Shanghai", ref)
	if r2.EffectiveTimezone != "Asia/Singapore" || r2.Source != "SITE" {
		t.Fatalf("expected site timezone fallback, got %+v", r2)
	}

	r3 := calendar.ResolveEffectiveTimezone("Invalid/Zone", "", "Asia/Shanghai", ref)
	if r3.EffectiveTimezone != "Asia/Shanghai" || r3.Source != "TENANT_DEFAULT" || r3.UTCOffset != "+08:00" {
		t.Fatalf("expected tenant default fallback Asia/Shanghai (+08:00), got %+v", r3)
	}

	r4 := calendar.ResolveEffectiveTimezone("", "", "", ref)
	if r4.EffectiveTimezone != "UTC" || r4.Source != "UTC_FALLBACK" {
		t.Fatalf("expected UTC fallback, got %+v", r4)
	}
}

func TestChinaNationalDayHolidayAndMakeupWorkday(t *testing.T) {
	sched := standardChinaSchedule()
	// 2026-10-01 (Thu) & 2026-10-02 (Fri) are National Day HOLIDAY;
	// 2026-10-03 (Sat) is a Chinese weekend MAKEUP_WORKDAY!
	overrides := []calendar.ScheduleOverride{
		{
			ID:           1,
			ScheduleID:   1,
			OverrideDate: "2026-10-01",
			OverrideType: calendar.OverrideHoliday,
			ReasonZhCN:   "国庆节法定假",
			ReasonEnUS:   "National Day Holiday",
		},
		{
			ID:           2,
			ScheduleID:   1,
			OverrideDate: "2026-10-02",
			OverrideType: calendar.OverrideHoliday,
			ReasonZhCN:   "国庆节法定假",
			ReasonEnUS:   "National Day Holiday",
		},
		{
			ID:           3,
			ScheduleID:   1,
			OverrideDate: "2026-10-03",
			OverrideType: calendar.OverrideMakeupWorkday,
			Shifts:       calendar.StandardChinaWorkShifts(),
			ReasonZhCN:   "国庆周末调休补班",
			ReasonEnUS:   "National Day Weekend Makeup Workday",
		},
	}

	shanghai, _ := time.LoadLocation("Asia/Shanghai")
	// Start: 2026-09-30 16:00+08:00 (2h left on Sep 30: 16:00-18:00)
	// Add 6 hours (21600s):
	//   - Sep 30 consumes 2h (16:00-18:00) -> 4h remaining
	//   - Oct 01 HOLIDAY skipped (0h)
	//   - Oct 02 HOLIDAY skipped (0h)
	//   - Oct 03 Saturday MAKEUP_WORKDAY consumes 3h (09:00-12:00) + skips lunch (12:00-13:30) + consumes 1h (13:30-14:30)
	// Target MUST be 2026-10-03 14:30:00+08:00 == 2026-10-03T06:30:00Z!
	startUTC := time.Date(2026, 9, 30, 16, 0, 0, 0, shanghai).UTC()
	res, err := calendar.AddWorkingDuration(sched, overrides, startUTC, 6*3600, "Asia/Shanghai")
	if err != nil {
		t.Fatalf("AddWorkingDuration failed: %v", err)
	}

	wantUTC := time.Date(2026, 10, 3, 6, 30, 0, 0, time.UTC)
	if !res.TargetUTC.Equal(wantUTC) {
		t.Fatalf("TargetUTC = %s, want %s (traces=%+v)", res.TargetUTC.Format(time.RFC3339), wantUTC.Format(time.RFC3339), res.DayTraces)
	}
	if len(res.AppliedOverrides) != 3 {
		t.Fatalf("expected 3 applied overrides (2 holiday + 1 makeup workday), got %d", len(res.AppliedOverrides))
	}

	// Verify ElapsedWorkingSeconds is exact inverse
	elapsed, err := calendar.ElapsedWorkingSeconds(sched, overrides, startUTC, res.TargetUTC)
	if err != nil {
		t.Fatalf("ElapsedWorkingSeconds failed: %v", err)
	}
	if elapsed != 6*3600 {
		t.Fatalf("ElapsedWorkingSeconds = %d, want %d", elapsed, 6*3600)
	}

	// Verify IsWorkingTime on holiday vs makeup workday
	holidayNoon := time.Date(2026, 10, 1, 10, 0, 0, 0, shanghai).UTC()
	workingOnHoliday, _ := calendar.IsWorkingTime(sched, overrides, holidayNoon)
	if workingOnHoliday {
		t.Fatal("expected Oct 1 holiday 10:00 to be non-working")
	}

	makeupMorning := time.Date(2026, 10, 3, 10, 0, 0, 0, shanghai).UTC()
	workingOnMakeup, _ := calendar.IsWorkingTime(sched, overrides, makeupMorning)
	if !workingOnMakeup {
		t.Fatal("expected Oct 3 Saturday MAKEUP_WORKDAY 10:00 to be working")
	}
}

func TestCrossMidnightShift(t *testing.T) {
	sched := calendar.WorkSchedule{
		ID:       2,
		Code:     "NIGHT_OPS",
		Timezone: "UTC",
		WeeklyShifts: map[int][]calendar.ShiftSegment{
			1: {{Start: "22:00", End: "06:00"}}, // Monday night 22:00 -> Tuesday 06:00 (8h)
		},
	}

	// Start Tuesday 2026-10-06 02:00Z (inside Monday's cross-midnight shift)
	start := time.Date(2026, 10, 6, 2, 0, 0, 0, time.UTC)
	working, err := calendar.IsWorkingTime(sched, nil, start)
	if err != nil || !working {
		t.Fatalf("expected cross-midnight hour to be working, got working=%v err=%v", working, err)
	}

	elapsed, err := calendar.ElapsedWorkingSeconds(sched, nil, start, start.Add(5*time.Hour))
	if err != nil {
		t.Fatalf("ElapsedWorkingSeconds failed: %v", err)
	}
	if elapsed != 4*3600 { // 02:00 -> 06:00 is 4 hours
		t.Fatalf("expected 4h (14400s), got %d", elapsed)
	}
}
