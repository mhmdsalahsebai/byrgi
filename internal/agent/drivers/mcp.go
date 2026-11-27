package drivers

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"regexp"
	"strings"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/filters"
	"github.com/docker/docker/api/types/mount"
	"github.com/docker/docker/pkg/stdcopy"

	agentv1 "byrgi/gen/agent/v1"
)

const (
	MCPGatewayPort = 8811
	// mcpSecretsPath is one of the gateway's default secret locations.
	mcpSecretsPath = "/run/secrets/mcp_secret"
	mcpConfigPath  = "/byrgi/config.yaml"
)

// MCPGateway runs Docker MCP Gateway for one project environment. The
// gateway starts each allowed MCP server as its own container through the
// Docker socket and exposes only the allowed tools on :8811/mcp.
//
// The socket makes the gateway root-equivalent on the node, which is why its
// image and arguments are controlled by Byrgi and never by the user.
type MCPGateway struct {
	Docker       *Docker
	ReadyTimeout time.Duration
	// SocketPath is the node's Docker socket (default /var/run/docker.sock).
	SocketPath string
}

func (g *MCPGateway) Name() string { return "mcp.gateway" }

func (g *MCPGateway) Validate(cmd *agentv1.DeployCommand) error {
	s := cmd.GetMcpGateway()
	if s == nil || s.Image == "" || s.AuthToken == "" {
		return fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "mcp gateway spec requires an image and an auth token")
	}
	for k, v := range s.Secrets {
		if strings.ContainsAny(k, "=\n\r") || strings.ContainsAny(v, "\n\r") {
			return fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "secret %s contains a line break", k)
		}
	}
	return nil
}

// GatewayArgs builds the gateway command line. Every server gets a --tools
// entry, because once any --tools is given only listed tools are enabled.
func GatewayArgs(s *agentv1.McpGatewaySpec) []string {
	args := []string{
		"--transport=streaming", fmt.Sprintf("--port=%d", MCPGatewayPort),
		"--secrets=" + mcpSecretsPath,
		"--config=" + mcpConfigPath,
		"--log-calls", "--verify-signatures", "--block-secrets",
		"--watch=false",
	}
	if s.BlockNetwork {
		args = append(args, "--block-network")
	}
	var names []string
	for _, srv := range s.Servers {
		names = append(names, srv.Name)
		if len(srv.Tools) == 0 {
			args = append(args, "--tools="+srv.Name+":*")
		}
		for _, t := range srv.Tools {
			args = append(args, "--tools="+srv.Name+":"+t)
		}
	}
	if len(names) > 0 {
		args = append(args, "--servers="+strings.Join(names, ","))
	}
	return args
}

func (g *MCPGateway) Apply(ctx context.Context, cmd *agentv1.DeployCommand, report Reporter) (string, error) {
	s := cmd.GetMcpGateway()
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_PULLING, "pulling "+s.Image, 0)
	if err := g.Docker.Pull(ctx, s.Image); err != nil {
		return "", err
	}
	netName, err := g.Docker.EnsureNetwork(ctx, cmd.ProjectSlug, cmd.Environment)
	if err != nil {
		return "", err
	}
	sock := g.SocketPath
	if sock == "" {
		sock = "/var/run/docker.sock"
	}

	// Secrets file: "<catalog secret name>=<value>" lines, read by the gateway
	// and injected only into the server that declares the secret.
	var secrets strings.Builder
	for k, v := range s.Secrets {
		secrets.WriteString(k + "=" + v + "\n")
	}
	// Server settings: {"<server>": {"<key>": "<value>"}}; JSON is valid YAML.
	conf := map[string]map[string]string{}
	for _, srv := range s.Servers {
		if len(srv.Config) > 0 {
			conf[srv.Name] = srv.Config
		}
	}
	confJSON, err := json.Marshal(conf)
	if err != nil {
		return "", err
	}
	labels := baseLabels(cmd)
	labels[LabelDriver] = g.Name()
	cfg := &container.Config{
		Image:  s.Image,
		Cmd:    GatewayArgs(s),
		Env:    []string{"MCP_GATEWAY_AUTH_TOKEN=" + s.AuthToken, "DOCKER_MCP_IN_CONTAINER=1"},
		Labels: labels,
	}
	host := &container.HostConfig{
		Mounts:        []mount.Mount{{Type: mount.TypeBind, Source: sock, Target: "/var/run/docker.sock"}},
		RestartPolicy: container.RestartPolicy{Name: container.RestartPolicyUnlessStopped},
		LogConfig:     container.LogConfig{Type: "json-file", Config: map[string]string{"max-size": "20m", "max-file": "3"}},
		// label=disable: SELinux hosts (Fedora/RHEL) otherwise deny the socket.
		SecurityOpt: []string{"no-new-privileges", "label=disable"},
	}
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_STARTING, fmt.Sprintf("starting MCP gateway with %d server(s)", len(s.Servers)), 0)
	id, err := g.Docker.Run(ctx, ContainerName(cmd), cfg, host, netName, cmd.ServiceName,
		File{Path: mcpSecretsPath, Mode: 0o600, Data: []byte(secrets.String())},
		File{Path: mcpConfigPath, Mode: 0o600, Data: confJSON})
	if err != nil {
		return "", err
	}
	timeout := g.ReadyTimeout
	if timeout == 0 {
		timeout = 6 * time.Minute // verifies signatures and pulls every server image first
	}
	return id, waitHTTP(ctx, g.Docker, id, netName, timeout, func(ip string) bool {
		c, err := net.DialTimeout("tcp", net.JoinHostPort(ip, fmt.Sprint(MCPGatewayPort)), 2*time.Second)
		if err != nil {
			return false
		}
		c.Close()
		return true
	})
}

