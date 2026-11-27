// Package controlplane serves the AgentService stream that node agents dial
// into, pushes queued jobs to them and records the status they report.
package controlplane

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials"
	"google.golang.org/grpc/peer"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/encoding/protojson"

	agentv1 "byrgi/gen/agent/v1"
	"byrgi/internal/jobs"
	"byrgi/internal/secrets"
)

type Service struct {
	agentv1.UnimplementedAgentServiceServer
	DB  *pgxpool.Pool
	Box *secrets.Box
	Log *slog.Logger
	// OnChange is called after a deployment changes state (the gateway
	// reconciler uses it to register or remove models promptly).
	OnChange func()

	mu    sync.Mutex
	conns map[string]*conn // server ID -> active stream
}

type conn struct {
	cancel context.CancelFunc
	wake   chan struct{}
}

func New(db *pgxpool.Pool, box *secrets.Box, log *slog.Logger) *Service {
	return &Service{DB: db, Box: box, Log: log, conns: map[string]*conn{}}
}

// serverIDFromPeer extracts the server ID from the verified client cert.
func serverIDFromPeer(ctx context.Context) (string, error) {
	p, ok := peer.FromContext(ctx)
	if !ok {
		return "", errors.New("no peer")
	}
	ti, ok := p.AuthInfo.(credentials.TLSInfo)
	if !ok || len(ti.State.VerifiedChains) == 0 || len(ti.State.VerifiedChains[0]) == 0 {
		return "", errors.New("client certificate required")
	}
	return ti.State.VerifiedChains[0][0].Subject.CommonName, nil
}

func (s *Service) Connect(stream agentv1.AgentService_ConnectServer) error {
	serverID, err := serverIDFromPeer(stream.Context())
	if err != nil {
		return status.Error(codes.Unauthenticated, err.Error())
	}
	var name string
	if err := s.DB.QueryRow(stream.Context(), `SELECT name FROM servers WHERE id = $1`, serverID).Scan(&name); err != nil {
		return status.Error(codes.PermissionDenied, "unknown server")
	}
	log := s.Log.With("server", name, "server_id", serverID)

	ctx, cancel := context.WithCancel(stream.Context())
	defer cancel()
	c := &conn{cancel: cancel, wake: make(chan struct{}, 1)}
	s.mu.Lock()
	if old := s.conns[serverID]; old != nil {
		old.cancel() // a newer connection from the same server wins
	}
	s.conns[serverID] = c
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		if s.conns[serverID] == c {
			delete(s.conns, serverID)
			s.DB.Exec(context.Background(), `UPDATE servers SET status = 'offline' WHERE id = $1`, serverID) //nolint:errcheck
		}
		s.mu.Unlock()
		log.Info("agent disconnected")
	}()

	// First message must be Hello.
	first, err := stream.Recv()
	if err != nil {
		return err
	}
	hello := first.GetHello()
	if hello == nil {
		return status.Error(codes.InvalidArgument, "expected hello")
	}
	if err := s.saveCapabilities(ctx, serverID, hello.Capabilities, hello.AgentVersion); err != nil {
		return err
	}
	if err := jobs.RequeueInFlight(ctx, s.DB, serverID); err != nil {
		return err
	}
	if err := stream.Send(&agentv1.ControlMessage{Msg: &agentv1.ControlMessage_Ack{Ack: &agentv1.Ack{ServerId: serverID}}}); err != nil {
		return err
	}
	log.Info("agent connected", "version", hello.AgentVersion)

	errc := make(chan error, 2)
	go func() { errc <- s.recvLoop(ctx, stream, serverID, log) }()
	go func() { errc <- s.sendLoop(ctx, stream, serverID, c.wake, log) }()
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
		return nil
	}
}

// Wake nudges the send loop of a connected server (called on NOTIFY).
func (s *Service) Wake(serverID string) {
	s.mu.Lock()
	c := s.conns[serverID]
	s.mu.Unlock()
	if c != nil {
		select {
		case c.wake <- struct{}{}:
		default:
		}
	}
}

