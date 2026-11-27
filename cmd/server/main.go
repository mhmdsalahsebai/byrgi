// byrgi-server is the Byrgi control plane: REST API for the dashboard/CLI
// and the mTLS agent endpoint (gRPC stream + join bootstrap) for nodes.
package main

import (
	"context"
	"crypto/tls"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"google.golang.org/grpc"
	"google.golang.org/grpc/keepalive"

	agentv1 "byrgi/gen/agent/v1"
	"byrgi/internal/api"
	"byrgi/internal/controlplane"
	"byrgi/internal/db"
	"byrgi/internal/gateway"
	"byrgi/internal/hf"
	"byrgi/internal/mcp"
	"byrgi/internal/pki"
	"byrgi/internal/secrets"
)

var version = "dev"

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func must(key string) string {
	v := os.Getenv(key)
	if v == "" {
		slog.Error("missing required environment variable", "name", key)
		os.Exit(1)
	}
	return v
}

func main() {
	log := slog.New(slog.NewTextHandler(os.Stderr, nil))
	slog.SetDefault(log)

	if len(os.Args) > 1 && os.Args[1] == "gen-key" {
		os.Stdout.WriteString(secrets.GenerateKey() + "\n")
		return
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	adminToken := must("BYRGI_ADMIN_TOKEN")
	if len(adminToken) < 24 {
		log.Error("BYRGI_ADMIN_TOKEN must be at least 24 characters")
		os.Exit(1)
	}
	box, err := secrets.NewBox(must("BYRGI_MASTER_KEY"))
	if err != nil {
		log.Error("master key", "err", err)
		os.Exit(1)
	}
	pool, err := db.Open(ctx, must("BYRGI_DATABASE_URL"))
	if err != nil {
		log.Error("database", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	dataDir := env("BYRGI_DATA_DIR", "/data")
	ca, err := pki.LoadOrCreateCA(dataDir + "/pki")
	if err != nil {
		log.Error("CA", "err", err)
		os.Exit(1)
	}
	publicURL := env("BYRGI_AGENT_PUBLIC_URL", "https://localhost:8443")
	hosts := []string{"localhost", "127.0.0.1"}
	if u, err := url.Parse(publicURL); err == nil && u.Hostname() != "" {
		hosts = append(hosts, u.Hostname())
	}
	for _, h := range strings.Split(os.Getenv("BYRGI_AGENT_HOSTS"), ",") {
		if h = strings.TrimSpace(h); h != "" {
			hosts = append(hosts, h)
		}
	}
	serverCert, err := ca.ServerTLSCert(hosts)
	if err != nil {
		log.Error("server cert", "err", err)
		os.Exit(1)
	}

	// LiteLLM gateway (optional): model registration, API keys, usage.
	var gw *gateway.Client
	if u, k := os.Getenv("BYRGI_GATEWAY_URL"), os.Getenv("BYRGI_GATEWAY_MASTER_KEY"); u != "" && k != "" {
		gw = gateway.NewClient(u, k)
		log.Info("gateway enabled", "url", u)
	} else {
		log.Warn("gateway disabled: set BYRGI_GATEWAY_URL and BYRGI_GATEWAY_MASTER_KEY to enable API keys and the OpenAI-compatible endpoint")
	}
	rec := gateway.NewReconciler(pool, box, gw, log)
	go rec.Run(ctx)
	usageTracking := false
	if dsn := os.Getenv("BYRGI_LITELLM_DATABASE_URL"); dsn != "" && gw != nil {
		if cfg, err := pgxpool.ParseConfig(dsn); err == nil && cfg.ConnConfig.Database != "" {
			if err := db.EnsureDatabase(ctx, pool, cfg.ConnConfig.Database); err != nil {
				log.Warn("could not create the LiteLLM database", "name", cfg.ConnConfig.Database, "err", err)
			}
		}
		lpool, err := pgxpool.New(ctx, dsn)
		if err != nil {
			log.Error("LiteLLM database", "err", err)
			os.Exit(1)
		}
		defer lpool.Close()
		usageTracking = true
		go (&gateway.UsageSync{Byrgi: pool, LiteLLM: lpool, Log: log}).Run(ctx)
	}

	// MCP catalog: BYRGI_MCP_CATALOG_URL=off disables it (air-gapped installs).
	var catalog *mcp.Catalog
	if u := os.Getenv("BYRGI_MCP_CATALOG_URL"); u != "off" {
		catalog = mcp.New(u)
	}

	cp := controlplane.New(pool, box, log)
	cp.OnChange = rec.Kick
	if catalog != nil {
		cp.ToolServer = catalog.ToolServer
	}
	go cp.ListenJobs(ctx)
	go cp.MarkStaleOffline(ctx)

	a := &api.API{
		DB: pool, Box: box, CA: ca, Log: log,
		Gateway: gw, Reconciler: rec, Catalog: catalog,
		HF: func(token string) *hf.Client {
			c := hf.NewClient(token)
			c.Endpoint = env("BYRGI_HF_ENDPOINT", hf.DefaultEndpoint)
			return c
		},
		Cfg: api.Config{
			AdminToken: adminToken, AgentPublicURL: publicURL, Version: version,
			AgentBinDir:      env("BYRGI_AGENT_BIN_DIR", "/usr/local/share/byrgi"),
			GatewayPublicURL: os.Getenv("BYRGI_GATEWAY_PUBLIC_URL"),
			UsageTracking:    usageTracking,
		},
	}

	// Agent endpoint: one TLS listener for gRPC (client cert required, checked
	// per stream) and the HTTP bootstrap API (no client cert yet).
	// TLS terminates in http.Server below; grpc's ServeHTTP exposes the
	// verified client chain to handlers through peer.AuthInfo.
	grpcSrv := grpc.NewServer(
		grpc.KeepaliveParams(keepalive.ServerParameters{Time: 30 * time.Second, Timeout: 10 * time.Second}),
		grpc.KeepaliveEnforcementPolicy(keepalive.EnforcementPolicy{MinTime: 10 * time.Second, PermitWithoutStream: true}),
	)
	agentv1.RegisterAgentServiceServer(grpcSrv, cp)
	agentHTTP := a.AgentHandler()

	agentAddr := env("BYRGI_AGENT_ADDR", ":8443")
	agentSrv := &http.Server{
		Addr: agentAddr,
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.ProtoMajor == 2 && strings.HasPrefix(r.Header.Get("Content-Type"), "application/grpc") {
				grpcSrv.ServeHTTP(w, r)
				return
			}
			agentHTTP.ServeHTTP(w, r)
		}),
		TLSConfig: &tls.Config{
			Certificates: []tls.Certificate{serverCert},
			ClientCAs:    ca.Pool(),
			ClientAuth:   tls.VerifyClientCertIfGiven,
			MinVersion:   tls.VersionTLS12,
			NextProtos:   []string{"h2", "http/1.1"},
		},
		ReadHeaderTimeout: 10 * time.Second,
	}
	apiAddr := env("BYRGI_API_ADDR", ":8080")
	apiSrv := &http.Server{Addr: apiAddr, Handler: a.Handler(), ReadHeaderTimeout: 10 * time.Second}

	errc := make(chan error, 2)
	go func() {
		ln, err := net.Listen("tcp", agentAddr)
		if err != nil {
			errc <- err
			return
		}
		log.Info("agent endpoint listening", "addr", agentAddr, "public_url", publicURL, "ca_hash", ca.Fingerprint())
		errc <- agentSrv.ServeTLS(ln, "", "")
	}()
	go func() {
		log.Info("API listening", "addr", apiAddr, "version", version)
		errc <- apiSrv.ListenAndServe()
	}()

	select {
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			log.Error("server failed", "err", err)
		}
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	apiSrv.Shutdown(shutdown)   //nolint:errcheck
	agentSrv.Shutdown(shutdown) //nolint:errcheck
}
