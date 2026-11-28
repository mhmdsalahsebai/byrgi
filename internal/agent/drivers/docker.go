package drivers

import (
	"errors"
	"archive/tar"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"strings"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/filters"
	"github.com/docker/docker/api/types/image"
	"github.com/docker/docker/api/types/network"
	"github.com/docker/docker/client"
	"github.com/docker/docker/errdefs"
	"github.com/docker/docker/pkg/stdcopy"

	agentv1 "byrgi/gen/agent/v1"
)

// Labels on every container Byrgi manages.
const (
	LabelManaged    = "byrgi.managed"
	LabelDeployment = "byrgi.deployment"
	LabelService    = "byrgi.service"
	LabelProject    = "byrgi.project"
	LabelEnv        = "byrgi.env"
	LabelGPUs       = "byrgi.gpus"
	LabelDriver     = "byrgi.driver"
	TraefikName     = "byrgi-traefik"
)

// Docker wraps the Docker client with Byrgi naming conventions.
type Docker struct {
	C           *client.Client
	TLSResolver string // Traefik cert resolver; empty = default certificate
	// GatewayContainer is the control plane's LiteLLM container when it runs on
	// this Docker host; it is attached to every project network like Traefik.
	GatewayContainer string
}

func NewDocker(tlsResolver string) (*Docker, error) {
	c, err := client.NewClientWithOpts(client.FromEnv, client.WithAPIVersionNegotiation())
	if err != nil {
		return nil, err
	}
	return &Docker{C: c, TLSResolver: tlsResolver}, nil
}

func NetworkName(project, env string) string { return "byrgi-" + project + "-" + env }

func ContainerName(cmd *agentv1.DeployCommand) string {
	id := cmd.DeploymentId
	if len(id) > 8 {
		id = id[:8]
	}
	return fmt.Sprintf("byrgi-%s-%s-%s-%s", cmd.ProjectSlug, cmd.Environment, cmd.ServiceName, id)
}

func baseLabels(cmd *agentv1.DeployCommand) map[string]string {
	return map[string]string{
		LabelManaged: "true", LabelDeployment: cmd.DeploymentId, LabelService: cmd.ServiceId,
		LabelProject: cmd.ProjectSlug, LabelEnv: cmd.Environment,
	}
}

// traefikLabels routes domain -> container port over the project network.
func (d *Docker) traefikLabels(labels map[string]string, cmd *agentv1.DeployCommand, domain string, port int) {
	if domain == "" {
		return
	}
	r := "byrgi-" + cmd.ServiceId // shared by blue/green containers, so Traefik load-balances across both
	labels["traefik.enable"] = "true"
	labels["traefik.docker.network"] = NetworkName(cmd.ProjectSlug, cmd.Environment)
	labels["traefik.http.routers."+r+".rule"] = "Host(`" + domain + "`)"
	labels["traefik.http.routers."+r+".entrypoints"] = "websecure"
	labels["traefik.http.routers."+r+".tls"] = "true"
	labels["traefik.http.routers."+r+".service"] = r
	if d.TLSResolver != "" {
		labels["traefik.http.routers."+r+".tls.certresolver"] = d.TLSResolver
	}
	labels["traefik.http.services."+r+".loadbalancer.server.port"] = fmt.Sprint(port)
}

// EnsureNetwork creates the per-project/environment network and attaches
// Traefik to it. Projects never share a network, so their containers cannot
// reach each other.
func (d *Docker) EnsureNetwork(ctx context.Context, project, env string) (string, error) {
	name := NetworkName(project, env)
	if _, err := d.C.NetworkInspect(ctx, name, network.InspectOptions{}); err != nil {
		if !errdefs.IsNotFound(err) {
			return "", err
		}
		_, err := d.C.NetworkCreate(ctx, name, network.CreateOptions{
			Driver: "bridge",
			Labels: map[string]string{LabelManaged: "true", LabelProject: project, LabelEnv: env},
		})
		if err != nil && !errdefs.IsConflict(err) {
			return "", fmt.Errorf("create network: %w", err)
		}
	}
	if err := d.C.NetworkConnect(ctx, name, TraefikName, &network.EndpointSettings{}); err != nil &&
		!errdefs.IsNotFound(err) && !strings.Contains(err.Error(), "already exists") && !errdefs.IsForbidden(err) {
		return "", fmt.Errorf("attach traefik: %w", err)
	}
	if d.GatewayContainer != "" {
		if err := d.attach(ctx, name, d.GatewayContainer); err != nil {
			return "", fmt.Errorf("attach gateway: %w", err)
		}
	}
	return name, nil
}

