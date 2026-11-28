package drivers

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os/exec"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/mount"

	agentv1 "byrgi/gen/agent/v1"
	"byrgi/internal/hf"
)

// ModelPort is the port vLLM listens on inside its container.
const ModelPort = 8000

// VLLM serves Hugging Face models with vLLM's OpenAI-compatible server.
type VLLM struct {
	Docker       *Docker
	CacheDir     string // persistent model cache, e.g. /var/lib/byrgi/models
	HFEndpoint   string
	ReadyTimeout time.Duration
	// GPUIndices lists the node's GPUs (from nvidia-smi); injected for tests.
	GPUIndices func() ([]string, error)

	gpuMu sync.Mutex // serializes GPU assignment between concurrent deploys
}

func (v *VLLM) Name() string { return "model.vllm" }

func (v *VLLM) Validate(cmd *agentv1.DeployCommand) error {
	s := cmd.GetVllm()
	if s == nil || !hf.ValidRepo(s.HfRepo) {
		return fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "vllm spec requires a valid hf_repo")
	}
	if s.GpuCount < 1 && !s.Cpu {
		return fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "gpu_count must be >= 1")
	}
	return nil
}

func (v *VLLM) Apply(ctx context.Context, cmd *agentv1.DeployCommand, report Reporter) (string, error) {
	s := cmd.GetVllm()

	// 1. Engine image (large; pulled first so a bad image fails fast).
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_PULLING, "pulling "+s.Image, 0)
	if err := v.Docker.Pull(ctx, s.Image); err != nil {
		return "", err
	}

	// 2. Weights: resumable download pinned to a commit, checksum-verified.
	client := hf.NewClient(s.HfToken)
	if v.HFEndpoint != "" {
		client.Endpoint = v.HFEndpoint
	}
	info, err := client.Inspect(ctx, s.HfRepo, s.Revision)
	if err != nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_DOWNLOAD, "%v", err)
	}
	dir := hf.ModelDir(v.CacheDir, info.Repo, info.Commit)
	if !hf.IsComplete(dir) {
		var last time.Time
		err = client.Download(ctx, info, dir, func(done, total int64, file string) {
			if time.Since(last) < 2*time.Second && done < total {
				return
			}
			last = time.Now()
			report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_DOWNLOADING,
				fmt.Sprintf("downloading %s (%.1f / %.1f GiB)", file, gibf(done), gibf(total)), float64(done)/float64(max(total, 1)))
		})
		switch {
		case errors.Is(err, hf.ErrChecksum):
			return "", fail(agentv1.FailureReason_FAILURE_REASON_CHECKSUM, "%v", err)
		case errors.Is(err, hf.ErrDiskFull):
			return "", fail(agentv1.FailureReason_FAILURE_REASON_DISK_FULL, "%v", err)
		case err != nil:
			return "", fail(agentv1.FailureReason_FAILURE_REASON_DOWNLOAD, "%v", err)
		}
	}
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_VERIFYING, fmt.Sprintf("%d files verified (commit %.12s)", len(info.Files), info.Commit), 1)

	netName, err := v.Docker.EnsureNetwork(ctx, cmd.ProjectSlug, cmd.Environment)
	if err != nil {
		return "", err
	}

	// 3. GPUs: claim free devices. If the previous release holds them, the
	// swap cannot be blue/green; the agent replaces it in place.
	// CPU models claim no GPUs and run blue/green like apps.
	var gpus []string
	if !s.Cpu {
		if gpus, err = v.claimGPUs(ctx, cmd, int(s.GpuCount)); err != nil {
			return "", err
		}
	}

	labels := baseLabels(cmd)
	if !s.Cpu {
		labels[LabelGPUs] = strings.Join(gpus, ",")
	}
	v.Docker.traefikLabels(labels, cmd, s.Domain, ModelPort)

	args := []string{
		"/model",
		"--served-model-name", s.ServedModelName,
		"--host", "0.0.0.0", "--port", strconv.Itoa(ModelPort),
	}
	if !s.Cpu {
		args = append(args,
			"--tensor-parallel-size", strconv.Itoa(int(s.GpuCount)),
			"--gpu-memory-utilization", strconv.FormatFloat(s.GpuMemoryUtilization, 'f', 2, 64))
	}
	if s.MaxModelLen > 0 {
		args = append(args, "--max-model-len", strconv.Itoa(int(s.MaxModelLen)))
	}
	args = append(args, s.ExtraArgs...)
	if s.Cpu && !hasCompileArg(s.ExtraArgs) {
		// torch.compile warmup on CPU can take 10+ minutes on small machines;
		// eager mode starts in about a minute. Pass -O<n> or --compilation-config to opt back in.
		args = append(args, "--enforce-eager")
	}

	env := []string{"VLLM_API_KEY=" + s.ApiKey, "HF_HUB_OFFLINE=1"}
	if s.Cpu {
		env = append(env, "VLLM_CPU_KVCACHE_SPACE=1") // GiB of host RAM for the KV cache (default 4)
	}
	cfg := &container.Config{
		Image:      s.Image,
		Entrypoint: []string{"vllm", "serve"},
		Cmd:        args,
		Env:        env,
		Labels:     labels,
	}
	host := &container.HostConfig{
		IpcMode: "host", // vLLM uses shared memory for tensor-parallel workers
		Mounts: []mount.Mount{{
			Type: mount.TypeBind, Source: dir, Target: "/model", ReadOnly: true,
		}},
		Resources:     gpuResources(gpus),
		RestartPolicy: container.RestartPolicy{Name: container.RestartPolicyOnFailure, MaximumRetryCount: 3},
		LogConfig:     container.LogConfig{Type: "json-file", Config: map[string]string{"max-size": "50m", "max-file": "3"}},
		SecurityOpt:   []string{"no-new-privileges"},
	}

	where := "CPU"
	if !s.Cpu {
		where = "GPU " + strings.Join(gpus, ",")
	}
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_STARTING, "starting vLLM on "+where, 0)
	id, err := v.Docker.Run(ctx, ContainerName(cmd), cfg, host, netName, cmd.ServiceName)
	if !s.Cpu {
		v.gpuMu.Unlock() // the container now holds its GPU label
	}
	if err != nil {
		return "", err
	}
	if err := v.waitReady(ctx, id, netName, s, report); err != nil {
		return id, err
	}
	return id, nil
}