func (s *Service) recvLoop(ctx context.Context, stream agentv1.AgentService_ConnectServer, serverID string, log *slog.Logger) error {
	for {
		msg, err := stream.Recv()
		if err != nil {
			return err
		}
		switch m := msg.Msg.(type) {
		case *agentv1.AgentMessage_Heartbeat:
			if err := s.saveCapabilities(ctx, serverID, m.Heartbeat.Capabilities, ""); err != nil {
				log.Error("save heartbeat", "err", err)
			}
		case *agentv1.AgentMessage_Status:
			if err := s.recordStatus(ctx, serverID, m.Status); err != nil {
				log.Error("record status", "err", err, "deployment", m.Status.DeploymentId)
			}
		case *agentv1.AgentMessage_JobResult:
			if err := s.recordJobResult(ctx, serverID, m.JobResult); err != nil {
				log.Error("record job result", "err", err, "job", m.JobResult.JobId)
			}
		case *agentv1.AgentMessage_Log:
			// Logs are read from the node on demand; streaming comes later.
		}
	}
}

func (s *Service) sendLoop(ctx context.Context, stream agentv1.AgentService_ConnectServer, serverID string, wake <-chan struct{}, log *slog.Logger) error {
	tick := time.NewTicker(3 * time.Second)
	defer tick.Stop()
	for {
		for {
			job, err := jobs.ClaimNext(ctx, s.DB, serverID)
			if err != nil {
				if ctx.Err() != nil {
					return nil
				}
				log.Error("claim job", "err", err)
				break
			}
			if job == nil {
				break
			}
			cmd, err := s.buildCommand(ctx, job)
			if err != nil {
				log.Error("build command", "job", job.ID, "err", err)
				jobs.Finish(ctx, s.DB, job.ID, false, err.Error()) //nolint:errcheck
				if job.DeploymentID != "" {
					s.setDeployment(ctx, job.DeploymentID, "failed", "invalid_spec", err.Error(), 0, "")
				}
				continue
			}
			if err := stream.Send(cmd); err != nil {
				return err // job stays 'sent' and is requeued on reconnect
			}
			log.Info("job sent", "job", job.ID, "kind", job.Kind, "deployment", job.DeploymentID)
		}
		select {
		case <-ctx.Done():
			return nil
		case <-tick.C:
		case <-wake:
		}
	}
}

func (s *Service) saveCapabilities(ctx context.Context, serverID string, caps *agentv1.Capabilities, version string) error {
	raw, err := protojson.MarshalOptions{UseProtoNames: true, EmitUnpopulated: true}.Marshal(caps)
	if err != nil {
		return err
	}
	_, err = s.DB.Exec(ctx, `
		UPDATE servers SET capabilities = $2, status = 'online', last_seen_at = now(),
		       agent_version = COALESCE(NULLIF($3, ''), agent_version)
		WHERE id = $1`, serverID, raw, version)
	return err
}

var phaseNames = map[agentv1.DeploymentPhase]string{
	agentv1.DeploymentPhase_DEPLOYMENT_PHASE_PULLING:     "pulling",
	agentv1.DeploymentPhase_DEPLOYMENT_PHASE_DOWNLOADING: "downloading",
	agentv1.DeploymentPhase_DEPLOYMENT_PHASE_VERIFYING:   "verifying",
	agentv1.DeploymentPhase_DEPLOYMENT_PHASE_STARTING:    "starting",
	agentv1.DeploymentPhase_DEPLOYMENT_PHASE_RUNNING:     "running",
	agentv1.DeploymentPhase_DEPLOYMENT_PHASE_FAILED:      "failed",
	agentv1.DeploymentPhase_DEPLOYMENT_PHASE_STOPPED:     "stopped",
}

