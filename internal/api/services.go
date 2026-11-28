package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"byrgi/internal/hf"
	"byrgi/internal/jobs"
	"byrgi/internal/spec"
)

type serviceIn struct {
	Project     string `json:"project"`
	Environment string `json:"environment,omitempty"`
	Name        string `json:"name"`
	ServerID    string `json:"server_id,omitempty"` // not used by hosted (external) models
	specIn
	// Force skips the VRAM fit check (the license check cannot be skipped).
	Force bool `json:"force,omitempty"`
}

type releaseIn struct {
	specIn
	Force bool `json:"force,omitempty"`
}

// specIn holds exactly one workload spec.
type specIn struct {
	App      *spec.App        `json:"app,omitempty"`
	VLLM     *spec.VLLM       `json:"vllm,omitempty"`
	External *spec.External   `json:"external,omitempty"`
	MCP      *spec.MCPGateway `json:"mcp,omitempty"`
	Agent    *spec.Agent      `json:"agent,omitempty"`
}

// DriverExternal is a hosted model served by the gateway; it has no server
// and no deployments.
const DriverExternal = "model.external"

// kind returns the service kind and driver, or "" unless exactly one spec is set.
func (s *specIn) kind() (kind, driver string) {
	n := 0
	if s.App != nil {
		n, kind, driver = n+1, "app", "app"
	}
	if s.VLLM != nil {
		n, kind, driver = n+1, "model", "model.vllm"
	}
	if s.External != nil {
		n, kind, driver = n+1, "model", DriverExternal
	}
	if s.MCP != nil {
		n, kind, driver = n+1, "mcp", "mcp.gateway"
	}
	if s.Agent != nil {
		n, kind, driver = n+1, "agent", "agent.cagent"
	}
	if n != 1 {
		return "", ""
	}
	return kind, driver
}

// tokenSecret is the project secret that holds a service's generated key.
func tokenSecret(kind, name string) string {
	n := strings.ToUpper(strings.ReplaceAll(name, "-", "_"))
	switch kind {
	case "model":
		return "MODEL_" + n + "_API_KEY"
	case "mcp":
		return "MCP_" + n + "_TOKEN"
	case "agent":
		return "AGENT_" + n + "_TOKEN"
	}
	return ""
}

type deployment struct {
	ID            string    `json:"id"`
	ReleaseID     string    `json:"release_id"`
	Version       int       `json:"version"`
	ServerID      string    `json:"server_id"`
	Phase         string    `json:"phase"`
	Message       string    `json:"message"`
	FailureReason string    `json:"failure_reason"`
	Progress      float64   `json:"progress"`
	CreatedAt     time.Time `json:"created_at"`
	UpdatedAt     time.Time `json:"updated_at"`
	Events        []event   `json:"events,omitempty"`
}

type event struct {
	Phase     string    `json:"phase"`
	Message   string    `json:"message"`
	CreatedAt time.Time `json:"created_at"`
}

type serviceOut struct {
	ID          string          `json:"id"`
	Project     string          `json:"project"`
	Environment string          `json:"environment"`
	Name        string          `json:"name"`
	Kind        string          `json:"kind"`
	Driver      string          `json:"driver"`
	ServerID    string          `json:"server_id"`
	ServerName  string          `json:"server_name"`
	Spec        json.RawMessage `json:"spec"`
	Status      string          `json:"status"` // phase of the latest deployment
	Endpoint    string          `json:"endpoint,omitempty"`
	Gateway     *gatewayInfo    `json:"gateway,omitempty"` // models only
	CreatedAt   time.Time       `json:"created_at"`
	Deployments []deployment    `json:"deployments,omitempty"`
}

type gatewayInfo struct {
	Model   string `json:"model"`    // name clients send, e.g. demo/llm
	Status  string `json:"status"`   // registered | unreachable | error | pending | disabled
	Error   string `json:"error"`    //
	BaseURL string `json:"base_url"` // public gateway URL (with /v1), if configured
}

