package api

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"byrgi/internal/gateway"
	"byrgi/internal/jobs"
	"byrgi/internal/spec"
)

var durationRe = regexp.MustCompile(`^[0-9]{1,4}(s|m|h|d|mo)$`)

func (a *API) requireGateway() error {
	if a.Gateway == nil {
		return &httpError{Status: http.StatusServiceUnavailable,
			Message: "the gateway is not configured: set BYRGI_GATEWAY_URL and BYRGI_GATEWAY_MASTER_KEY on the server",
			Details: map[string]any{"code": "gateway_not_configured"}}
	}
	return nil
}

func (a *API) kick() {
	if a.Reconciler != nil {
		a.Reconciler.Kick()
	}
}

// getGateway reports whether the gateway is configured and reachable.
func (a *API) getGateway(w http.ResponseWriter, r *http.Request) error {
	out := map[string]any{"configured": a.Gateway != nil, "public_url": a.Cfg.GatewayPublicURL, "usage_tracking": a.Cfg.UsageTracking}
	if a.Gateway != nil {
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		if err := a.Gateway.Health(ctx); err != nil {
			out["healthy"], out["error"] = false, err.Error()
		} else {
			out["healthy"] = true
		}
	}
	writeJSON(w, 200, out)
	return nil
}

// ---------- API keys ----------

type limitsIn struct {
	RPMLimit       int     `json:"rpm_limit,omitempty"`
	TPMLimit       int     `json:"tpm_limit,omitempty"`
	MaxParallel    int     `json:"max_parallel,omitempty"`
	MaxBudget      float64 `json:"max_budget,omitempty"`
	BudgetDuration string  `json:"budget_duration,omitempty"`
}

func (l limitsIn) validate() error {
	if l.RPMLimit < 0 || l.TPMLimit < 0 || l.MaxParallel < 0 || l.MaxBudget < 0 {
		return errf(400, "limits must be positive (0 or empty means no limit)")
	}
	if l.BudgetDuration != "" && !durationRe.MatchString(l.BudgetDuration) {
		return errf(400, "budget_duration must look like 30d, 12h or 1mo")
	}
	if l.BudgetDuration != "" && l.MaxBudget == 0 {
		return errf(400, "budget_duration needs max_budget")
	}
	return nil
}

func (l limitsIn) gateway() gateway.Limits {
	return gateway.Limits{RPM: l.RPMLimit, TPM: l.TPMLimit, MaxParallel: l.MaxParallel, MaxBudget: l.MaxBudget, BudgetDuration: l.BudgetDuration}
}

// nullInt maps "no limit" (0) to SQL NULL.
func nullInt(v int) *int {
	if v == 0 {
		return nil
	}
	return &v
}

func nullFloat(v float64) *float64 {
	if v == 0 {
		return nil
	}
	return &v
}

type apiKey struct {
	ID             string     `json:"id"`
	Project        string     `json:"project"`
	Environment    string     `json:"environment"` // "" = every environment
	Models         []string   `json:"models"`      // empty = every model in scope
	Name           string     `json:"name"`
	Prefix         string     `json:"prefix"`
	RPMLimit       *int       `json:"rpm_limit"`
	TPMLimit       *int       `json:"tpm_limit"`
	MaxParallel    *int       `json:"max_parallel"`
	MaxBudget      *float64   `json:"max_budget"`
	BudgetDuration string     `json:"budget_duration"`
	ExpiresAt      *time.Time `json:"expires_at"`
	RevokedAt      *time.Time `json:"revoked_at"`
	CreatedAt      time.Time  `json:"created_at"`
	Requests       int64      `json:"requests"`
	TotalTokens    int64      `json:"total_tokens"`
	Spend          float64    `json:"spend"`
	LastUsedAt     *time.Time `json:"last_used_at"`
}

