package calendar

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"
	_ "time/tzdata" // Embed full IANA tzdata for zero-dependency static binaries on Windows & scratch Linux
)

// OverrideType classifies calendar date overrides.
type OverrideType string

const (
	OverrideHoliday       OverrideType = "HOLIDAY"
	OverrideMakeupWorkday OverrideType = "MAKEUP_WORKDAY"
	OverrideCustomShift   OverrideType = "CUSTOM_SHIFT"
)

// ShiftSegment represents a local HH:MM working interval within a day.
// If EndMinutes <= StartMinutes (and EndMinutes != 1440), the shift crosses midnight into the next day.
type ShiftSegment struct {
	Start string `json:"start"` // "09:00"
	End   string `json:"end"`   // "12:00" or "24:00"
}

// WorkSchedule defines an IANA timezone-bound work calendar with weekday shift segments.
type WorkSchedule struct {
	ID           int64                    `json:"id"`
	Code         string                   `json:"code"`
	Timezone     string                   `json:"timezone"`
	WeeklyShifts map[int][]ShiftSegment   `json:"weeklyShifts"` // 0=Sunday .. 6=Saturday
}

// ScheduleOverride overrides a specific local YYYY-MM-DD date in a WorkSchedule.
type ScheduleOverride struct {
	ID           int64          `json:"id"`
	ScheduleID   int64          `json:"scheduleId"`
	OverrideDate string         `json:"overrideDate"` // YYYY-MM-DD in schedule local timezone
	OverrideType OverrideType   `json:"overrideType"`
	Shifts       []ShiftSegment `json:"shifts"`
	ReasonZhCN   string         `json:"reasonZhCn,omitempty"`
	ReasonEnUS   string         `json:"reasonEnUs,omitempty"`
}

// TimeWindowUTC represents a half-open [StartUTC, EndUTC) working window strictly in UTC.
type TimeWindowUTC struct {
	StartUTC time.Time `json:"startUtc"`
	EndUTC   time.Time `json:"endUtc"`
}

// TimezoneResolution captures the 3-tier fallback result: User -> Site -> Tenant -> UTC.
type TimezoneResolution struct {
	EffectiveTimezone string `json:"effectiveTimezone"`
	Source            string `json:"source"` // "USER_PREFERENCE" | "SITE" | "TENANT_DEFAULT" | "UTC_FALLBACK"
	UTCOffset         string `json:"utcOffset"`
}

// ResolveEffectiveTimezone resolves display timezone following:
// user preference -> site timezone -> tenant default timezone -> UTC.
func ResolveEffectiveTimezone(userPrefTZ, siteTZ, tenantDefaultTZ string, atUTC time.Time) TimezoneResolution {
	candidates := []struct {
		tz     string
		source string
	}{
		{strings.TrimSpace(userPrefTZ), "USER_PREFERENCE"},
		{strings.TrimSpace(siteTZ), "SITE"},
		{strings.TrimSpace(tenantDefaultTZ), "TENANT_DEFAULT"},
	}
	if atUTC.IsZero() {
		atUTC = time.Now().UTC()
	}

	for _, c := range candidates {
		if c.tz == "" {
			continue
		}
		if loc, err := time.LoadLocation(c.tz); err == nil {
			return TimezoneResolution{
				EffectiveTimezone: c.tz,
				Source:            c.source,
				UTCOffset:         formatOffset(atUTC.In(loc)),
			}
		}
	}

	return TimezoneResolution{
		EffectiveTimezone: "UTC",
		Source:            "UTC_FALLBACK",
		UTCOffset:         "+00:00",
	}
}

func formatOffset(t time.Time) string {
	_, sec := t.Zone()
	sign := "+"
	if sec < 0 {
		sign = "-"
		sec = -sec
	}
	h := sec / 3600
	m := (sec % 3600) / 60
	return fmt.Sprintf("%s%02d:%02d", sign, h, m)
}

