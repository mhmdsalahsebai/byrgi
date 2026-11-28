package agent

import (
	"context"
	"fmt"
	"log/slog"
	"net/url"
	"path/filepath"
	"sync"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/keepalive"

	agentv1 "byrgi/gen/agent/v1"
	"byrgi/internal/agent/drivers"
	"byrgi/internal/agent/sysinfo"
)

type Agent struct {
	ConfigDir string
	DataDir   string
	Version   string
	Docker    *drivers.Docker
	Drivers   []drivers.Driver
	Log       *slog.Logger

	mu       sync.Mutex
	inFlight map[string]context.CancelFunc // deployment ID -> cancel
	reported map[string]bool               // dead containers already reported
	out      chan *agentv1.AgentMessage
	followed map[string]bool               // MCP gateway containers whose call log is followed
	resume   map[string]time.Time          // where a broken log stream continues
	started  time.Time
}

// Run connects to the control plane and reconnects with backoff forever.
func (a *Agent) Run(ctx context.Context) error {
	cfg, tlsCfg, err := loadConfig(a.ConfigDir)
	if err != nil {
		return err
	}
	u, err := url.Parse(cfg.URL)
	if err != nil {
		return err
	}
	target := u.Host
	if u.Port() == "" {
		target += ":443"
	}
	conn, err := grpc.NewClient(target,
		grpc.WithTransportCredentials(credentials.NewTLS(tlsCfg)),
		grpc.WithKeepaliveParams(keepalive.ClientParameters{Time: 30 * time.Second, Timeout: 10 * time.Second, PermitWithoutStream: true}),
	)
	if err != nil {
		return err
	}
	defer conn.Close()
	client := agentv1.NewAgentServiceClient(conn)

	a.inFlight = map[string]context.CancelFunc{}
	a.reported = map[string]bool{}
	a.out = make(chan *agentv1.AgentMessage, 256)
	a.followed = map[string]bool{}
	a.resume = map[string]time.Time{}
	a.started = time.Now()
	go a.followGateways(ctx)

	backoff := time.Second
	for ctx.Err() == nil {
		start := time.Now()
		err := a.session(ctx, client)
		if ctx.Err() != nil {
			return nil
		}
		if time.Since(start) > time.Minute {
			backoff = time.Second
		}
		a.Log.Warn("disconnected from control plane", "err", err, "retry_in", backoff)
		select {
		case <-ctx.Done():
		case <-time.After(backoff):
		}
		backoff = min(backoff*2, 30*time.Second)
	}
	return nil
}

// session runs one stream until it breaks. Deploys keep running across
// sessions; their status messages queue in a.out until the next session.
func (a *Agent) session(ctx context.Context, client agentv1.AgentServiceClient) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stream, err := client.Connect(ctx)
	if err != nil {
		return err
	}
	hello := &agentv1.AgentMessage{Msg: &agentv1.AgentMessage_Hello{Hello: &agentv1.Hello{
		AgentVersion: a.Version, Capabilities: sysinfo.Collect(ctx, a.Docker, a.DataDir),
	}}}
	if err := stream.Send(hello); err != nil {
		return err
	}
	first, err := stream.Recv()
	if err != nil {
		return err
	}
	if first.GetAck() == nil {
		return fmt.Errorf("expected ack from control plane")
	}
	a.Log.Info("connected to control plane", "server_id", first.GetAck().ServerId)

	errc := make(chan error, 3)
	// Single sender: gRPC streams do not allow concurrent Send calls.
	go func() {
		for {
			select {
			case <-ctx.Done():
				errc <- nil
				return
			case m := <-a.out:
				if err := stream.Send(m); err != nil {
					a.requeue(m)
					errc <- err
					return
				}
			}
		}
	}()
	go func() {
		t := time.NewTicker(15 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				hb := &agentv1.Heartbeat{Capabilities: sysinfo.Collect(ctx, a.Docker, a.DataDir)}
				hb.Deployments, hb.DeploymentsListed = a.presentDeployments(ctx)
				a.send(&agentv1.AgentMessage{Msg: &agentv1.AgentMessage_Heartbeat{Heartbeat: hb}})
				a.reportDeadContainers(ctx)
			}
		}
	}()
	go func() {
		for {
			msg, err := stream.Recv()
			if err != nil {
				errc <- err
				return
			}
			a.handle(msg)
		}
	}()
	return <-errc
}

func (a *Agent) send(m *agentv1.AgentMessage) {
	select {
	case a.out <- m:
	default:
		a.Log.Warn("outbound queue full; dropping message")
	}
}

// requeue keeps a status update that failed to send, for the next session.
// Progress-only updates are not worth keeping.
func (a *Agent) requeue(m *agentv1.AgentMessage) {
	if m.GetJobResult() != nil || m.GetToolCall() != nil {
		a.send(m)
	} else if st := m.GetStatus(); st != nil && (st.JobDone || st.Phase != agentv1.DeploymentPhase_DEPLOYMENT_PHASE_DOWNLOADING) {
		a.send(m)
	}
}