func (a *API) listAPIKeys(w http.ResponseWriter, r *http.Request) error {
	rows, err := a.DB.Query(r.Context(), `
		SELECT k.id, p.slug, COALESCE(e.name, ''), k.models, k.name, k.prefix, k.rpm_limit, k.tpm_limit, k.max_parallel, k.max_budget, k.budget_duration,
		       k.expires_at, k.revoked_at, k.created_at,
		       COALESCE(u.requests, 0), COALESCE(u.tokens, 0), COALESCE(u.spend, 0), u.last_used
		FROM api_keys k JOIN projects p ON p.id = k.project_id
		LEFT JOIN environments e ON e.id = k.environment_id
		LEFT JOIN LATERAL (
			SELECT count(*) FILTER (WHERE status = 'success') AS requests, sum(total_tokens)::bigint AS tokens, sum(spend) AS spend,
			       max(started_at) AS last_used
			FROM usage_events WHERE api_key_hash = k.token_hash) u ON true
		WHERE p.slug = $1 ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC`, r.PathValue("slug"))
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []apiKey{}
	for rows.Next() {
		var k apiKey
		if err := rows.Scan(&k.ID, &k.Project, &k.Environment, &k.Models, &k.Name, &k.Prefix, &k.RPMLimit, &k.TPMLimit, &k.MaxParallel, &k.MaxBudget, &k.BudgetDuration,
			&k.ExpiresAt, &k.RevokedAt, &k.CreatedAt, &k.Requests, &k.TotalTokens, &k.Spend, &k.LastUsedAt); err != nil {
			return err
		}
		out = append(out, k)
	}
	writeJSON(w, 200, out)
	return rows.Err()
}