// claimGPUs returns free GPU indices and leaves gpuMu locked; the caller
// unlocks once the container (and its label) exists.
func (v *VLLM) claimGPUs(ctx context.Context, cmd *agentv1.DeployCommand, n int) ([]string, error) {
	all, err := v.gpuIndices()
	if err != nil || len(all) == 0 {
		return nil, fail(agentv1.FailureReason_FAILURE_REASON_NO_GPU, "no NVIDIA GPU found on this node")
	}
	if len(all) < n {
		return nil, fail(agentv1.FailureReason_FAILURE_REASON_NO_GPU, "%d GPU(s) requested but the node has %d", n, len(all))
	}
	v.gpuMu.Lock()
	used, err := v.Docker.UsedGPUs(ctx, cmd.DeploymentId)
	if err != nil {
		v.gpuMu.Unlock()
		return nil, err
	}
	free := freeOf(all, used)
	if len(free) < n && cmd.PreviousDeploymentId != "" {
		// Not enough room for blue/green: stop the previous release first.
		v.Docker.RemoveDeployment(ctx, cmd.PreviousDeploymentId) //nolint:errcheck
		used, _ = v.Docker.UsedGPUs(ctx, cmd.DeploymentId)
		free = freeOf(all, used)
	}
	if len(free) < n {
		v.gpuMu.Unlock()
		return nil, fail(agentv1.FailureReason_FAILURE_REASON_NO_GPU, "%d GPU(s) requested but only %d free (others are used by running models)", n, len(free))
	}
	return free[:n], nil
}

func hasCompileArg(args []string) bool {
	for _, a := range args {
		if a == "--enforce-eager" || strings.HasPrefix(a, "-O") || strings.HasPrefix(a, "--compilation-config") {
			return true
		}
	}
	return false
}