func (d *Docker) attach(ctx context.Context, netName, ctr string) error {
	err := d.C.NetworkConnect(ctx, netName, ctr, &network.EndpointSettings{})
	if err != nil && (strings.Contains(err.Error(), "already exists") || errdefs.IsForbidden(err)) {
		return nil
	}
	return err
}

// AttachGateway connects GatewayContainer to every Byrgi project network. It
// runs with each heartbeat because recreating the container drops its networks.
func (d *Docker) AttachGateway(ctx context.Context) error {
	if d.GatewayContainer == "" {
		return nil
	}
	nets, err := d.C.NetworkList(ctx, network.ListOptions{Filters: filters.NewArgs(filters.Arg("label", LabelManaged+"=true"))})
	if err != nil {
		return err
	}
	var errs []error
	for _, n := range nets {
		if err := d.attach(ctx, n.Name, d.GatewayContainer); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// Pull pulls ref, falling back to a local copy if the registry is unreachable.
func (d *Docker) Pull(ctx context.Context, ref string) error {
	rc, err := d.C.ImagePull(ctx, ref, image.PullOptions{})
	if err == nil {
		defer rc.Close()
		// Drain the progress stream and surface errors embedded in it.
		dec := json.NewDecoder(rc)
		for {
			var m struct {
				Error string `json:"error"`
			}
			if err := dec.Decode(&m); err == io.EOF {
				return nil
			} else if err != nil {
				return err
			}
			if m.Error != "" {
				return fail(agentv1.FailureReason_FAILURE_REASON_IMAGE_PULL, "pull %s: %s", ref, m.Error)
			}
		}
	}
	if _, ierr := d.C.ImageInspect(ctx, ref); ierr == nil {
		return nil
	}
	return fail(agentv1.FailureReason_FAILURE_REASON_IMAGE_PULL, "pull %s: %v", ref, err)
}

// FindDeployment returns the container IDs of a deployment.
func (d *Docker) FindDeployment(ctx context.Context, deploymentID string) ([]container.Summary, error) {
	return d.C.ContainerList(ctx, container.ListOptions{All: true,
		Filters: filters.NewArgs(filters.Arg("label", LabelDeployment+"="+deploymentID))})
}

// RemoveDeployment stops and removes every container of a deployment.
func (d *Docker) RemoveDeployment(ctx context.Context, deploymentID string) error {
	cs, err := d.FindDeployment(ctx, deploymentID)
	if err != nil {
		return err
	}
	timeout := 30
	for _, c := range cs {
		d.C.ContainerStop(ctx, c.ID, container.StopOptions{Timeout: &timeout}) //nolint:errcheck
		if err := d.C.ContainerRemove(ctx, c.ID, container.RemoveOptions{Force: true}); err != nil && !errdefs.IsNotFound(err) {
			return err
		}
	}
	return nil
}

// File is written into a container before it starts. Configs and secret
// files travel this way so they never touch the node's disk.
type File struct {
	Path string // absolute path inside the container
	Mode int64
	UID  int // owner inside the container
	Data []byte
}

// Run creates and starts a container, replacing a stale one with the same
// name (left over from an interrupted attempt of the same deployment).
func (d *Docker) Run(ctx context.Context, name string, cfg *container.Config, host *container.HostConfig, netName, alias string, files ...File) (string, error) {
	if old, err := d.C.ContainerInspect(ctx, name); err == nil {
		if old.State != nil && old.State.Running {
			return old.ID, nil // idempotent: already started by a previous attempt
		}
		d.C.ContainerRemove(ctx, old.ID, container.RemoveOptions{Force: true}) //nolint:errcheck
	}
	netCfg := &network.NetworkingConfig{EndpointsConfig: map[string]*network.EndpointSettings{
		netName: {Aliases: []string{alias}},
	}}
	created, err := d.C.ContainerCreate(ctx, cfg, host, netCfg, nil, name)
	if err != nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "create container: %v", err)
	}
	if len(files) > 0 {
		if err := d.copyFiles(ctx, created.ID, files); err != nil {
			d.C.ContainerRemove(ctx, created.ID, container.RemoveOptions{Force: true}) //nolint:errcheck
			return "", fmt.Errorf("copy files into container: %w", err)
		}
	}
	if err := d.C.ContainerStart(ctx, created.ID, container.StartOptions{}); err != nil {
		d.C.ContainerRemove(ctx, created.ID, container.RemoveOptions{Force: true}) //nolint:errcheck
		if strings.Contains(err.Error(), "could not select device driver") {
			return "", fail(agentv1.FailureReason_FAILURE_REASON_NO_GPU, "GPU is not available to Docker: %v", err)
		}
		return "", fail(agentv1.FailureReason_FAILURE_REASON_CONTAINER_EXITED, "start container: %v", err)
	}
	return created.ID, nil
}