const serviceSelect = `
	SELECT s.id, p.slug, e.name, s.name, s.kind, s.driver, COALESCE(s.server_id::text, ''), COALESCE(sv.name, ''), s.created_at,
	       COALESCE((SELECT r.spec FROM releases r WHERE r.service_id = s.id ORDER BY r.version DESC LIMIT 1), '{}'),
	       CASE WHEN s.deleted_at IS NOT NULL THEN 'deleting'
	            -- hosted models have no deployments: their state is the gateway registration
	            WHEN s.driver = 'model.external' THEN COALESCE((SELECT g.status FROM gateway_models g WHERE g.service_id = s.id), 'pending')
	            ELSE COALESCE((SELECT d.phase FROM deployments d WHERE d.service_id = s.id ORDER BY d.created_at DESC LIMIT 1), 'none') END
	FROM services s
	JOIN environments e ON e.id = s.environment_id
	JOIN projects p ON p.id = e.project_id
	LEFT JOIN servers sv ON sv.id = s.server_id`

func scanService(row pgx.Row) (*serviceOut, error) {
	var s serviceOut
	err := row.Scan(&s.ID, &s.Project, &s.Environment, &s.Name, &s.Kind, &s.Driver, &s.ServerID, &s.ServerName, &s.CreatedAt, &s.Spec, &s.Status)
	if err != nil {
		return nil, err
	}
	s.Endpoint = endpointFor(&s)
	return &s, nil
}

func endpointFor(s *serviceOut) string {
	var probe struct {
		Domain string `json:"domain"`
	}
	json.Unmarshal(s.Spec, &probe) //nolint:errcheck
	if probe.Domain == "" {
		return ""
	}
	if s.Kind == "model" {
		return "https://" + probe.Domain + "/v1"
	}
	if s.Kind == "agent" {
		return "https://" + probe.Domain + "/api"
	}
	return "https://" + probe.Domain
}

func (a *API) listServices(w http.ResponseWriter, r *http.Request) error {
	q := serviceSelect
	args := []any{}
	where := []string{}
	if p := r.URL.Query().Get("project"); p != "" {
		args = append(args, p)
		where = append(where, fmt.Sprintf("p.slug = $%d", len(args)))
	}
	if e := r.URL.Query().Get("env"); e != "" {
		args = append(args, e)
		where = append(where, fmt.Sprintf("e.name = $%d", len(args)))
	}
	if len(where) > 0 {
		q += ` WHERE ` + strings.Join(where, " AND ")
	}
	rows, err := a.DB.Query(r.Context(), q+` ORDER BY s.created_at`, args...)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []*serviceOut{}
	for rows.Next() {
		s, err := scanService(rows)
		if err != nil {
			return err
		}
		out = append(out, s)
	}
	writeJSON(w, 200, out)
	return rows.Err()
}

func (a *API) getService(w http.ResponseWriter, r *http.Request) error {
	s, err := scanService(a.DB.QueryRow(r.Context(), serviceSelect+` WHERE s.id = $1`, r.PathValue("id")))
	if err != nil {
		return err
	}
	if s.Kind == "model" {
		g := &gatewayInfo{BaseURL: a.gatewayBaseURL()}
		err := a.DB.QueryRow(r.Context(), `SELECT model_name, status, error FROM gateway_models WHERE service_id = $1`, s.ID).Scan(&g.Model, &g.Status, &g.Error)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		a.fillGateway(&g.Model, &g.Status, s.Project, s.Environment, s.Name)
		s.Gateway = g
	}
	rows, err := a.DB.Query(r.Context(), `
		SELECT d.id, d.release_id, r.version, d.server_id, d.phase, d.message, d.failure_reason, d.progress, d.created_at, d.updated_at
		FROM deployments d JOIN releases r ON r.id = d.release_id
		WHERE d.service_id = $1 ORDER BY d.created_at DESC LIMIT 20`, s.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var d deployment
		if err := rows.Scan(&d.ID, &d.ReleaseID, &d.Version, &d.ServerID, &d.Phase, &d.Message, &d.FailureReason, &d.Progress, &d.CreatedAt, &d.UpdatedAt); err != nil {
			return err
		}
		s.Deployments = append(s.Deployments, d)
	}
	writeJSON(w, 200, s)
	return rows.Err()
}

