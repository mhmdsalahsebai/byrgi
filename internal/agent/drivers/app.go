package drivers

import (
	"context"
	"errors"
	"fmt"
	"net"
	"strings"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/mount"

	agentv1 "byrgi/gen/agent/v1"
)

// App runs a container image (existing images only, no builds).
type App struct {
	Docker       *Docker
	ReadyTimeout time.Duration
}

func (a *App) Name() string { return "app" }

func (a *App) Validate(cmd *agentv1.DeployCommand) error {
	s := cmd.GetApp()
	if s == nil || s.Image == "" {
		return fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "app spec requires an image")
	}
	for _, v := range s.Volumes {
		if !strings.HasPrefix(v.Target, "/") || strings.ContainsAny(v.Name, "/:") {
			return fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "invalid volume %s:%s", v.Name, v.Target)
		}
	}
	return nil
}

func (a *App) Apply(ctx context.Context, cmd *agentv1.DeployCommand, report Reporter) (string, error) {
	s := cmd.GetApp()
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_PULLING, "pulling "+s.Image, 0)
	if err := a.Docker.Pull(ctx, s.Image); err != nil {
		return "", err
	}
	netName, err := a.Docker.EnsureNetwork(ctx, cmd.ProjectSlug, cmd.Environment)
	if err != nil {
		return "", err
	}

	env := make([]string, 0, len(s.Env))
	for k, v := range s.Env {
		env = append(env, k+"="+v)
	}
	labels := baseLabels(cmd)
	a.Docker.traefikLabels(labels, cmd, s.Domain, int(s.Port))

	var mounts []mount.Mount
	for _, v := range s.Volumes {
		mounts = append(mounts, mount.Mount{
			Type:   mount.TypeVolume,
			Source: fmt.Sprintf("byrgi-%s-%s-%s", cmd.ProjectSlug, cmd.Environment, v.Name), // scoped per project
			Target: v.Target,
		})
	}
	cfg := &container.Config{Image: s.Image, Env: env, Labels: labels}
	if len(s.Command) > 0 {
		cfg.Cmd = s.Command
	}
	host := &container.HostConfig{
		Mounts:        mounts,
		RestartPolicy: container.RestartPolicy{Name: container.RestartPolicyUnlessStopped},
		LogConfig:     container.LogConfig{Type: "json-file", Config: map[string]string{"max-size": "20m", "max-file": "3"}},
		SecurityOpt:   []string{"no-new-privileges"},
	}

	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_STARTING, "starting container", 0)
	id, err := a.Docker.Run(ctx, ContainerName(cmd), cfg, host, netName, cmd.ServiceName)
	if err != nil {
		return "", err
	}
	if err := a.waitReady(ctx, id, netName, int(s.Port)); err != nil {
		return id, err
	}
	return id, nil
}

// waitReady: the container must accept TCP on its port (if any) and stay up.
func (a *App) waitReady(ctx context.Context, id, netName string, port int) error {
	timeout := a.ReadyTimeout
	if timeout == 0 {
		timeout = 3 * time.Minute
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	var stableSince time.Time
	for {
		running, code, _, ip, err := a.Docker.State(ctx, id, netName)
		if err != nil {
			return err
		}
		if !running {
			stableSince = time.Time{}
			if code != 0 {
				return fail(agentv1.FailureReason_FAILURE_REASON_CONTAINER_EXITED, "container exited with code %d:\n%s", code, a.Docker.Tail(context.Background(), id, 30))
			}
		} else {
			if stableSince.IsZero() {
				stableSince = time.Now()
			}
			portOK := port == 0
			if !portOK && ip != "" {
				if c, err := net.DialTimeout("tcp", net.JoinHostPort(ip, fmt.Sprint(port)), 2*time.Second); err == nil {
					c.Close()
					portOK = true
				}
			}
			if portOK && time.Since(stableSince) >= 5*time.Second {
				return nil
			}
		}
		select {
		case <-ctx.Done():
			if errors.Is(ctx.Err(), context.DeadlineExceeded) {
				return fail(agentv1.FailureReason_FAILURE_REASON_READINESS_TIMEOUT, "app did not become ready on port %d within %s", port, timeout)
			}
			return ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}
