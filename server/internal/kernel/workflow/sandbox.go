package workflow

import (
	"fmt"
	"strings"
	"sync/atomic"
	"time"

	"github.com/dop251/goja"
)

const (
	DefaultGojaTimeoutMS = 200
	MaxGojaTimeoutMS     = 200
)

// RunGojaTransform executes a pure-Go JS payload transformation script inside a dop251/goja VM
// guarded by a strict circuit breaker (capped at 200ms) so untrusted or buggy scripts can never
// block workflow execution or leak goroutines.
func RunGojaTransform(script string, input map[string]any, timeoutMs int) (*SandboxResult, error) {
	if timeoutMs <= 0 || timeoutMs > MaxGojaTimeoutMS {
		timeoutMs = DefaultGojaTimeoutMS
	}
	trimmed := strings.TrimSpace(script)
	if trimmed == "" {
		return &SandboxResult{Output: input, ElapsedMS: 0, TimedOut: false}, nil
	}

	vm := goja.New()
	if input == nil {
		input = map[string]any{}
	}
	if err := vm.Set("input", input); err != nil {
		return nil, fmt.Errorf("bind goja input: %w", err)
	}

	var timedOut atomic.Bool
	timer := time.AfterFunc(time.Duration(timeoutMs)*time.Millisecond, func() {
		timedOut.Store(true)
		vm.Interrupt("goja sandbox 200ms circuit breaker triggered")
	})
	defer timer.Stop()

	wrapped := fmt.Sprintf("(function(input) {\n%s\n})(input);", trimmed)
	start := time.Now()
	val, err := vm.RunString(wrapped)
	elapsed := time.Since(start).Milliseconds()

	if err != nil {
		if timedOut.Load() {
			return &SandboxResult{
				ElapsedMS: elapsed,
				TimedOut:  true,
				ErrorMsg:  ErrSandboxTimeout.Error(),
			}, ErrSandboxTimeout
		}
		return &SandboxResult{
			ElapsedMS: elapsed,
			TimedOut:  false,
			ErrorMsg:  err.Error(),
		}, fmt.Errorf("goja script error: %w", err)
	}

	var out any
	if val != nil && !goja.IsUndefined(val) && !goja.IsNull(val) {
		out = val.Export()
	} else {
		out = input
	}

	return &SandboxResult{
		Output:    out,
		ElapsedMS: elapsed,
		TimedOut:  false,
	}, nil
}
