// Package api is the REST API used by the dashboard and the CLI, plus the
// small unauthenticated bootstrap API agents use to join.
package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"byrgi/internal/gateway"
	"byrgi/internal/hf"
	"byrgi/internal/mcp"
	"byrgi/internal/pki"
	"byrgi/internal/secrets"
)

type Config struct {
	AdminToken     string
	AgentPublicURL string // e.g. https://cp.example.com:8443 (embedded in install commands)
	AgentBinDir    string // directory with byrgi-agent-linux-<arch>
	Version        string
	// GatewayPublicURL is the address clients use for the LiteLLM gateway,
	// e.g. https://ai.example.com (shown in the UI; /v1 is appended).
	GatewayPublicURL string
	UsageTracking    bool // LiteLLM spend logs are copied into usage_events
}

type API struct {
	DB  *pgxpool.Pool
	Box *secrets.Box
	CA  *pki.CA
	HF  func(token string) *hf.Client
	Log *slog.Logger
	Cfg Config
	// Gateway is nil when no LiteLLM gateway is configured.
	Gateway    *gateway.Client
	Reconciler *gateway.Reconciler
	// Catalog is Docker's MCP catalog (servers the MCP gateway can run).
	Catalog *mcp.Catalog
}

// Handler returns the admin REST API (served on the API port).
func (a *API) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })

	h := func(pattern string, fn func(http.ResponseWriter, *http.Request) error) {
		mux.Handle(pattern, a.auth(fn))
	}
	h("GET /api/v1/projects", a.listProjects)
	h("POST /api/v1/projects", a.createProject)
	h("GET /api/v1/projects/{slug}/secrets", a.listSecrets)
	h("PUT /api/v1/projects/{slug}/secrets/{name}", a.putSecret)
	h("DELETE /api/v1/projects/{slug}/secrets/{name}", a.deleteSecret)
	h("GET /api/v1/projects/{slug}/environments", a.listEnvironments)
	h("POST /api/v1/projects/{slug}/environments", a.createEnvironment)
	h("DELETE /api/v1/projects/{slug}/environments/{env}", a.deleteEnvironment)

	h("GET /api/v1/servers", a.listServers)
	h("GET /api/v1/servers/{id}", a.getServer)
	h("POST /api/v1/servers/{id}/cache/purge", a.purgeCache)
	h("GET /api/v1/jobs/{id}", a.getJob)
	h("POST /api/v1/servers/join-tokens", a.createJoinToken)

	h("GET /api/v1/models/inspect", a.inspectModel)
	h("GET /api/v1/models", a.listModels)
	h("GET /api/v1/models/providers", a.listProviders)

	h("GET /api/v1/gateway", a.getGateway)
	h("GET /api/v1/projects/{slug}/api-keys", a.listAPIKeys)
	h("POST /api/v1/projects/{slug}/api-keys", a.createAPIKey)
	h("PATCH /api/v1/projects/{slug}/api-keys/{id}", a.updateAPIKey)
	h("DELETE /api/v1/projects/{slug}/api-keys/{id}", a.revokeAPIKey)
	h("GET /api/v1/usage", a.usage)

	h("GET /api/v1/services", a.listServices)
	h("POST /api/v1/services", a.createService)
	h("GET /api/v1/services/{id}", a.getService)
	h("POST /api/v1/services/{id}/releases", a.createRelease)
	h("POST /api/v1/services/{id}/redeploy", a.redeploy)
	h("POST /api/v1/services/{id}/stop", a.stopService)
	h("DELETE /api/v1/services/{id}", a.deleteService)
	h("GET /api/v1/deployments/{id}", a.getDeployment)

	h("GET /api/v1/mcp/catalog", a.listCatalog)
	h("GET /api/v1/mcp/catalog/{name}", a.getCatalogServer)
	h("PUT /api/v1/services/{id}/mcp/servers/{name}", a.putMCPServer)
	h("DELETE /api/v1/services/{id}/mcp/servers/{name}", a.deleteMCPServer)

	h("GET /api/v1/audit", a.listAudit)
	return withLogging(a.Log, mux)
}

// AgentHandler is served on the agent TLS port next to gRPC.
func (a *API) AgentHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /agent/v1/ca", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/x-pem-file")
		w.Write(a.CA.CertPEM) //nolint:errcheck
	})
	mux.HandleFunc("POST /agent/v1/join", wrap(a.join))
	mux.HandleFunc("GET /agent/v1/install.sh", a.installScript)
	mux.HandleFunc("GET /agent/v1/download/{file}", a.downloadAgent)
	return withLogging(a.Log, mux)
}

// ---------- helpers ----------

type httpError struct {
	Status  int
	Message string
	Details any
}

func (e *httpError) Error() string { return e.Message }

func errf(status int, format string, args ...any) error {
	return &httpError{Status: status, Message: fmt.Sprintf(format, args...)}
}

func wrap(fn func(http.ResponseWriter, *http.Request) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if err := fn(w, r); err != nil {
			writeErr(w, err)
		}
	}
}

func (a *API) auth(fn func(http.ResponseWriter, *http.Request) error) http.Handler {
	return wrap(func(w http.ResponseWriter, r *http.Request) error {
		got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if subtle.ConstantTimeCompare([]byte(got), []byte(a.Cfg.AdminToken)) != 1 {
			return errf(http.StatusUnauthorized, "invalid or missing API token")
		}
		return fn(w, r)
	})
}

func writeErr(w http.ResponseWriter, err error) {
	var he *httpError
	if errors.As(err, &he) {
		body := map[string]any{"error": he.Message}
		if he.Details != nil {
			body["details"] = he.Details
		}
		writeJSON(w, he.Status, body)
		return
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		switch pgErr.Code {
		case "23505":
			writeJSON(w, http.StatusConflict, map[string]string{"error": "already exists"})
			return
		case "23514", "22P02":
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid value: " + pgErr.ConstraintName})
			return
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "not found"})
		return
	}
	slog.Error("internal error", "err", err)
	writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v) //nolint:errcheck
}

func readJSON(r *http.Request, v any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return errf(http.StatusBadRequest, "invalid JSON body: %v", err)
	}
	return nil
}

func randomToken(prefix string, n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return prefix + hex.EncodeToString(b)
}

func sha256Hex(s string) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])
}

func (a *API) audit(ctx context.Context, action, target string, details any) {
	raw, _ := json.Marshal(details)
	if details == nil {
		raw = []byte("{}")
	}
	if _, err := a.DB.Exec(ctx, `INSERT INTO audit_log (actor, action, target, details) VALUES ('admin', $1, $2, $3)`, action, target, raw); err != nil {
		a.Log.Error("audit", "err", err)
	}
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (s *statusRecorder) WriteHeader(c int) { s.status = c; s.ResponseWriter.WriteHeader(c) }

func withLogging(log *slog.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		rec := &statusRecorder{ResponseWriter: w, status: 200}
		next.ServeHTTP(rec, r)
		log.Info("http", "method", r.Method, "path", r.URL.Path, "status", rec.status, "dur", time.Since(start).Round(time.Millisecond))
	})
}