func (a *Agent) status(jobID, deploymentID string, phase agentv1.DeploymentPhase, msg string, progress float64, reason agentv1.FailureReason, containerID string, done bool) {
	a.send(&agentv1.AgentMessage{Msg: &agentv1.AgentMessage_Status{Status: &agentv1.DeploymentStatus{
		JobId: jobID, DeploymentId: deploymentID, Phase: phase, Message: truncate(msg, 4000),
		Progress: progress, FailureReason: reason, ContainerId: containerID, JobDone: done,
	}}})
}

func (a *Agent) handle(msg *agentv1.ControlMessage) {
	switch m := msg.Msg.(type) {
	case *agentv1.ControlMessage_Deploy:
		a.startDeploy(m.Deploy)
	case *agentv1.ControlMessage_Stop:
		go a.stop(m.Stop)
	case *agentv1.ControlMessage_PurgeCache:
		go a.purgeCache(m.PurgeCache)
	}
}

// purgeCache deletes a cached model revision. It refuses while any deploy is
// in progress, since a download may be writing to that directory.
func (a *Agent) purgeCache(cmd *agentv1.PurgeCacheCommand) {
	result := func(ok bool, msg string) {
		a.send(&agentv1.AgentMessage{Msg: &agentv1.AgentMessage_JobResult{JobResult: &agentv1.JobResult{JobId: cmd.JobId, Ok: ok, Message: msg}}})
	}
	a.mu.Lock()
	busy := len(a.inFlight) > 0
	a.mu.Unlock()
	if busy {
		result(false, "a deployment is in progress on this node; try again when it finishes")
		return
	}
	err := drivers.PurgeCache(context.Background(), a.Docker, filepath.Join(a.DataDir, "models"), cmd.Repo, cmd.Commit)
	if err != nil {
		a.Log.Warn("purge cache", "repo", cmd.Repo, "commit", cmd.Commit, "err", err)
		result(false, err.Error())
		return
	}
	a.Log.Info("model cache purged", "repo", cmd.Repo, "commit", cmd.Commit)
	result(true, "deleted")
}

func (a *Agent) startDeploy(cmd *agentv1.DeployCommand) {
	a.mu.Lock()
	if _, busy := a.inFlight[cmd.DeploymentId]; busy {
		a.mu.Unlock()
		return // re-sent after a reconnect while still working on it
	}
	ctx, cancel := context.WithCancel(context.Background())
	a.inFlight[cmd.DeploymentId] = cancel
	a.mu.Unlock()

	go func() {
		defer func() {
			a.mu.Lock()
			delete(a.inFlight, cmd.DeploymentId)
			a.mu.Unlock()
			cancel()
		}()
		a.deploy(ctx, cmd)
	}()
}

func (a *Agent) deploy(ctx context.Context, cmd *agentv1.DeployCommand) {
	log := a.Log.With("deployment", cmd.DeploymentId, "service", cmd.ServiceName)
	failed := func(err error, containerID string) {
		log.Error("deploy failed", "err", err)
		a.status(cmd.JobId, cmd.DeploymentId, agentv1.DeploymentPhase_DEPLOYMENT_PHASE_FAILED, err.Error(), 0, drivers.ReasonOf(err), containerID, true)
	}

	// Already running from an earlier attempt of this same job?
	if cs, err := a.Docker.FindDeployment(ctx, cmd.DeploymentId); err == nil {
		for _, c := range cs {
			if c.State == "running" {
				a.status(cmd.JobId, cmd.DeploymentId, agentv1.DeploymentPhase_DEPLOYMENT_PHASE_RUNNING, "running", 1, 0, c.ID, true)
				return
			}
		}
	}

	d, err := drivers.For(cmd, a.Drivers...)
	if err != nil {
		failed(err, "")
		return
	}
	if err := d.Validate(cmd); err != nil {
		failed(err, "")
		return
	}
	log.Info("deploying", "driver", d.Name())
	report := func(phase agentv1.DeploymentPhase, msg string, progress float64) {
		a.status(cmd.JobId, cmd.DeploymentId, phase, msg, progress, 0, "", false)
	}
	id, err := d.Apply(ctx, cmd, report)
	if err != nil {
		// Roll back: remove the new container; the previous release (if
		// any) was never touched and keeps serving.
		a.Docker.RemoveDeployment(context.Background(), cmd.DeploymentId) //nolint:errcheck
		msg := err.Error()
		if cmd.PreviousDeploymentId != "" {
			msg += "\n(previous release is still serving)"
		}
		log.Error("deploy failed", "err", err)
		a.status(cmd.JobId, cmd.DeploymentId, agentv1.DeploymentPhase_DEPLOYMENT_PHASE_FAILED, msg, 0, drivers.ReasonOf(err), id, true)
		return
	}

	// Healthy: retire the previous release.
	if cmd.PreviousDeploymentId != "" {
		if err := a.Docker.RemoveDeployment(context.Background(), cmd.PreviousDeploymentId); err != nil {
			log.Error("stop previous deployment", "err", err)
		} else {
			a.status("", cmd.PreviousDeploymentId, agentv1.DeploymentPhase_DEPLOYMENT_PHASE_STOPPED, "replaced by a newer release", 0, 0, "", false)
		}
	}
	log.Info("deployment running", "container", id)
	a.status(cmd.JobId, cmd.DeploymentId, agentv1.DeploymentPhase_DEPLOYMENT_PHASE_RUNNING, "running", 1, 0, id, true)
}

