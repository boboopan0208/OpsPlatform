package sla

import (
	"time"

	"ops-platform/server/internal/kernel/metadata"
)

const (
	StatusRunning  = "RUNNING"
	StatusPaused   = "PAUSED"
	StatusMet      = "MET"
	StatusBreached = "BREACHED"
)

const (
	TriggerWarn   = "WARN"
	TriggerBreach = "BREACH"
)

const (
	TriggerStatusPending  = "PENDING"
	TriggerStatusFired    = "FIRED"
	TriggerStatusObsolete = "OBSOLETE"
)

// Policy defines an expr-driven SLA agreement bound to a tenant work schedule.
type Policy struct {
	ID              int64             `json:"id"`
	TenantID        int64             `json:"tenantId"`
	Code            string            `json:"code"`
	Name            metadata.I18nText `json:"name"`
	MatchExpr       string            `json:"matchExpr"`
	ResponseMinutes int64             `json:"responseMinutes"`
	ResolveMinutes  int64             `json:"resolveMinutes"`
	WarnPercent     int               `json:"warnPercent"`
	ScheduleID      int64             `json:"scheduleId"`
	PriorityOrder   int               `json:"priorityOrder"`
	Enabled         bool              `json:"enabled"`
}

// MatchContext is passed to expr-lang/expr for strongly-typed SLA policy matching.
type MatchContext struct {
	Priority   string `expr:"priority"`
	State      string `expr:"state"`
	SiteRegion string `expr:"siteRegion"`
	EnvTier    string `expr:"envTier"`
	BundleID   string `expr:"bundleId"`
}

// Tracker mirrors sla_runtime_tracker with O(1) lock-free timer_version invalidation.
type Tracker struct {
	ID                 int64             `json:"id,string"`
	TenantID           int64             `json:"tenantId"`
	EntityRef          string            `json:"entityRef"`
	RecordID           int64             `json:"recordId,string"`
	PolicyID           int64             `json:"policyId"`
	PolicyCode         string            `json:"policyCode"`
	PolicyName         metadata.I18nText `json:"policyName"`
	MetricType         string            `json:"metricType"` // RESOLUTION
	Status             string            `json:"status"`     // RUNNING | PAUSED | MET | BREACHED
	TimerVersion       int64             `json:"timerVersion"`
	TargetSeconds      int64             `json:"targetSeconds"`
	ElapsedWorkSeconds int64             `json:"elapsedWorkSeconds"`
	RemainingSeconds   int64             `json:"remainingSeconds"`
	LastStateChangeUTC time.Time         `json:"lastStateChangeUtc"`
	WarnAtUTC          *time.Time        `json:"warnAtUtc,omitempty"`
	BreachAtUTC        *time.Time        `json:"breachAtUtc,omitempty"`
	CompletedAtUTC     *time.Time        `json:"completedAtUtc,omitempty"`
	UpdatedAtUTC       time.Time         `json:"updatedAtUtc"`
}

// DelayTrigger mirrors sys_delay_trigger (processed via SELECT ... FOR UPDATE SKIP LOCKED).
type DelayTrigger struct {
	ID           int64      `json:"id,string"`
	TenantID     int64      `json:"tenantId"`
	TrackerID    int64      `json:"trackerId,string"`
	EntityRef    string     `json:"entityRef"`
	RecordID     int64      `json:"recordId,string"`
	TriggerType  string     `json:"triggerType"` // WARN | BREACH
	TimerVersion int64      `json:"timerVersion"`
	FireAtUTC    time.Time  `json:"fireAtUtc"`
	Status       string     `json:"status"` // PENDING | FIRED | OBSOLETE
	FiredAtUTC   *time.Time `json:"firedAtUtc,omitempty"`
	PayloadJSON  string     `json:"payloadJson"`
	CreatedAtUTC time.Time  `json:"createdAtUtc"`
}

// DispatchEvent describes a validly fired SLA trigger for downstream escalation hooks.
type DispatchEvent struct {
	TriggerID    int64     `json:"triggerId,string"`
	TrackerID    int64     `json:"trackerId,string"`
	EntityRef    string    `json:"entityRef"`
	RecordID     int64     `json:"recordId,string"`
	TriggerType  string    `json:"triggerType"`
	TimerVersion int64     `json:"timerVersion"`
	FireAtUTC    time.Time `json:"fireAtUtc"`
}

// DispatchSummary summarizes one non-polling sys_delay_trigger dispatch sweep.
type DispatchSummary struct {
	ScannedCount  int             `json:"scannedCount"`
	FiredCount    int             `json:"firedCount"`
	ObsoleteCount int             `json:"obsoleteCount"`
	Events        []DispatchEvent `json:"events"`
	SQLStrategy   string          `json:"sqlStrategy"`
}
