package drivers

import (
	"context"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/mount"

	agentv1 "byrgi/gen/agent/v1"
)

const (
	AgentPort = 8080
	// agentHome is the image user's home; a named volume there keeps the
	// session database and agent state across releases.
	agentHome = "/home/docker-agent"
	agentUID  = 100
)

// Cagent runs Docker Agent (formerly cagent) with its HTTP API. The config
// is rendered by the control plane; the agent id in the API is the service
// name.
type Cagent struct {
	Docker       *Docker
	ReadyTimeout time.Duration
}

func (c *Cagent) Name() string { return "agent.cagent" }

func (c *Cagent) Validate(cmd *agentv1.DeployCommand) error {
	s := cmd.GetCagent()
	if s == nil || s.Image == "" || s.Config == "" || s.AuthToken == "" {
		return fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "agent spec requires an image, a config and an auth token")
	}
	return nil
}

func (c *Cagent) Apply(ctx context.Context, cmd *agentv1.DeployCommand, report Reporter) (string, error) {
	s := cmd.GetCagent()
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_PULLING, "pulling "+s.Image, 0)
	if err := c.Docker.Pull(ctx, s.Image); err != nil {
		return "", err
	}
	netName, err := c.Docker.EnsureNetwork(ctx, cmd.ProjectSlug, cmd.Environment)
	if err != nil {
		return "", err
	}
	env := []string{"TELEMETRY_ENABLED=false"}
	for k, v := range s.Env {
		env = append(env, k+"="+v)
	}
	labels := baseLabels(cmd)
	labels[LabelDriver] = c.Name()
	c.Docker.traefikLabels(labels, cmd, s.Domain, AgentPort)
	cfg := &container.Config{
		Image: s.Image,
		Cmd: []string{"serve", "api", "/agents",
			"--listen", fmt.Sprintf("0.0.0.0:%d", AgentPort),
			"--auth-token", s.AuthToken,
			"--session-db", agentHome + "/session.db",
			// Sessions may not pick a working dir outside the agent's own.
			"--session-workingdir-root", "/work"},
		Env:    env,
		Labels: labels,
	}
	host := &container.HostConfig{
		Mounts: []mount.Mount{{Type: mount.TypeVolume, Target: agentHome,
			Source: fmt.Sprintf("byrgi-%s-%s-agent-%s", cmd.ProjectSlug, cmd.Environment, cmd.ServiceName)}},
		RestartPolicy: container.RestartPolicy{Name: container.RestartPolicyUnlessStopped},
		LogConfig:     container.LogConfig{Type: "json-file", Config: map[string]string{"max-size": "20m", "max-file": "3"}},
		SecurityOpt:   []string{"no-new-privileges"},
	}
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_STARTING, "starting agent", 0)
	id, err := c.Docker.Run(ctx, ContainerName(cmd), cfg, host, netName, cmd.ServiceName,
		File{Path: "/agents/" + cmd.ServiceName + ".yaml", Mode: 0o644, UID: agentUID, Data: []byte(s.Config)})
	if err != nil {
		return "", err
	}
	timeout := c.ReadyTimeout
	if timeout == 0 {
		timeout = 2 * time.Minute
	}
	// Ready when the API answers and lists this agent (the config loaded).
	hc := &http.Client{Timeout: 3 * time.Second}
	err = waitHTTP(ctx, c.Docker, id, netName, timeout, func(ip string) bool {
		req, _ := http.NewRequestWithContext(ctx, "GET", fmt.Sprintf("http://%s:%d/api/agents", ip, AgentPort), nil)
		req.Header.Set("Authorization", "Bearer "+s.AuthToken)
		resp, err := hc.Do(req)
		if err != nil {
			return false
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
		return resp.StatusCode == 200 && strings.Contains(string(body), `"name":"`+cmd.ServiceName+`"`)
	})
	return id, err
}
