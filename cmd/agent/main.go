// byrgi-agent runs on every Byrgi node (GPU or CPU).
//
//	byrgi-agent join --url https://cp:8443 --token dj_... --ca-hash sha256:...
//	byrgi-agent run
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"byrgi/internal/agent"
	"byrgi/internal/agent/drivers"
)

var version = "dev"

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	if len(os.Args) < 2 {
		usage()
	}
	switch os.Args[1] {
	case "join":
		fs := flag.NewFlagSet("join", flag.ExitOnError)
		url := fs.String("url", "", "control plane agent endpoint (https://host:8443)")
		token := fs.String("token", "", "one-time join token")
		caHash := fs.String("ca-hash", "", "expected CA fingerprint (sha256:...)")
		dir := fs.String("config-dir", "/etc/byrgi", "where the agent stores its identity")
		fs.Parse(os.Args[2:]) //nolint:errcheck
		if *url == "" || *token == "" || *caHash == "" {
			fs.Usage()
			os.Exit(2)
		}
		cfg, err := agent.Join(*url, *token, *caHash, *dir)
		if err != nil {
			log.Error("join failed", "err", err)
			os.Exit(1)
		}
		fmt.Printf("joined as %s (%s)\n", cfg.Name, cfg.ServerID)

	case "run":
		fs := flag.NewFlagSet("run", flag.ExitOnError)
		dir := fs.String("config-dir", "/etc/byrgi", "agent identity directory")
		data := fs.String("data-dir", "/var/lib/byrgi", "data directory (model cache lives in <data-dir>/models)")
		resolver := fs.String("tls-resolver", os.Getenv("BYRGI_TLS_RESOLVER"), "Traefik cert resolver for public domains (empty = default cert)")
		hfEndpoint := fs.String("hf-endpoint", os.Getenv("BYRGI_HF_ENDPOINT"), "Hugging Face endpoint override (mirror)")
		localModels := fs.String("local-models-dir", os.Getenv("BYRGI_LOCAL_MODELS_DIR"),
			"folder with model folders usable as source=local (default <data-dir>/local-models)")
		gateway := fs.String("gateway-container", os.Getenv("BYRGI_GATEWAY_CONTAINER"),
			"control plane LiteLLM container on this Docker host (e.g. byrgi-litellm-1); lets the gateway reach models without a domain")
		fs.Parse(os.Args[2:]) //nolint:errcheck

		dock, err := drivers.NewDocker(*resolver)
		if err != nil {
			log.Error("docker client", "err", err)
			os.Exit(1)
		}
		dock.GatewayContainer = *gateway
		cache := filepath.Join(*data, "models")
		if err := os.MkdirAll(cache, 0o755); err != nil {
			log.Error("model cache", "err", err)
			os.Exit(1)
		}
		if *localModels == "" {
			*localModels = filepath.Join(*data, "local-models")
		}
		if err := os.MkdirAll(*localModels, 0o755); err != nil {
			log.Error("local models dir", "err", err)
			os.Exit(1)
		}
		a := &agent.Agent{
			ConfigDir: *dir, DataDir: *data, Version: version, Docker: dock, Log: log,
			Drivers: []drivers.Driver{
				&drivers.App{Docker: dock},
				&drivers.VLLM{Docker: dock, CacheDir: cache, LocalDir: *localModels, HFEndpoint: *hfEndpoint},
				&drivers.MCPGateway{Docker: dock},
				&drivers.Cagent{Docker: dock},
			},
		}
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer stop()
		log.Info("byrgi-agent starting", "version", version)
		if err := a.Run(ctx); err != nil {
			log.Error("agent stopped", "err", err)
			os.Exit(1)
		}

	case "version":
		fmt.Println(version)
	default:
		usage()
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: byrgi-agent join|run|version [flags]")
	os.Exit(2)
}