func (a *API) getDeployment(w http.ResponseWriter, r *http.Request) error {
	var d deployment
	err := a.DB.QueryRow(r.Context(), `
		SELECT d.id, d.release_id, r.version, d.server_id, d.phase, d.message, d.failure_reason, d.progress, d.created_at, d.updated_at
		FROM deployments d JOIN releases r ON r.id = d.release_id WHERE d.id = $1`, r.PathValue("id")).
		Scan(&d.ID, &d.ReleaseID, &d.Version, &d.ServerID, &d.Phase, &d.Message, &d.FailureReason, &d.Progress, &d.CreatedAt, &d.UpdatedAt)
	if err != nil {
		return err
	}
	rows, err := a.DB.Query(r.Context(), `SELECT phase, message, created_at FROM deployment_events WHERE deployment_id = $1 ORDER BY id`, d.ID)
	if err != nil {
		return err
	}
	defer rows.Close()
	d.Events = []event{}
	for rows.Next() {
		var e event
		if err := rows.Scan(&e.Phase, &e.Message, &e.CreatedAt); err != nil {
			return err
		}
		d.Events = append(d.Events, e)
	}
	writeJSON(w, 200, d)
	return rows.Err()
}

// createService creates the service, its first release, and deploys it.
func (a *API) createService(w http.ResponseWriter, r *http.Request) error {
	var in serviceIn
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if !spec.ValidName(in.Name) {
		return errf(400, "service name must be lowercase letters, digits and dashes")
	}
	kind, driver := in.kind()
	if kind == "" {
		return errf(400, "exactly one of app, vllm, external, mcp or agent is required")
	}
	envID, err := a.envID(r, in.Project, in.Environment)
	if err != nil {
		return err
	}
	if driver == DriverExternal {
		return a.createExternal(w, r, envID, &in)
	}
	var serverExists bool
	if err := a.DB.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM servers WHERE id::text = $1)`, in.ServerID).Scan(&serverExists); err != nil {
		return err
	}
	if !serverExists {
		return errf(400, "server_id %q not found", in.ServerID)
	}

	var apiKey, keySecret string
	switch kind {
	case "model":
		in.VLLM.ApplyDefaults(in.Name)
		keySecret, apiKey = tokenSecret(kind, in.Name), randomToken("sk-byrgi-", 24)
		in.VLLM.APIKeySecret = keySecret
	case "mcp":
		in.MCP.ApplyDefaults()
		keySecret, apiKey = tokenSecret(kind, in.Name), randomToken("mcp-byrgi-", 24)
		in.MCP.APIKeySecret = keySecret
		var exists bool
		if err := a.DB.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM services WHERE environment_id = $1 AND kind = 'mcp' AND deleted_at IS NULL)`, envID).Scan(&exists); err != nil {
			return err
		}
		if exists {
			return &httpError{Status: 409, Message: "this environment already has an MCP gateway; add servers to it instead",
				Details: map[string]any{"code": "mcp_gateway_exists"}}
		}
	case "agent":
		in.Agent.ApplyDefaults()
		keySecret, apiKey = tokenSecret(kind, in.Name), randomToken("ag-byrgi-", 24)
		in.Agent.APIKeySecret = keySecret
	}
	specJSON, model, err := a.prepareSpec(r, envID, in.Name, in.ServerID, &in.specIn, in.Force)
	if err != nil {
		return err
	}

	tx, err := a.DB.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	var serviceID string
	if err := tx.QueryRow(r.Context(), `
		INSERT INTO services (environment_id, server_id, name, kind, driver) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
		envID, in.ServerID, in.Name, kind, driver).Scan(&serviceID); err != nil {
		return err
	}
	// Same transaction as the deploy job, so the agent never gets a job
	// whose key secret does not exist yet.
	if apiKey != "" {
		if err := a.setSecretIn(r.Context(), tx, envID, keySecret, apiKey); err != nil {
			return err
		}
	}
	deploymentID, err := a.release(r.Context(), tx, serviceID, in.ServerID, specJSON)
	if err != nil {
		return err
	}
	if err := tx.Commit(r.Context()); err != nil {
		return err
	}
	a.recordModel(r.Context(), model)
	a.audit(r.Context(), "service.create", in.Project+"/"+in.Name, map[string]string{"driver": driver, "deployment_id": deploymentID})

	out := map[string]any{"service_id": serviceID, "deployment_id": deploymentID}
	if apiKey != "" {
		out["api_key"] = apiKey // shown once; stored encrypted as a project secret
		out["api_key_secret"] = keySecret
	}
	writeJSON(w, 201, out)
	return nil
}

// createRelease stores a new spec for an existing service and deploys it.
func (a *API) createRelease(w http.ResponseWriter, r *http.Request) error {
	var in releaseIn
	if err := readJSON(r, &in); err != nil {
		return err
	}
	var envID, serverID, name, driver string
	var prevSpec []byte
	err := a.DB.QueryRow(r.Context(), `
		SELECT s.environment_id, COALESCE(s.server_id::text, ''), s.name, s.driver,
		       (SELECT spec FROM releases WHERE service_id = s.id ORDER BY version DESC LIMIT 1)
		FROM services s WHERE s.id = $1 AND s.deleted_at IS NULL`, r.PathValue("id")).Scan(&envID, &serverID, &name, &driver, &prevSpec)
	if err != nil {
		return err
	}
	if _, d := in.kind(); d != driver {
		return errf(400, "spec type does not match service driver %s", driver)
	}
	if driver == DriverExternal {
		return a.releaseExternal(w, r, envID, r.PathValue("id"), name, in.External)
	}
	// The generated key is stable across releases.
	var prev struct {
		APIKeySecret string `json:"api_key_secret"`
	}
	json.Unmarshal(prevSpec, &prev) //nolint:errcheck
	switch {
	case in.VLLM != nil:
		in.VLLM.ApplyDefaults(name)
		in.VLLM.APIKeySecret = prev.APIKeySecret
	case in.MCP != nil:
		in.MCP.ApplyDefaults()
		in.MCP.APIKeySecret = prev.APIKeySecret
	case in.Agent != nil:
		in.Agent.ApplyDefaults()
		in.Agent.APIKeySecret = prev.APIKeySecret
	}
	specJSON, model, err := a.prepareSpec(r, envID, name, serverID, &in.specIn, in.Force)
	if err != nil {
		return err
	}
	tx, err := a.DB.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	deploymentID, err := a.release(r.Context(), tx, r.PathValue("id"), serverID, specJSON)
	if err != nil {
		return err
	}
	if err := tx.Commit(r.Context()); err != nil {
		return err
	}
	a.recordModel(r.Context(), model)
	a.audit(r.Context(), "service.release", name, map[string]string{"deployment_id": deploymentID})
	writeJSON(w, 201, map[string]string{"deployment_id": deploymentID})
	return nil
}

// redeploy deploys the latest release again (e.g. after a failure).
func (a *API) redeploy(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var serverID *string
	var releaseID, name string
	err = tx.QueryRow(ctx, `
		SELECT s.server_id, r.id, s.name FROM services s JOIN releases r ON r.service_id = s.id
		WHERE s.id = $1 AND s.deleted_at IS NULL ORDER BY r.version DESC LIMIT 1`, r.PathValue("id")).Scan(&serverID, &releaseID, &name)
	if err != nil {
		return err
	}
	if serverID == nil {
		return errf(400, "a hosted model runs on no server; there is nothing to redeploy")
	}
	var deploymentID string
	if err := tx.QueryRow(ctx, `INSERT INTO deployments (release_id, service_id, server_id) VALUES ($1, $2, $3) RETURNING id`,
		releaseID, r.PathValue("id"), *serverID).Scan(&deploymentID); err != nil {
		return err
	}
	if _, err := jobs.Enqueue(ctx, tx, *serverID, jobs.KindDeploy, deploymentID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	a.audit(ctx, "service.redeploy", name, map[string]string{"deployment_id": deploymentID})
	writeJSON(w, 201, map[string]string{"deployment_id": deploymentID})
	return nil
}

func (a *API) stopService(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	rows, err := a.DB.Query(ctx, `
		SELECT id, server_id FROM deployments
		WHERE service_id = $1 AND phase NOT IN ('stopped', 'failed')`, r.PathValue("id"))
	if err != nil {
		return err
	}
	type dep struct{ id, server string }
	var deps []dep
	for rows.Next() {
		var d dep
		if err := rows.Scan(&d.id, &d.server); err != nil {
			rows.Close()
			return err
		}
		deps = append(deps, d)
	}
	rows.Close()
	for _, d := range deps {
		if _, err := jobs.Enqueue(ctx, a.DB, d.server, jobs.KindStop, d.id); err != nil {
			return err
		}
	}
	a.audit(ctx, "service.stop", r.PathValue("id"), map[string]int{"deployments": len(deps)})
	writeJSON(w, 202, map[string]int{"stopping": len(deps)})
	return nil
}

// release inserts the next release version + a deployment + a deploy job.
func (a *API) release(ctx context.Context, tx pgx.Tx, serviceID, serverID string, specJSON []byte) (string, error) {
	var releaseID string
	err := tx.QueryRow(ctx, `
		INSERT INTO releases (service_id, version, spec)
		VALUES ($1, COALESCE((SELECT max(version) FROM releases WHERE service_id = $1), 0) + 1, $2)
		RETURNING id`, serviceID, specJSON).Scan(&releaseID)
	if err != nil {
		return "", err
	}
	var deploymentID string
	if err := tx.QueryRow(ctx, `INSERT INTO deployments (release_id, service_id, server_id) VALUES ($1, $2, $3) RETURNING id`,
		releaseID, serviceID, serverID).Scan(&deploymentID); err != nil {
		return "", err
	}
	_, err = jobs.Enqueue(ctx, tx, serverID, jobs.KindDeploy, deploymentID)
	return deploymentID, err
}

// prepareSpec validates the spec and, for models, runs the license and VRAM checks.
func (a *API) prepareSpec(r *http.Request, envID, name, serverID string, in *specIn, force bool) ([]byte, *hf.ModelInfo, error) {
	app, v := in.App, in.VLLM
	switch {
	case in.MCP != nil:
		raw, err := a.prepareMCP(r.Context(), envID, in.MCP)
		return raw, nil, err
	case in.Agent != nil:
		raw, err := a.prepareAgent(r.Context(), envID, serverID, in.Agent)
		return raw, nil, err
	}
	if app != nil {
		if err := app.Validate(); err != nil {
			return nil, nil, errf(400, "%v", err)
		}
		for _, m := range app.Models {
			var modelServer, modelDriver string
			err := a.DB.QueryRow(r.Context(), `SELECT COALESCE(server_id::text, ''), driver FROM services WHERE environment_id = $1 AND name = $2 AND kind = 'model' AND deleted_at IS NULL`, envID, m).Scan(&modelServer, &modelDriver)
			if err != nil {
				return nil, nil, errf(400, "model service %q not found in this environment", m)
			}
			if modelDriver == DriverExternal {
				return nil, nil, errf(400, "%q is a hosted model; call it through the gateway with a project API key instead of wiring it into the app", m)
			}
			if modelServer != serverID {
				return nil, nil, errf(400, "model %q runs on another server; apps must run on the same server as the models they use", m)
			}
		}
		raw, err := json.Marshal(app)
		return raw, nil, err
	}

	if err := v.Validate(); err != nil {
		return nil, nil, errf(400, "%v", err)
	}
	if !v.Hub() {
		// Local folders and S3 prefixes are only visible to the node: it
		// checks them when deploying. Credentials must exist now, though.
		if v.S3 != nil {
			for _, n := range []string{v.S3.AccessKeySecret, v.S3.SecretKeySecret} {
				if n == "" {
					continue
				}
				if err := a.requireSecret(r.Context(), envID, n); err != nil {
					return nil, nil, err
				}
			}
		}
		raw, err := json.Marshal(v)
		return raw, nil, err
	}
	token := ""
	if v.HFTokenSecret != "" {
		var ct []byte
		if err := a.DB.QueryRow(r.Context(), `SELECT ciphertext FROM secrets WHERE environment_id = $1 AND name = $2`, envID, v.HFTokenSecret).Scan(&ct); err != nil {
			return nil, nil, errf(400, "secret %s is not set", v.HFTokenSecret)
		}
		pt, err := a.Box.Open(ct, []byte(envID+"/"+v.HFTokenSecret))
		if err != nil {
			return nil, nil, err
		}
		token = string(pt)
	}
	info, err := a.hubClient(v.Source, v.HFEndpoint, token).Inspect(r.Context(), v.HFRepo, v.Revision)
	if err != nil {
		return nil, nil, errf(400, "%v", err)
	}
	if info.NeedsLicenseAck() && !v.LicenseAck {
		return nil, nil, &httpError{Status: 409, Message: fmt.Sprintf(
			"model %s uses license %q (gated: %v); review it and set license_ack to deploy", info.Repo, info.License, info.Gated),
			Details: map[string]any{"license": info.License, "gated": info.Gated, "code": "license_ack_required"}}
	}
	if !force {
		if err := a.checkFit(r.Context(), serverID, v, info); err != nil {
			return nil, nil, err
		}
	}
	raw, err := json.Marshal(v)
	return raw, info, err
}

type gpuCaps struct {
	GPUs []struct {
		MemoryTotalBytes json.Number `json:"memory_total_bytes"`
	} `json:"gpus"`
	DiskFreeBytes json.Number `json:"disk_free_bytes"`
}

// checkFit compares the model estimate with the selected server's GPUs and disk.
func (a *API) checkFit(ctx context.Context, serverID string, v *spec.VLLM, info *hf.ModelInfo) error {
	var raw []byte
	if err := a.DB.QueryRow(ctx, `SELECT capabilities FROM servers WHERE id = $1`, serverID).Scan(&raw); err != nil {
		return err
	}
	var caps gpuCaps
	if err := json.Unmarshal(raw, &caps); err != nil {
		return err
	}
	if v.CPU { // runs in host RAM; only the disk check applies
		return checkDisk(caps, info)
	}
	if len(caps.GPUs) < v.GPUCount {
		return &httpError{Status: 409, Message: fmt.Sprintf("server has %d GPU(s), %d requested", len(caps.GPUs), v.GPUCount),
			Details: map[string]any{"code": "not_enough_gpus"}}
	}
	var vram int64
	for _, g := range caps.GPUs[:v.GPUCount] {
		n, _ := g.MemoryTotalBytes.Int64()
		vram += n
	}
	usable := int64(float64(vram) * v.GPUMemoryUtilization)
	if info.EstVRAMBytes > usable {
		return &httpError{Status: 409,
			Message: fmt.Sprintf("model needs ~%s VRAM but %d GPU(s) provide ~%s usable; use more GPUs, a smaller/quantized model, or force", gib(info.EstVRAMBytes), v.GPUCount, gib(usable)),
			Details: map[string]any{"code": "vram_insufficient", "est_vram_bytes": info.EstVRAMBytes, "usable_vram_bytes": usable}}
	}
	return checkDisk(caps, info)
}

func checkDisk(caps gpuCaps, info *hf.ModelInfo) error {
	if free, _ := caps.DiskFreeBytes.Int64(); free > 0 && info.TotalBytes > free {
		return &httpError{Status: 409, Message: fmt.Sprintf("model download is %s but only %s disk is free", gib(info.TotalBytes), gib(free)),
			Details: map[string]any{"code": "disk_insufficient"}}
	}
	return nil
}

func gib(b int64) string { return fmt.Sprintf("%.1f GiB", float64(b)/(1<<30)) }

func (a *API) recordModel(ctx context.Context, info *hf.ModelInfo) {
	if info == nil {
		return
	}
	_, err := a.DB.Exec(ctx, `
		INSERT INTO models (hf_repo, revision, license, gated, weights_bytes, est_vram_bytes, license_acked_at)
		VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7 THEN now() END)
		ON CONFLICT (hf_repo, revision) DO UPDATE SET license = EXCLUDED.license, gated = EXCLUDED.gated,
		  weights_bytes = EXCLUDED.weights_bytes, est_vram_bytes = EXCLUDED.est_vram_bytes,
		  license_acked_at = COALESCE(models.license_acked_at, EXCLUDED.license_acked_at)`,
		info.Repo, info.Commit, info.License, info.Gated, info.WeightsBytes, info.EstVRAMBytes, info.NeedsLicenseAck())
	if err != nil {
		a.Log.Error("record model", "err", err)
	}
}

func (a *API) inspectModel(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	endpoint := q.Get("endpoint")
	if endpoint != "" && !strings.HasPrefix(endpoint, "https://") && !strings.HasPrefix(endpoint, "http://") {
		return errf(400, "endpoint must be an http(s) URL")
	}
	info, err := a.hubClient(q.Get("source"), endpoint, "").Inspect(r.Context(), q.Get("repo"), q.Get("revision"))
	if err != nil {
		return errf(400, "%v", err)
	}
	writeJSON(w, 200, map[string]any{
		"repo": info.Repo, "commit": info.Commit, "license": info.License, "gated": info.Gated,
		"needs_license_ack": info.NeedsLicenseAck(), "weights_bytes": info.WeightsBytes,
		"total_bytes": info.TotalBytes, "est_vram_bytes": info.EstVRAMBytes, "files": len(info.Files),
	})
	return nil
}
