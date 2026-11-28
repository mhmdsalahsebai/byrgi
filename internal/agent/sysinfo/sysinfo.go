// Package sysinfo collects the node capabilities reported to the control
// plane: CPU, memory, disk, Docker and the NVIDIA GPU stack.
package sysinfo

import (
	"bufio"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	agentv1 "byrgi/gen/agent/v1"
	"byrgi/internal/agent/drivers"
)

// minDriverMajor is the oldest NVIDIA driver the pinned vLLM image supports.
const minDriverMajor = 570

func Collect(ctx context.Context, d *drivers.Docker, dataDir string) *agentv1.Capabilities {
	c := &agentv1.Capabilities{Os: osName(), Arch: runtime.GOARCH, CpuCount: int32(runtime.NumCPU())}
	c.Hostname, _ = os.Hostname()
	c.MemoryBytes = memTotal()

	var st syscall.Statfs_t
	if err := syscall.Statfs(dataDir, &st); err == nil {
		c.DiskFreeBytes = st.Bavail * uint64(st.Bsize)
		c.DiskTotalBytes = st.Blocks * uint64(st.Bsize)
	}

	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if d != nil {
		if v, err := d.C.ServerVersion(ctx); err == nil {
			c.DockerVersion = v.Version
		} else {
			c.Warnings = append(c.Warnings, "cannot reach Docker: "+err.Error())
		}
		if info, err := d.C.Info(ctx); err == nil {
			_, c.NvidiaContainerToolkit = info.Runtimes["nvidia"]
		}
		if d.GatewayContainer != "" {
			if err := d.AttachGateway(ctx); err != nil {
				c.Warnings = append(c.Warnings, "cannot attach gateway container "+d.GatewayContainer+": "+err.Error())
			} else {
				c.GatewayContainer = d.GatewayContainer
			}
		}
	}
	if !c.NvidiaContainerToolkit {
		if _, err := exec.LookPath("nvidia-ctk"); err == nil {
			c.NvidiaContainerToolkit = true
		}
	}
	collectGPUs(ctx, c)
	c.ModelCache = drivers.ListCache(ctx, d, filepath.Join(dataDir, "models"))
	if c.DiskTotalBytes > 0 && len(c.Gpus) > 0 && c.DiskFreeBytes < 200<<30 {
		c.Warnings = append(c.Warnings, "less than 200 GB free for model weights")
	}
	return c
}

var cudaRe = regexp.MustCompile(`CUDA Version:\s*([0-9.]+)`)

func collectGPUs(ctx context.Context, c *agentv1.Capabilities) {
	if _, err := exec.LookPath("nvidia-smi"); err != nil {
		return
	}
	out, err := exec.CommandContext(ctx, "nvidia-smi",
		"--query-gpu=index,uuid,name,memory.total,memory.used,compute_cap,driver_version",
		"--format=csv,noheader,nounits").Output()
	if err != nil {
		c.Warnings = append(c.Warnings, "nvidia-smi failed: the NVIDIA driver may not be loaded")
		return
	}
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		f := strings.Split(line, ",")
		if len(f) < 7 {
			continue
		}
		for i := range f {
			f[i] = strings.TrimSpace(f[i])
		}
		idx, _ := strconv.Atoi(f[0])
		total, _ := strconv.ParseUint(f[3], 10, 64)
		used, _ := strconv.ParseUint(f[4], 10, 64)
		c.Gpus = append(c.Gpus, &agentv1.Gpu{
			Index: int32(idx), Uuid: f[1], Name: f[2],
			MemoryTotalBytes: total << 20, MemoryUsedBytes: used << 20, // MiB -> bytes
			ComputeCapability: f[5],
		})
		c.NvidiaDriverVersion = f[6]
	}
	if hdr, err := exec.CommandContext(ctx, "nvidia-smi").Output(); err == nil {
		if m := cudaRe.FindSubmatch(hdr); m != nil {
			c.CudaVersion = string(m[1])
		}
	}
	if major, _ := strconv.Atoi(strings.SplitN(c.NvidiaDriverVersion, ".", 2)[0]); major > 0 && major < minDriverMajor {
		c.Warnings = append(c.Warnings, "NVIDIA driver "+c.NvidiaDriverVersion+" is older than 570; vLLM images need a newer driver")
	}
	for _, g := range c.Gpus {
		if maj, _ := strconv.Atoi(strings.SplitN(g.ComputeCapability, ".", 2)[0]); maj > 0 && maj < 7 {
			c.Warnings = append(c.Warnings, "GPU "+g.Name+" (compute "+g.ComputeCapability+") is not supported by vLLM")
		}
	}
	if len(c.Gpus) > 0 && !c.NvidiaContainerToolkit {
		c.Warnings = append(c.Warnings, "NVIDIA Container Toolkit not found; containers cannot use the GPUs")
	}
}

func osName() string {
	f, err := os.Open("/etc/os-release")
	if err != nil {
		return runtime.GOOS
	}
	defer f.Close()
	s := bufio.NewScanner(f)
	for s.Scan() {
		if v, ok := strings.CutPrefix(s.Text(), "PRETTY_NAME="); ok {
			return strings.Trim(v, `"`)
		}
	}
	return runtime.GOOS
}

func memTotal() uint64 {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return 0
	}
	defer f.Close()
	s := bufio.NewScanner(f)
	for s.Scan() {
		if v, ok := strings.CutPrefix(s.Text(), "MemTotal:"); ok {
			kb, _ := strconv.ParseUint(strings.TrimSuffix(strings.TrimSpace(v), " kB"), 10, 64)
			return kb << 10
		}
	}
	return 0
}