func (a *API) createAPIKey(w http.ResponseWriter, r *http.Request) error {
	if err := a.requireGateway(); err != nil {
		return err
	}
	var in struct {
		Name          string   `json:"name"`
		ExpiresInDays int      `json:"expires_in_days,omitempty"`
		Environment   string   `json:"environment,omitempty"` // limit the key to one environment
		Models        []string `json:"models,omitempty"`      // limit the key to these public model names
		limitsIn
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || len(in.Name) > 64 {
		return errf(400, "name is required (max 64 characters)")
	}
	if err := in.validate(); err != nil {
		return err
	}
	if in.ExpiresInDays < 0 || in.ExpiresInDays > 3650 {
		return errf(400, "expires_in_days must be 0-3650")
	}
	ctx := r.Context()
	slug := r.PathValue("slug")
	projectID, err := a.projectID(r, slug)
	if err != nil {
		return err
	}
	var envID *string
	scope := gateway.KeyScope{}
	if in.Environment != "" {
		id, err := a.envID(r, slug, in.Environment)
		if err != nil {
			return err
		}
		envID, scope.EnvID = &id, id
	}
	if len(in.Models) > 50 {
		return errf(400, "at most 50 models per key")
	}
	scope.Models, err = a.checkKeyModels(r, projectID, scope.EnvID, in.Models)
	if err != nil {
		return err
	}
	models, modelsHash, err := gateway.ProjectModels(ctx, a.DB, slug, scope)
	if err != nil {
		return err
	}
	var expires *time.Time
	if in.ExpiresInDays > 0 {
		t := time.Now().Add(time.Duration(in.ExpiresInDays) * 24 * time.Hour)
		expires = &t
	}

	raw := randomToken("sk-byrgi-", 24)
	hash := gateway.HashKey(raw)
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var id string
	err = tx.QueryRow(ctx, `
		INSERT INTO api_keys (project_id, name, prefix, token_hash, rpm_limit, tpm_limit, max_parallel, max_budget, budget_duration, expires_at, models_synced,
		                      environment_id, models)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
		projectID, in.Name, raw[:13], hash, nullInt(in.RPMLimit), nullInt(in.TPMLimit), nullInt(in.MaxParallel),
		nullFloat(in.MaxBudget), in.BudgetDuration, expires, modelsHash, envID, scope.Models).Scan(&id)
	if err != nil {
		return err
	}
	err = a.Gateway.GenerateKey(ctx, gateway.KeyRequest{
		Key: raw, Alias: slug + "/" + in.Name + "/" + id[:8], Models: models, Limits: in.gateway(), Expires: expires,
		Metadata: map[string]string{"byrgi_project": slug, "byrgi_key_id": id},
	})
	if err != nil {
		return errf(http.StatusBadGateway, "create key in gateway: %v", err)
	}
	if err := tx.Commit(ctx); err != nil {
		a.Gateway.DeleteKey(context.Background(), hash) //nolint:errcheck
		return err
	}
	a.audit(ctx, "api_key.create", slug+"/"+in.Name, map[string]any{"key_id": id, "prefix": raw[:13], "limits": in.limitsIn,
		"environment": in.Environment, "models": scope.Models})
	writeJSON(w, 201, map[string]any{
		"id": id, "key": raw, // shown once
		"base_url": a.gatewayBaseURL(), "models": models,
	})
	return nil
}

// checkKeyModels validates model names for a key: each must be a model
// service of the project (in envID when set), running or not, so a key can be
// made before its model is up. Returns the deduplicated, sorted names.
func (a *API) checkKeyModels(r *http.Request, projectID, envID string, names []string) ([]string, error) {
	if len(names) == 0 {
		return []string{}, nil
	}
	rows, err := a.DB.Query(r.Context(), `
		SELECT p.slug, e.name, s.name FROM services s
		JOIN environments e ON e.id = s.environment_id JOIN projects p ON p.id = e.project_id
		WHERE e.project_id = $1 AND ($2 = '' OR e.id::text = $2) AND s.kind = 'model' AND s.deleted_at IS NULL`, projectID, envID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	known := map[string]bool{}
	for rows.Next() {
		var p, e, s string
		if err := rows.Scan(&p, &e, &s); err != nil {
			return nil, err
		}
		known[gateway.ModelName(p, e, s)] = true
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	out := []string{}
	for _, n := range names {
		if !known[n] {
			return nil, errf(400, "model %q is not a model of this project%s", n, map[bool]string{true: " environment", false: ""}[envID != ""])
		}
		if !seen[n] {
			seen[n] = true
			out = append(out, n)
		}
	}
	sort.Strings(out)
	return out, nil
}

func (a *API) gatewayBaseURL() string {
	if a.Cfg.GatewayPublicURL == "" {
		return ""
	}
	return strings.TrimRight(a.Cfg.GatewayPublicURL, "/") + "/v1"
}

func (a *API) keyHash(ctx context.Context, slug, id string) (string, string, error) {
	var hash, name string
	var revoked *time.Time
	err := a.DB.QueryRow(ctx, `
		SELECT k.token_hash, k.name, k.revoked_at FROM api_keys k JOIN projects p ON p.id = k.project_id
		WHERE p.slug = $1 AND k.id::text = $2`, slug, id).Scan(&hash, &name, &revoked)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", errf(404, "API key not found")
	}
	if err != nil {
		return "", "", err
	}
	if revoked != nil {
		return "", "", errf(409, "API key is revoked")
	}
	return hash, name, nil
}

func (a *API) updateAPIKey(w http.ResponseWriter, r *http.Request) error {
	if err := a.requireGateway(); err != nil {
		return err
	}
	var in limitsIn
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if err := in.validate(); err != nil {
		return err
	}
	ctx := r.Context()
	hash, name, err := a.keyHash(ctx, r.PathValue("slug"), r.PathValue("id"))
	if err != nil {
		return err
	}
	if err := a.Gateway.UpdateKeyLimits(ctx, hash, in.gateway()); err != nil {
		return errf(http.StatusBadGateway, "update key in gateway: %v", err)
	}
	if _, err := a.DB.Exec(ctx, `
		UPDATE api_keys SET rpm_limit = $2, tpm_limit = $3, max_parallel = $4, max_budget = $5, budget_duration = $6
		WHERE id = $1`, r.PathValue("id"), nullInt(in.RPMLimit), nullInt(in.TPMLimit), nullInt(in.MaxParallel), nullFloat(in.MaxBudget), in.BudgetDuration); err != nil {
		return err
	}
	a.audit(ctx, "api_key.update", r.PathValue("slug")+"/"+name, map[string]any{"key_id": r.PathValue("id"), "limits": in})
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (a *API) revokeAPIKey(w http.ResponseWriter, r *http.Request) error {
	if err := a.requireGateway(); err != nil {
		return err
	}
	ctx := r.Context()
	hash, name, err := a.keyHash(ctx, r.PathValue("slug"), r.PathValue("id"))
	if err != nil {
		return err
	}
	if err := a.Gateway.DeleteKey(ctx, hash); err != nil {
		return errf(http.StatusBadGateway, "revoke key in gateway: %v", err)
	}
	if _, err := a.DB.Exec(ctx, `UPDATE api_keys SET revoked_at = now() WHERE id = $1`, r.PathValue("id")); err != nil {
		return err
	}
	a.audit(ctx, "api_key.revoke", r.PathValue("slug")+"/"+name, map[string]string{"key_id": r.PathValue("id")})
	w.WriteHeader(http.StatusNoContent)
	return nil
}

// ---------- usage ----------

type usageRow struct {
	Key              string  `json:"key,omitempty"`  // day, model, or key id
	Name             string  `json:"name,omitempty"` // key name (by_key only)
	Project          string  `json:"project,omitempty"`
	Requests         int64   `json:"requests"` // successful
	Errors           int64   `json:"errors"`   // rejected or failed (auth, rate limit, upstream)
	PromptTokens     int64   `json:"prompt_tokens"`
	CompletionTokens int64   `json:"completion_tokens"`
	TotalTokens      int64   `json:"total_tokens"`
	Spend            float64 `json:"spend"`
}

func (a *API) usage(w http.ResponseWriter, r *http.Request) error {
	days := 30
	if v := r.URL.Query().Get("days"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 365 {
			return errf(400, "days must be 1-365")
		}
		days = n
	}
	project := r.URL.Query().Get("project")
	base := `
		WITH u AS (
			SELECT ue.*, k.id::text AS key_id, k.name AS key_name, p.slug AS project
			FROM usage_events ue
			LEFT JOIN api_keys k ON k.token_hash = ue.api_key_hash
			LEFT JOIN projects p ON p.id = k.project_id
			WHERE ue.started_at >= now() - make_interval(days => $1) AND ($2 = '' OR p.slug = $2))
		SELECT %s, count(*) FILTER (WHERE status = 'success'), count(*) FILTER (WHERE status <> 'success'),
		       COALESCE(sum(prompt_tokens), 0)::bigint, COALESCE(sum(completion_tokens), 0)::bigint,
		       COALESCE(sum(total_tokens), 0)::bigint, COALESCE(sum(spend), 0)::float8
		FROM u %s`
	query := func(sel, group string, withNames bool) ([]usageRow, error) {
		rows, err := a.DB.Query(r.Context(), strings.Replace(strings.Replace(base, "%s", sel, 1), "%s", group, 1), days, project)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		out := []usageRow{}
		for rows.Next() {
			var x usageRow
			dest := []any{&x.Key}
			if withNames {
				dest = append(dest, &x.Name, &x.Project)
			}
			dest = append(dest, &x.Requests, &x.Errors, &x.PromptTokens, &x.CompletionTokens, &x.TotalTokens, &x.Spend)
			if err := rows.Scan(dest...); err != nil {
				return nil, err
			}
			out = append(out, x)
		}
		return out, rows.Err()
	}
	totals, err := query(`''`, ``, false)
	if err != nil {
		return err
	}
	byDay, err := query(`to_char(date_trunc('day', started_at), 'YYYY-MM-DD')`, `GROUP BY 1 ORDER BY 1`, false)
	if err != nil {
		return err
	}
	byModel, err := query(`model`, `GROUP BY 1 ORDER BY 6 DESC, 2 DESC`, false)
	if err != nil {
		return err
	}
	byKey, err := query(`COALESCE(key_id, ''), COALESCE(key_name, '(not a Byrgi key)'), COALESCE(project, '')`,
		`GROUP BY 1, 2, 3 ORDER BY 8 DESC, 4 DESC`, true)
	if err != nil {
		return err
	}
	writeJSON(w, 200, map[string]any{
		"days": days, "project": project, "tracking": a.Cfg.UsageTracking,
		"totals": totals[0], "by_day": byDay, "by_model": byModel, "by_key": byKey,
	})
	return nil
}

// ---------- model management ----------

type managedModel struct {
	ServiceID      string     `json:"service_id"`
	Project        string     `json:"project"`
	Environment    string     `json:"environment"`
	Name           string     `json:"name"`
	ServerID       string     `json:"server_id"`
	ServerName     string     `json:"server_name"`
	ServerStatus   string     `json:"server_status"` // pending | online | offline
	HFRepo         string     `json:"hf_repo"`
	Revision       string     `json:"revision"`
	Source         string     `json:"source"`   // huggingface | modelscope | local | s3 | external
	Weights        string     `json:"weights"`  // human label: repo, s3://..., local:..., or provider/model
	Provider       string     `json:"provider"` // hosted models only
	Status         string     `json:"status"`
	Commit         string     `json:"commit"`
	License        string     `json:"license"`
	Gated          bool       `json:"gated"`
	LicenseAckedAt *time.Time `json:"license_acked_at"`
	WeightsBytes   int64      `json:"weights_bytes"`
	EstVRAMBytes   int64      `json:"est_vram_bytes"`
	GatewayModel   string     `json:"gateway_model"`
	GatewayStatus  string     `json:"gateway_status"` // registered | unreachable | error | pending | disabled
	GatewayError   string     `json:"gateway_error"`
	Requests30d    int64      `json:"requests_30d"`
	Tokens30d      int64      `json:"tokens_30d"`
}

func (a *API) listModels(w http.ResponseWriter, r *http.Request) error {
	rows, err := a.DB.Query(r.Context(), `
		SELECT s.id, p.slug, e.name, s.name, COALESCE(sv.id::text, ''), COALESCE(sv.name, ''), COALESCE(sv.status, ''),
		       COALESCE(rel.spec->>'hf_repo', ''), COALESCE(rel.spec->>'revision', ''), s.driver, COALESCE(rel.spec, '{}'),
		       CASE WHEN s.deleted_at IS NOT NULL THEN 'deleting'
		            WHEN s.driver = 'model.external' THEN COALESCE(g.status, 'pending')
		            ELSE COALESCE(dep.phase, 'none') END,
		       COALESCE(m.revision, ''), COALESCE(m.license, ''), COALESCE(m.gated, false), m.license_acked_at,
		       COALESCE(m.weights_bytes, 0), COALESCE(m.est_vram_bytes, 0),
		       COALESCE(g.model_name, ''), COALESCE(g.status, ''), COALESCE(g.error, ''),
		       COALESCE(u.requests, 0), COALESCE(u.tokens, 0)
		FROM services s
		JOIN environments e ON e.id = s.environment_id
		JOIN projects p ON p.id = e.project_id
		LEFT JOIN servers sv ON sv.id = s.server_id
		LEFT JOIN LATERAL (SELECT spec FROM releases WHERE service_id = s.id ORDER BY version DESC LIMIT 1) rel ON true
		LEFT JOIN LATERAL (SELECT phase FROM deployments WHERE service_id = s.id ORDER BY created_at DESC LIMIT 1) dep ON true
		LEFT JOIN LATERAL (SELECT * FROM models WHERE hf_repo = rel.spec->>'hf_repo' AND s.driver = 'model.vllm'
		                   AND COALESCE(rel.spec->>'source', 'huggingface') IN ('huggingface', 'modelscope')
		                   ORDER BY created_at DESC LIMIT 1) m ON true
		LEFT JOIN gateway_models g ON g.service_id = s.id
		LEFT JOIN LATERAL (
			SELECT count(*) FILTER (WHERE status = 'success') AS requests, sum(total_tokens)::bigint AS tokens FROM usage_events
			WHERE model = g.model_name AND started_at >= now() - interval '30 days') u ON true
		WHERE s.kind = 'model' ORDER BY p.slug, s.name`)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []managedModel{}
	for rows.Next() {
		var m managedModel
		var driver string
		var rawSpec []byte
		if err := rows.Scan(&m.ServiceID, &m.Project, &m.Environment, &m.Name, &m.ServerID, &m.ServerName, &m.ServerStatus, &m.HFRepo, &m.Revision,
			&driver, &rawSpec, &m.Status,
			&m.Commit, &m.License, &m.Gated, &m.LicenseAckedAt, &m.WeightsBytes, &m.EstVRAMBytes,
			&m.GatewayModel, &m.GatewayStatus, &m.GatewayError, &m.Requests30d, &m.Tokens30d); err != nil {
			return err
		}
		m.Source, m.Weights, m.Provider = modelSource(driver, rawSpec)
		a.fillGateway(&m.GatewayModel, &m.GatewayStatus, m.Project, m.Environment, m.Name)
		out = append(out, m)
	}
	writeJSON(w, 200, out)
	return rows.Err()
}

// fillGateway sets the public model name and a status when the reconciler
// has not written one (gateway off, or the model is not running yet).
func (a *API) fillGateway(name, status *string, project, env, service string) {
	if *name == "" {
		*name = gateway.ModelName(project, env, service)
	}
	if a.Gateway == nil {
		*status = "disabled"
	} else if *status == "" {
		*status = "pending" // registered once a deployment is running
	}
}

// deleteService stops every deployment, then the reconciler removes the
// service (and a model's key secret) once the node confirms.
func (a *API) deleteService(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	id := r.PathValue("id")
	var envID, name, kind string
	var deleted *time.Time
	err := a.DB.QueryRow(ctx, `SELECT environment_id, name, kind, deleted_at FROM services WHERE id::text = $1`, id).Scan(&envID, &name, &kind, &deleted)
	if err != nil {
		return err
	}
	if deleted != nil {
		return errf(409, "service is already being deleted")
	}
	if kind == "model" || kind == "mcp" {
		if err := a.refuseIfUsed(ctx, envID, kind, name); err != nil {
			return err
		}
	}

	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	if _, err := tx.Exec(ctx, `UPDATE services SET deleted_at = now() WHERE id = $1`, id); err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `SELECT id, server_id FROM deployments WHERE service_id = $1 AND phase <> 'stopped'`, id)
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
		if _, err := jobs.Enqueue(ctx, tx, d.server, jobs.KindStop, d.id); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	a.kick()
	a.audit(ctx, "service.delete", name, map[string]any{"service_id": id, "deployments": len(deps)})
	writeJSON(w, 202, map[string]any{"deleting": true, "stopping": len(deps)})
	return nil
}

// refuseIfUsed blocks deleting a model (used by apps or agents) or an MCP
// gateway (used by agents) that something in the environment still uses.
func (a *API) refuseIfUsed(ctx context.Context, envID, kind, name string) error {
	q := `
		SELECT s.name FROM services s
		JOIN LATERAL (SELECT spec FROM releases WHERE service_id = s.id ORDER BY version DESC LIMIT 1) rel ON true
		WHERE s.environment_id = $1 AND s.deleted_at IS NULL AND (
		  (s.kind = 'app' AND rel.spec->'models' ? $2) OR (s.kind = 'agent' AND rel.spec->>'model' = $2))`
	if kind == "mcp" {
		q = `
		SELECT s.name FROM services s
		JOIN LATERAL (SELECT spec FROM releases WHERE service_id = s.id ORDER BY version DESC LIMIT 1) rel ON true
		WHERE s.environment_id = $1 AND s.deleted_at IS NULL AND s.kind = 'agent' AND rel.spec->>'mcp' = $2`
	}
	rows, err := a.DB.Query(ctx, q, envID, name)
	if err != nil {
		return err
	}
	users, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	if len(users) == 0 {
		return nil
	}
	what := map[string]string{"model": "model", "mcp": "MCP gateway"}[kind]
	return &httpError{Status: 409, Message: what + " is used by " + strings.Join(users, ", ") + "; point them elsewhere or delete them first",
		Details: map[string]any{"code": kind + "_in_use", "services": users}}
}

// ---------- model cache ----------

func (a *API) purgeCache(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Repo   string `json:"repo"`
		Commit string `json:"commit"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if in.Repo == "" || in.Commit == "" {
		return errf(400, "repo and commit are required")
	}
	ctx := r.Context()
	var serverID, name string
	if err := a.DB.QueryRow(ctx, `SELECT id, name FROM servers WHERE id::text = $1`, r.PathValue("id")).Scan(&serverID, &name); err != nil {
		return err
	}
	payload, _ := json.Marshal(in)
	jobID, err := jobs.EnqueuePayload(ctx, a.DB, serverID, jobs.KindPurgeCache, "", payload)
	if err != nil {
		return err
	}
	a.audit(ctx, "cache.purge", name, map[string]string{"repo": in.Repo, "commit": in.Commit, "job_id": jobID})
	writeJSON(w, 202, map[string]string{"job_id": jobID})
	return nil
}

func (a *API) getJob(w http.ResponseWriter, r *http.Request) error {
	var out struct {
		ID        string    `json:"id"`
		Kind      string    `json:"kind"`
		Status    string    `json:"status"`
		LastError string    `json:"last_error"`
		UpdatedAt time.Time `json:"updated_at"`
	}
	err := a.DB.QueryRow(r.Context(), `SELECT id, kind, status, last_error, updated_at FROM jobs WHERE id::text = $1`, r.PathValue("id")).
		Scan(&out.ID, &out.Kind, &out.Status, &out.LastError, &out.UpdatedAt)
	if err != nil {
		return err
	}
	writeJSON(w, 200, out)
	return nil
}

// modelSource describes where a model service's weights (or API) come from.
func modelSource(driver string, raw []byte) (source, label, provider string) {
	if driver == DriverExternal {
		var e spec.External
		json.Unmarshal(raw, &e) //nolint:errcheck
		label = e.Model
		if p, ok := spec.Providers[e.Provider]; ok {
			label = p.Label + " · " + e.Model
		}
		return "external", label, e.Provider
	}
	var v spec.VLLM
	json.Unmarshal(raw, &v) //nolint:errcheck
	if v.Source == "" {
		v.Source = spec.SourceHuggingFace
	}
	return v.Source, v.Describe(), ""
}