func gpuResources(gpus []string) container.Resources {
	if len(gpus) == 0 {
		return container.Resources{}
	}
	return container.Resources{DeviceRequests: []container.DeviceRequest{{
		Driver: "nvidia", DeviceIDs: gpus, Capabilities: [][]string{{"gpu"}},
	}}}
}

func freeOf(all []string, used map[string]bool) []string {
	var free []string
	for _, g := range all {
		if !used[g] {
			free = append(free, g)
		}
	}
	return free
}

func (v *VLLM) gpuIndices() ([]string, error) {
	if v.GPUIndices != nil {
		return v.GPUIndices()
	}
	out, err := exec.Command("nvidia-smi", "--query-gpu=index", "--format=csv,noheader").Output()
	if err != nil {
		return nil, err
	}
	var idx []string
	for _, l := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		if l = strings.TrimSpace(l); l != "" {
			idx = append(idx, l)
		}
	}
	sort.Strings(idx)
	return idx, nil
}

// oomMarkers are log lines that mean the model does not fit in GPU memory.
var oomMarkers = []string{
	"CUDA out of memory", "torch.OutOfMemoryError", "OutOfMemoryError",
	"No available memory for the cache blocks", "larger than the available KV cache memory",
	"insufficient GPU memory",
}

func classifyExit(logs string) agentv1.FailureReason {
	for _, m := range oomMarkers {
		if strings.Contains(logs, m) {
			return agentv1.FailureReason_FAILURE_REASON_GPU_OOM
		}
	}
	return agentv1.FailureReason_FAILURE_REASON_CONTAINER_EXITED
}

// waitReady succeeds once a real completion request returns 200.
func (v *VLLM) waitReady(ctx context.Context, id, netName string, s *agentv1.VllmSpec, report Reporter) error {
	timeout := v.ReadyTimeout
	if timeout == 0 {
		timeout = 30 * time.Minute // large models take a long time to load
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	start := time.Now()
	body, _ := json.Marshal(map[string]any{"model": s.ServedModelName, "prompt": "Hello", "max_tokens": 1})
	httpc := &http.Client{Timeout: 30 * time.Second}
	for {
		running, code, oomKilled, ip, err := v.Docker.State(ctx, id, netName)
		if err != nil {
			return err
		}
		if !running && code != 0 {
			logs := v.Docker.Tail(context.Background(), id, 60)
			reason := classifyExit(logs)
			if oomKilled {
				reason = agentv1.FailureReason_FAILURE_REASON_GPU_OOM // host RAM OOM, reported the same way
			}
			if reason == agentv1.FailureReason_FAILURE_REASON_GPU_OOM {
				return fail(reason, "model does not fit in GPU memory: use more GPUs, a smaller or quantized model, or lower max_model_len\n%s", lastLines(logs, 15))
			}
			return fail(reason, "vLLM exited with code %d\n%s", code, lastLines(logs, 25))
		}
		if running && ip != "" {
			req, _ := http.NewRequestWithContext(ctx, http.MethodPost, fmt.Sprintf("http://%s:%d/v1/completions", ip, ModelPort), bytes.NewReader(body))
			req.Header.Set("Content-Type", "application/json")
			req.Header.Set("Authorization", "Bearer "+s.ApiKey)
			if resp, err := httpc.Do(req); err == nil {
				resp.Body.Close()
				if resp.StatusCode == http.StatusOK {
					return nil
				}
			}
			report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_STARTING, fmt.Sprintf("loading model (%s)", time.Since(start).Round(time.Second)), 0)
		}
		select {
		case <-ctx.Done():
			if errors.Is(ctx.Err(), context.DeadlineExceeded) {
				return fail(agentv1.FailureReason_FAILURE_REASON_READINESS_TIMEOUT, "vLLM did not answer a test completion within %s\n%s",
					timeout, lastLines(v.Docker.Tail(context.Background(), id, 30), 15))
			}
			return ctx.Err()
		case <-time.After(5 * time.Second):
		}
	}
}

func lastLines(s string, n int) string {
	lines := strings.Split(strings.TrimRight(s, "\n"), "\n")
	if len(lines) > n {
		lines = lines[len(lines)-n:]
	}
	return strings.Join(lines, "\n")
}

func gibf(b int64) float64 { return float64(b) / (1 << 30) }