// waitHTTP polls ready(ip) until it succeeds, failing fast when the
// container exits.
func waitHTTP(ctx context.Context, d *Docker, id, netName string, timeout time.Duration, ready func(ip string) bool) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	for {
		running, code, _, ip, err := d.State(ctx, id, netName)
		if err != nil {
			return err
		}
		if !running && code != 0 {
			return fail(agentv1.FailureReason_FAILURE_REASON_CONTAINER_EXITED, "container exited with code %d:\n%s", code, d.Tail(context.Background(), id, 30))
		}
		if running && ip != "" && ready(ip) {
			return nil
		}
		select {
		case <-ctx.Done():
			if ctx.Err() == context.DeadlineExceeded {
				return fail(agentv1.FailureReason_FAILURE_REASON_READINESS_TIMEOUT, "not ready within %s:\n%s", timeout, d.Tail(context.Background(), id, 20))
			}
			return ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}

// ---------- tool call log ----------

// The gateway (run with --log-calls) logs each call as
//
//	- Calling tool search with arguments: object with 2 field(s)
//	> Calling tool search took: 5.099319476s
//
// A call that is rejected (unknown tool) or fails only gets the first line.
var (
	callStartRe = regexp.MustCompile(`Calling tool (\S+) with arguments`)
	callDoneRe  = regexp.MustCompile(`Calling tool (\S+) took: (\S+)`)
)

// ToolCallLog pairs start and finish lines into calls.
type ToolCallLog struct {
	// MaxPending: a call with no result line after this long is reported
	// as not completed.
	MaxPending time.Duration
	pending    map[string][]time.Time
}

// Line consumes one log line (with its timestamp) and returns finished calls.
func (l *ToolCallLog) Line(ts time.Time, line string) []*agentv1.ToolCall {
	if l.pending == nil {
		l.pending = map[string][]time.Time{}
	}
	if m := callDoneRe.FindStringSubmatch(line); m != nil {
		tool := m[1]
		dur, _ := time.ParseDuration(m[2])
		start := ts.Add(-dur)
		if q := l.pending[tool]; len(q) > 0 {
			start, l.pending[tool] = q[0], q[1:]
		}
		return []*agentv1.ToolCall{{Tool: tool, StartedUnixMs: start.UnixMilli(), DurationMs: dur.Milliseconds(), Completed: true}}
	}
	if m := callStartRe.FindStringSubmatch(line); m != nil {
		l.pending[m[1]] = append(l.pending[m[1]], ts)
	}
	return nil
}

// Expire returns calls pending longer than MaxPending (all of them when
// all is set, e.g. when the log ends).
func (l *ToolCallLog) Expire(now time.Time, all bool) []*agentv1.ToolCall {
	var out []*agentv1.ToolCall
	for tool, q := range l.pending {
		keep := q[:0]
		for _, start := range q {
			if all || now.Sub(start) > l.MaxPending {
				out = append(out, &agentv1.ToolCall{Tool: tool, StartedUnixMs: start.UnixMilli()})
			} else {
				keep = append(keep, start)
			}
		}
		if len(keep) == 0 {
			delete(l.pending, tool)
		} else {
			l.pending[tool] = keep
		}
	}
	return out
}

// RunningGateways lists running MCP gateway containers (ID -> deployment ID).
func (d *Docker) RunningGateways(ctx context.Context) (map[string]string, error) {
	cs, err := d.C.ContainerList(ctx, container.ListOptions{Filters: filters.NewArgs(
		filters.Arg("label", LabelDriver+"=mcp.gateway"), filters.Arg("status", "running"))})
	if err != nil {
		return nil, err
	}
	out := map[string]string{}
	for _, c := range cs {
		out[c.ID] = c.Labels[LabelDeployment]
	}
	return out, nil
}

// FollowToolCalls streams a gateway container's log from since until the
// container stops or ctx ends, calling emit for every finished call. It
// returns the timestamp of the last line read, to resume from.
func (d *Docker) FollowToolCalls(ctx context.Context, containerID, deploymentID string, since time.Time, emit func(*agentv1.ToolCall)) (last time.Time, err error) {
	last = since
	opts := container.LogsOptions{ShowStdout: true, ShowStderr: true, Follow: true, Timestamps: true}
	if !since.IsZero() {
		opts.Since = since.Format(time.RFC3339Nano)
	}
	rc, err := d.C.ContainerLogs(ctx, containerID, opts)
	if err != nil {
		return last, err
	}
	defer rc.Close()
	pr, pw := io.Pipe()
	go func() {
		_, err := stdcopy.StdCopy(pw, pw, rc)
		pw.CloseWithError(err)
	}()

	log := &ToolCallLog{MaxPending: 10 * time.Minute}
	lines := make(chan string)
	go func() {
		defer close(lines)
		sc := bufio.NewScanner(pr)
		sc.Buffer(make([]byte, 64<<10), 1<<20)
		for sc.Scan() {
			select {
			case lines <- sc.Text():
			case <-ctx.Done():
				return
			}
		}
	}()
	send := func(calls []*agentv1.ToolCall) {
		for _, c := range calls {
			c.DeploymentId = deploymentID
			emit(c)
		}
	}
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return last, ctx.Err()
		case <-tick.C:
			send(log.Expire(time.Now(), false))
		case line, ok := <-lines:
			if !ok {
				send(log.Expire(time.Now(), true))
				return last, nil
			}
			ts, rest, found := strings.Cut(line, " ")
			t, err := time.Parse(time.RFC3339Nano, ts)
			if !found || err != nil {
				t, rest = time.Now(), line
			} else {
				last = t.Add(time.Nanosecond)
			}
			send(log.Line(t, rest))
		}
	}
}