// ParseHHMM converts "HH:MM" (or "24:00") into minutes since midnight [0..1440].
func ParseHHMM(raw string) (int, error) {
	parts := strings.Split(strings.TrimSpace(raw), ":")
	if len(parts) != 2 {
		return 0, fmt.Errorf("invalid HH:MM format: %q", raw)
	}
	h, err := strconv.Atoi(parts[0])
	if err != nil {
		return 0, fmt.Errorf("invalid hour in %q: %w", raw, err)
	}
	m, err := strconv.Atoi(parts[1])
	if err != nil {
		return 0, fmt.Errorf("invalid minute in %q: %w", raw, err)
	}
	if h == 24 && m == 0 {
		return 1440, nil
	}
	if h < 0 || h > 23 || m < 0 || m > 59 {
		return 0, fmt.Errorf("time out of range: %q", raw)
	}
	return h*60 + m, nil
}

// StandardChinaWorkShifts returns the standard Chinese office shifts (09:00-12:00, 13:30-18:00).
func StandardChinaWorkShifts() []ShiftSegment {
	return []ShiftSegment{
		{Start: "09:00", End: "12:00"},
		{Start: "13:30", End: "18:00"},
	}
}

// WorkingWindows computes the sorted, merged UTC working time windows intersecting [fromUTC, toUTC).
func WorkingWindows(sched WorkSchedule, overrides []ScheduleOverride, fromUTC, toUTC time.Time) ([]TimeWindowUTC, error) {
	fromUTC = fromUTC.UTC()
	toUTC = toUTC.UTC()
	if !toUTC.After(fromUTC) {
		return nil, nil
	}

	loc, err := time.LoadLocation(sched.Timezone)
	if err != nil {
		return nil, fmt.Errorf("load schedule timezone %q: %w", sched.Timezone, err)
	}

	ovByDate := make(map[string]ScheduleOverride, len(overrides))
	for _, ov := range overrides {
		ovByDate[ov.OverrideDate] = ov
	}

	// Iterate from one day before local start (to capture cross-midnight shifts from previous day)
	// through one day after local end.
	startLocal := fromUTC.In(loc)
	endLocal := toUTC.In(loc)
	dayCursor := time.Date(startLocal.Year(), startLocal.Month(), startLocal.Day(), 0, 0, 0, 0, loc).AddDate(0, 0, -1)
	endDay := time.Date(endLocal.Year(), endLocal.Month(), endLocal.Day(), 0, 0, 0, 0, loc).AddDate(0, 0, 1)

	var rawWindows []TimeWindowUTC

	for !dayCursor.After(endDay) {
		dateKey := dayCursor.Format("2006-01-02")
		shifts := resolveDayShifts(sched, ovByDate, dayCursor.Weekday(), dateKey)

		for _, seg := range shifts {
			startMin, err := ParseHHMM(seg.Start)
			if err != nil {
				return nil, err
			}
			endMin, err := ParseHHMM(seg.End)
			if err != nil {
				return nil, err
			}
			if startMin == endMin {
				continue
			}

			segStartLocal := time.Date(dayCursor.Year(), dayCursor.Month(), dayCursor.Day(), startMin/60, startMin%60, 0, 0, loc)
			var segEndLocal time.Time
			if endMin == 1440 {
				segEndLocal = dayCursor.AddDate(0, 0, 1)
			} else if endMin > startMin {
				segEndLocal = time.Date(dayCursor.Year(), dayCursor.Month(), dayCursor.Day(), endMin/60, endMin%60, 0, 0, loc)
			} else {
				// Cross-midnight shift (e.g., 22:00 -> 06:00 next day)
				nextDay := dayCursor.AddDate(0, 0, 1)
				segEndLocal = time.Date(nextDay.Year(), nextDay.Month(), nextDay.Day(), endMin/60, endMin%60, 0, 0, loc)
			}

			winStart := segStartLocal.UTC()
			winEnd := segEndLocal.UTC()

			// Intersect with [fromUTC, toUTC)
			if winStart.Before(fromUTC) {
				winStart = fromUTC
			}
			if winEnd.After(toUTC) {
				winEnd = toUTC
			}
			if winEnd.After(winStart) {
				rawWindows = append(rawWindows, TimeWindowUTC{StartUTC: winStart, EndUTC: winEnd})
			}
		}

		dayCursor = dayCursor.AddDate(0, 0, 1)
	}

	return mergeWindows(rawWindows), nil
}