func (a *Agent) stop(cmd *agentv1.StopCommand) {
	a.mu.Lock()
	if cancel, ok := a.inFlight[cmd.DeploymentId]; ok {
		cancel() // abort an in-progress deploy
	}
	a.mu.Unlock()
	if err := a.Docker.RemoveDeployment(context.Background(), cmd.DeploymentId); err != nil {
		a.status(cmd.JobId, cmd.DeploymentId, agentv1.DeploymentPhase_DEPLOYMENT_PHASE_FAILED, "stop failed: "+err.Error(), 0, agentv1.FailureReason_FAILURE_REASON_INTERNAL, "", true)
		return
	}
	a.status(cmd.JobId, cmd.DeploymentId, agentv1.DeploymentPhase_DEPLOYMENT_PHASE_STOPPED, "stopped", 0, 0, "", true)
}

// presentDeployments lists the deployments that have a container on the
// node, in any state (exited ones are reported by reportDeadContainers).
func (a *Agent) presentDeployments(ctx context.Context) ([]string, bool) {
	cs, err := a.Docker.C.ContainerList(ctx, containerListDeployments())
	if err != nil {
		return nil, false
	}
	seen := map[string]bool{}
	out := []string{}
	for _, c := range cs {
		if dep := c.Labels[drivers.LabelDeployment]; dep != "" && !seen[dep] {
			seen[dep] = true
			out = append(out, dep)
		}
	}
	return out, true
}

// reportDeadContainers tells the control plane about Byrgi containers that
// died after they were running (crash loops exhausted, killed, etc.).
func (a *Agent) reportDeadContainers(ctx context.Context) {
	cs, err := a.Docker.C.ContainerList(ctx, containerListDead())
	if err != nil {
		return
	}
	for _, c := range cs {
		dep := c.Labels[drivers.LabelDeployment]
		a.mu.Lock()
		_, deploying := a.inFlight[dep]
		seen := a.reported[c.ID]
		if !deploying && !seen {
			a.reported[c.ID] = true
		}
		a.mu.Unlock()
		if dep == "" || deploying || seen {
			continue
		}
		tail := a.Docker.Tail(ctx, c.ID, 20)
		a.status("", dep, agentv1.DeploymentPhase_DEPLOYMENT_PHASE_FAILED, "container stopped unexpectedly ("+c.Status+")\n"+tail, 0,
			agentv1.FailureReason_FAILURE_REASON_CONTAINER_EXITED, c.ID, false)
	}
}

// followGateways tails the call log of every running MCP gateway and sends
// each tool call to the control plane for the audit log. It runs for the
// agent's lifetime, independent of control plane sessions (calls queue up
// while disconnected). Gateways that were already running when the agent
// started are read from that moment; calls made while the agent was down
// are not recovered.
func (a *Agent) followGateways(ctx context.Context) {
	t := time.NewTicker(5 * time.Second)
	defer t.Stop()
	for {
		if gws, err := a.Docker.RunningGateways(ctx); err == nil {
			for id, dep := range gws {
				a.mu.Lock()
				seen := a.followed[id]
				a.followed[id] = true
				since, resuming := a.resume[id]
				a.mu.Unlock()
				if seen {
					continue
				}
				if !resuming {
					if ins, err := a.Docker.C.ContainerInspect(ctx, id); err == nil && ins.State != nil {
						if st, err := time.Parse(time.RFC3339Nano, ins.State.StartedAt); err == nil && st.Before(a.started) {
							since = a.started
						}
					}
				}
				go func(id, dep string, since time.Time) {
					last, err := a.Docker.FollowToolCalls(ctx, id, dep, since, func(c *agentv1.ToolCall) {
						a.send(&agentv1.AgentMessage{Msg: &agentv1.AgentMessage_ToolCall{ToolCall: c}})
					})
					if err != nil && ctx.Err() == nil {
						a.Log.Warn("follow MCP gateway log", "container", id[:12], "err", err)
					}
					// Stopped (or the stream broke): a later pass picks it up again if it still runs.
					a.mu.Lock()
					delete(a.followed, id)
					a.resume[id] = last
					a.mu.Unlock()
				}(id, dep, since)
			}
			a.mu.Lock()
			for id := range a.resume {
				if _, running := gws[id]; !running && !a.followed[id] {
					delete(a.resume, id)
				}
			}
			a.mu.Unlock()
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[len(s)-n:] // keep the end: that is where errors are
}
