// Package drivers turns deploy commands into running containers. Each
// workload kind (app, vLLM model, MCP gateway, cagent agent; later sandbox) is a Driver, so
// an integration can be replaced without touching the agent or control plane.
package drivers

import (
	"context"
	"errors"
	"fmt"

	agentv1 "byrgi/gen/agent/v1"
)

// Reporter sends status updates for one deployment back to the control plane.
type Reporter func(phase agentv1.DeploymentPhase, msg string, progress float64)

type Driver interface {
	// Name is the driver key, e.g. "app" or "model.vllm".
	Name() string
	// Validate checks a command before any work starts.
	Validate(cmd *agentv1.DeployCommand) error
	// Apply starts the new deployment and blocks until it is healthy (or
	// fails). It must be idempotent for the same deployment ID. It does not
	// stop the previous deployment; the agent does that after success.
	Apply(ctx context.Context, cmd *agentv1.DeployCommand, report Reporter) (containerID string, err error)
}

// Failure is an error with a typed reason the UI can show.
type Failure struct {
	Reason agentv1.FailureReason
	Err    error
}

func (f *Failure) Error() string { return f.Err.Error() }
func (f *Failure) Unwrap() error { return f.Err }

func fail(reason agentv1.FailureReason, format string, args ...any) error {
	return &Failure{Reason: reason, Err: fmt.Errorf(format, args...)}
}

// ReasonOf extracts the failure reason from err.
func ReasonOf(err error) agentv1.FailureReason {
	var f *Failure
	if errors.As(err, &f) {
		return f.Reason
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return agentv1.FailureReason_FAILURE_REASON_READINESS_TIMEOUT
	}
	return agentv1.FailureReason_FAILURE_REASON_INTERNAL
}

// For picks the driver for a command.
func For(cmd *agentv1.DeployCommand, all ...Driver) (Driver, error) {
	var key string
	switch cmd.Spec.(type) {
	case *agentv1.DeployCommand_App:
		key = "app"
	case *agentv1.DeployCommand_Vllm:
		key = "model.vllm"
	case *agentv1.DeployCommand_McpGateway:
		key = "mcp.gateway"
	case *agentv1.DeployCommand_Cagent:
		key = "agent.cagent"
	default:
		return nil, fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "command has no spec")
	}
	for _, d := range all {
		if d.Name() == key {
			return d, nil
		}
	}
	return nil, fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "driver %s is not available on this node", key)
}