func failureName(r agentv1.FailureReason) string {
	if r == agentv1.FailureReason_FAILURE_REASON_UNSPECIFIED {
		return ""
	}
	return strings.ToLower(strings.TrimPrefix(r.String(), "FAILURE_REASON_"))
}

func (s *Service) recordStatus(ctx context.Context, serverID string, st *agentv1.DeploymentStatus) error {
	phase, ok := phaseNames[st.Phase]
	if !ok {
		return errors.New("unknown phase")
	}
	// Only accept updates for deployments placed on this server.
	var owner string
	if err := s.DB.QueryRow(ctx, `SELECT server_id FROM deployments WHERE id = $1`, st.DeploymentId).Scan(&owner); err != nil {
		return err
	}
	if owner != serverID {
		return errors.New("deployment belongs to another server")
	}
	s.setDeployment(ctx, st.DeploymentId, phase, failureName(st.FailureReason), st.Message, st.Progress, st.ContainerId)
	if phase == "running" || phase == "stopped" || phase == "failed" {
		s.changed()
	}
	if st.JobDone && st.JobId != "" {
		return jobs.Finish(ctx, s.DB, st.JobId, phase != "failed", st.Message)
	}
	return nil
}

func (s *Service) changed() {
	if s.OnChange != nil {
		s.OnChange()
	}
}

// recordJobResult finishes a job that has no deployment (cache cleanup).
func (s *Service) recordJobResult(ctx context.Context, serverID string, r *agentv1.JobResult) error {
	var owner string
	if err := s.DB.QueryRow(ctx, `SELECT server_id FROM jobs WHERE id = $1`, r.JobId).Scan(&owner); err != nil {
		return err
	}
	if owner != serverID {
		return errors.New("job belongs to another server")
	}
	return jobs.Finish(ctx, s.DB, r.JobId, r.Ok, r.Message)
}

func (s *Service) setDeployment(ctx context.Context, id, phase, reason, msg string, progress float64, containerID string) {
	var prevPhase, prevMsg string
	s.DB.QueryRow(ctx, `SELECT phase, message FROM deployments WHERE id = $1`, id).Scan(&prevPhase, &prevMsg) //nolint:errcheck
	_, err := s.DB.Exec(ctx, `
		UPDATE deployments SET phase = $2, failure_reason = $3, message = $4, progress = $5,
		       container_id = COALESCE(NULLIF($6, ''), container_id), updated_at = now()
		WHERE id = $1`, id, phase, reason, msg, progress, containerID)
	if err != nil {
		s.Log.Error("update deployment", "err", err)
		return
	}
	// Record an event on phase changes (not on every progress tick).
	if prevPhase != phase || (phase != "downloading" && prevMsg != msg) {
		s.DB.Exec(ctx, `INSERT INTO deployment_events (deployment_id, phase, message) VALUES ($1, $2, $3)`, id, phase, msg) //nolint:errcheck
	}
}

// MarkStaleOffline flips servers that stopped heartbeating to offline.
func (s *Service) MarkStaleOffline(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.DB.Exec(ctx, `UPDATE servers SET status = 'offline' WHERE status = 'online' AND last_seen_at < now() - interval '90 seconds'`) //nolint:errcheck
		}
	}
}

// ListenJobs wakes send loops when jobs are enqueued (LISTEN/NOTIFY), so
// deploys start immediately instead of on the next poll tick.
func (s *Service) ListenJobs(ctx context.Context) {
	for ctx.Err() == nil {
		conn, err := s.DB.Acquire(ctx)
		if err != nil {
			time.Sleep(2 * time.Second)
			continue
		}
		if _, err := conn.Exec(ctx, `LISTEN byrgi_jobs`); err == nil {
			for {
				n, err := conn.Conn().WaitForNotification(ctx)
				if err != nil {
					break
				}
				s.Wake(n.Payload)
			}
		}
		conn.Release()
	}
}

// helper used by command building
func jsonUnmarshal(raw []byte, v any) error { return json.Unmarshal(raw, v) }