func resolveDayShifts(sched WorkSchedule, ovByDate map[string]ScheduleOverride, weekday time.Weekday, dateKey string) []ShiftSegment {
	if ov, ok := ovByDate[dateKey]; ok {
		switch ov.OverrideType {
		case OverrideHoliday:
			return nil
		case OverrideMakeupWorkday:
			if len(ov.Shifts) > 0 {
				return ov.Shifts
			}
			// Default makeup workday inherits Monday shifts (or standard China office shifts)
			if mon := sched.WeeklyShifts[int(time.Monday)]; len(mon) > 0 {
				return mon
			}
			return StandardChinaWorkShifts()
		case OverrideCustomShift:
			return ov.Shifts
		}
	}
	return sched.WeeklyShifts[int(weekday)]
}

func mergeWindows(windows []TimeWindowUTC) []TimeWindowUTC {
	if len(windows) <= 1 {
		return windows
	}
	sort.Slice(windows, func(i, j int) bool {
		return windows[i].StartUTC.Before(windows[j].StartUTC)
	})
	merged := []TimeWindowUTC{windows[0]}
	for _, w := range windows[1:] {
		last := &merged[len(merged)-1]
		if !w.StartUTC.After(last.EndUTC) {
			if w.EndUTC.After(last.EndUTC) {
				last.EndUTC = w.EndUTC
			}
		} else {
			merged = append(merged, w)
		}
	}
	return merged
}

// ElapsedWorkingSeconds returns the exact number of working seconds in [fromUTC, toUTC).
func ElapsedWorkingSeconds(sched WorkSchedule, overrides []ScheduleOverride, fromUTC, toUTC time.Time) (int64, error) {
	windows, err := WorkingWindows(sched, overrides, fromUTC, toUTC)
	if err != nil {
		return 0, err
	}
	var total time.Duration
	for _, w := range windows {
		total += w.EndUTC.Sub(w.StartUTC)
	}
	return int64(total / time.Second), nil
}

// SimulationDayTrace records how each date impacted a forward working-time calculation.
type SimulationDayTrace struct {
	DateLocal       string `json:"dateLocal"`
	Kind            string `json:"kind"` // "WORKDAY" | "WEEKEND" | "HOLIDAY" | "MAKEUP_WORKDAY" | "CUSTOM_SHIFT"
	WorkMinutesUsed int64  `json:"workMinutesUsed"`
	ReasonZhCN      string `json:"reasonZhCn,omitempty"`
	ReasonEnUS      string `json:"reasonEnUs,omitempty"`
}

// SimulationResult summarizes a forward SLA/working-duration target calculation.
type SimulationResult struct {
	StartUTC           time.Time            `json:"startUtc"`
	TargetUTC          time.Time            `json:"targetUtc"`
	ScheduleTimezone   string               `json:"scheduleTimezone"`
	DisplayTimezone    string               `json:"displayTimezone"`
	TargetLocalDisplay string               `json:"targetLocalDisplay"`
	RequestedSeconds   int64                `json:"requestedSeconds"`
	AppliedOverrides   []ScheduleOverride   `json:"appliedOverrides"`
	DayTraces          []SimulationDayTrace `json:"dayTraces"`
}