func (d *Docker) copyFiles(ctx context.Context, id string, files []File) error {
	var buf bytes.Buffer
	tw := tar.NewWriter(&buf)
	dirs := map[string]bool{}
	for _, f := range files {
		// Parent directories, so paths that do not exist in the image work.
		parts := strings.Split(strings.Trim(f.Path, "/"), "/")
		for i := 1; i < len(parts); i++ {
			dir := strings.Join(parts[:i], "/") + "/"
			if !dirs[dir] {
				dirs[dir] = true
				if err := tw.WriteHeader(&tar.Header{Typeflag: tar.TypeDir, Name: dir, Mode: 0o755, ModTime: time.Now()}); err != nil {
					return err
				}
			}
		}
		hdr := &tar.Header{Typeflag: tar.TypeReg, Name: strings.TrimPrefix(f.Path, "/"), Mode: f.Mode, Size: int64(len(f.Data)),
			Uid: f.UID, Gid: f.UID, ModTime: time.Now()}
		if err := tw.WriteHeader(hdr); err != nil {
			return err
		}
		if _, err := tw.Write(f.Data); err != nil {
			return err
		}
	}
	if err := tw.Close(); err != nil {
		return err
	}
	return d.C.CopyToContainer(ctx, id, "/", &buf, container.CopyToContainerOptions{})
}

// State returns whether the container is running, plus its IP on netName.
func (d *Docker) State(ctx context.Context, id, netName string) (running bool, exitCode int, oom bool, ip string, err error) {
	ins, err := d.C.ContainerInspect(ctx, id)
	if err != nil {
		return false, 0, false, "", err
	}
	if ins.State != nil {
		running, exitCode, oom = ins.State.Running && !ins.State.Restarting, ins.State.ExitCode, ins.State.OOMKilled
	}
	if ins.NetworkSettings != nil {
		if ep := ins.NetworkSettings.Networks[netName]; ep != nil {
			ip = ep.IPAddress
		}
	}
	return
}

// Tail returns the last n log lines of a container.
func (d *Docker) Tail(ctx context.Context, id string, n int) string {
	rc, err := d.C.ContainerLogs(ctx, id, container.LogsOptions{ShowStdout: true, ShowStderr: true, Tail: fmt.Sprint(n)})
	if err != nil {
		return ""
	}
	defer rc.Close()
	var buf bytes.Buffer
	stdcopy.StdCopy(&buf, &buf, io.LimitReader(rc, 256<<10)) //nolint:errcheck
	return buf.String()
}

// UsedGPUs returns GPU indices claimed by running Byrgi containers,
// excluding the given deployment.
func (d *Docker) UsedGPUs(ctx context.Context, exceptDeployment string) (map[string]bool, error) {
	cs, err := d.C.ContainerList(ctx, container.ListOptions{Filters: filters.NewArgs(filters.Arg("label", LabelGPUs))})
	if err != nil {
		return nil, err
	}
	used := map[string]bool{}
	for _, c := range cs {
		if c.Labels[LabelDeployment] == exceptDeployment {
			continue
		}
		for _, g := range strings.Split(c.Labels[LabelGPUs], ",") {
			if g != "" {
				used[g] = true
			}
		}
	}
	return used, nil
}

// WaitTCP waits until addr accepts connections.
func WaitTCP(ctx context.Context, addr string) error {
	for {
		c, err := net.DialTimeout("tcp", addr, 2*time.Second)
		if err == nil {
			c.Close()
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}
