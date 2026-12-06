package incident

import (
	"errors"
	"fmt"
	"strings"
)

const (
	StateNew        = "NEW"
	StateAssigned   = "ASSIGNED"
	StateInProgress = "IN_PROGRESS"
	StatePending    = "PENDING"
	StateResolved   = "RESOLVED"
	StateClosed     = "CLOSED"
)

var (
	ErrInvalidTransition = errors.New("invalid incident state transition")
	ErrClosedTicketLock  = errors.New("closed incident is locked for edits")
)

var allowedTransitions = map[string][]string{
	StateNew:        {StateAssigned, StateInProgress},
	StateAssigned:   {StateInProgress, StatePending, StateResolved},
	StateInProgress: {StatePending, StateResolved},
	StatePending:    {StateInProgress, StateResolved},
	StateResolved:   {StateClosed, StateInProgress}, // Reopen allowed from RESOLVED -> IN_PROGRESS
	StateClosed:     {},
}

// CanTransition reports whether moving from currentState to targetState is legal.
func CanTransition(currentState, targetState string) bool {
	cur := strings.ToUpper(strings.TrimSpace(currentState))
	dst := strings.ToUpper(strings.TrimSpace(targetState))
	for _, next := range allowedTransitions[cur] {
		if next == dst {
			return true
		}
	}
	return false
}

// AllowedNextStates returns all legal next states from currentState.
func AllowedNextStates(currentState string) []string {
	next := allowedTransitions[strings.ToUpper(strings.TrimSpace(currentState))]
	out := make([]string, len(next))
	copy(out, next)
	return out
}

// ValidateTransition returns a descriptive error if the transition is disallowed.
func ValidateTransition(currentState, targetState string) error {
	if !CanTransition(currentState, targetState) {
		return fmt.Errorf("%w: %s -> %s", ErrInvalidTransition, currentState, targetState)
	}
	return nil
}

// SLAAction classifies what event-driven SLA hook a state transition triggers.
type SLAAction string

const (
	SLAActionNone     SLAAction = "NONE"
	SLAActionPause    SLAAction = "PAUSE"
	SLAActionResume   SLAAction = "RESUME"
	SLAActionComplete SLAAction = "COMPLETE"
)

// ResolveSLAAction maps a backbone state transition to its event-driven SLA clock command.
func ResolveSLAAction(fromState, toState string) SLAAction {
	from := strings.ToUpper(strings.TrimSpace(fromState))
	to := strings.ToUpper(strings.TrimSpace(toState))
	switch to {
	case StatePending:
		return SLAActionPause
	case StateInProgress:
		if from == StatePending || from == StateResolved {
			return SLAActionResume
		}
		return SLAActionNone
	case StateResolved, StateClosed:
		return SLAActionComplete
	default:
		return SLAActionNone
	}
}