// AddWorkingDuration forward-calculates the exact UTC timestamp after consuming
// `durationSeconds` of working time, respecting weekends, lunch breaks, statutory
// holidays, and Chinese weekend MAKEUP_WORKDAY overrides.
func AddWorkingDuration(sched WorkSchedule, overrides []ScheduleOverride, startUTC time.Time, durationSeconds int64, displayTZ string) (*SimulationResult, error) {
	startUTC = startUTC.UTC()
	if durationSeconds < 0 {
		return nil, fmt.Errorf("durationSeconds must be non-negative")
	}

	loc, err := time.LoadLocation(sched.Timezone)
	if err != nil {
		return nil, fmt.Errorf("load schedule timezone %q: %w", sched.Timezone, err)
	}
	dispLoc := loc
	if strings.TrimSpace(displayTZ) != "" {
		if dl, err := time.LoadLocation(displayTZ); err == nil {
			dispLoc = dl
		}
	}

	if durationSeconds == 0 {
		return &SimulationResult{
			StartUTC:           startUTC,
			TargetUTC:          startUTC,
			ScheduleTimezone:   sched.Timezone,
			DisplayTimezone:    dispLoc.String(),
			TargetLocalDisplay: startUTC.In(dispLoc).Format("2006-01-02 15:04:05 MST"),
			RequestedSeconds:   0,
			AppliedOverrides:   []ScheduleOverride{},
			DayTraces:          []SimulationDayTrace{},
		}, nil
	}

	ovByDate := make(map[string]ScheduleOverride, len(overrides))
	for _, ov := range overrides {
		ovByDate[ov.OverrideDate] = ov
	}

	remaining := time.Duration(durationSeconds) * time.Second
	cursor := startUTC
	const maxSearchDays = 366

	appliedSet := make(map[string]ScheduleOverride)
	var traces []SimulationDayTrace

	startLocal := startUTC.In(loc)
	dayCursor := time.Date(startLocal.Year(), startLocal.Month(), startLocal.Day(), 0, 0, 0, 0, loc)

	for i := 0; i < maxSearchDays; i++ {
		dateKey := dayCursor.Format("2006-01-02")
		dayEnd := dayCursor.AddDate(0, 0, 1)

		winFrom := cursor
		if dayCursor.UTC().After(winFrom) {
			winFrom = dayCursor.UTC()
		}
		winTo := dayEnd.UTC()

		dayWindows, err := WorkingWindows(sched, overrides, winFrom, winTo)
		if err != nil {
			return nil, err
		}

		kind := "WORKDAY"
		var reasonZh, reasonEn string
		if ov, ok := ovByDate[dateKey]; ok {
			kind = string(ov.OverrideType)
			reasonZh = ov.ReasonZhCN
			reasonEn = ov.ReasonEnUS
			appliedSet[dateKey] = ov
		} else if len(sched.WeeklyShifts[int(dayCursor.Weekday())]) == 0 {
			kind = "WEEKEND"
		}

		var usedToday time.Duration
		for _, w := range dayWindows {
			span := w.EndUTC.Sub(w.StartUTC)
			if remaining <= span {
				target := w.StartUTC.Add(remaining)
				usedToday += remaining
				traces = append(traces, SimulationDayTrace{
					DateLocal:       dateKey,
					Kind:            kind,
					WorkMinutesUsed: int64(usedToday / time.Minute),
					ReasonZhCN:      reasonZh,
					ReasonEnUS:      reasonEn,
				})
				appliedList := make([]ScheduleOverride, 0, len(appliedSet))
				for _, ov := range appliedSet {
					appliedList = append(appliedList, ov)
				}
				sort.Slice(appliedList, func(a, b int) bool {
					return appliedList[a].OverrideDate < appliedList[b].OverrideDate
				})
				return &SimulationResult{
					StartUTC:           startUTC,
					TargetUTC:          target.UTC(),
					ScheduleTimezone:   sched.Timezone,
					DisplayTimezone:    dispLoc.String(),
					TargetLocalDisplay: target.In(dispLoc).Format("2006-01-02 15:04:05 MST"),
					RequestedSeconds:   durationSeconds,
					AppliedOverrides:   appliedList,
					DayTraces:          traces,
				}, nil
			}
			remaining -= span
			usedToday += span
		}

		traces = append(traces, SimulationDayTrace{
			DateLocal:       dateKey,
			Kind:            kind,
			WorkMinutesUsed: int64(usedToday / time.Minute),
			ReasonZhCN:      reasonZh,
			ReasonEnUS:      reasonEn,
		})
		dayCursor = dayEnd
	}

	return nil, fmt.Errorf("work schedule has insufficient working capacity within %d days", maxSearchDays)
}

// IsWorkingTime reports whether atUTC falls inside an active working shift.
func IsWorkingTime(sched WorkSchedule, overrides []ScheduleOverride, atUTC time.Time) (bool, error) {
	windows, err := WorkingWindows(sched, overrides, atUTC.UTC(), atUTC.UTC().Add(time.Second))
	if err != nil {
		return false, err
	}
	return len(windows) > 0, nil
}
