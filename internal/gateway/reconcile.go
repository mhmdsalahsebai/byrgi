package gateway

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"byrgi/internal/secrets"
	"byrgi/internal/spec"
)

// ModelName is the public name clients use for a model service:
// <project>/<service> in production, <project>/<env>/<service> otherwise.
func ModelName(project, env, service string) string {
	if env == "" || env == "production" {
		return project + "/" + service
	}
	return project + "/" + env + "/" + service
}

// Reconciler makes LiteLLM match the database: every running model service
// is registered (and nothing else Byrgi created), and every active API key
// may call exactly its project's models. It also finishes service deletes.
// It is level-triggered, so a missed event or a LiteLLM restart heals on the
// next pass.
type Reconciler struct {
	DB     *pgxpool.Pool
	Box    *secrets.Box
	Client *Client // nil when the gateway is not configured
	Log    *slog.Logger

	kick chan struct{}
}

func NewReconciler(db *pgxpool.Pool, box *secrets.Box, c *Client, log *slog.Logger) *Reconciler {
	return &Reconciler{DB: db, Box: box, Client: c, Log: log, kick: make(chan struct{}, 1)}
}

// Kick asks for a pass soon (after a deployment changed state, a key was
// created, ...). It never blocks.
func (r *Reconciler) Kick() {
	if r == nil {
		return
	}
	select {
	case r.kick <- struct{}{}:
	default:
	}
}

func (r *Reconciler) Run(ctx context.Context) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		if err := r.Sync(ctx); err != nil && ctx.Err() == nil {
			r.Log.Warn("gateway sync", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		case <-r.kick:
			// Coalesce bursts of status updates into one pass.
			select {
			case <-ctx.Done():
				return
			case <-time.After(500 * time.Millisecond):
			}
		}
	}
}

// Sync runs one reconcile pass.
func (r *Reconciler) Sync(ctx context.Context) error {
	var errs []error
	if r.Client != nil {
		registered, err := r.syncModels(ctx)
		if err != nil {
			errs = append(errs, err)
		} else if err := r.syncKeys(ctx, registered); err != nil {
			errs = append(errs, err)
		}
	}
	if err := r.reapDeleted(ctx); err != nil {
		errs = append(errs, err)
	}
	return errors.Join(errs...)
}

type desiredModel struct {
	Model
	ServiceID, Project, EnvID string
	Unreachable               string // why the gateway cannot reach it
}

func (r *Reconciler) desiredModels(ctx context.Context) ([]desiredModel, error) {
	rows, err := r.DB.Query(ctx, `
		SELECT s.id, p.slug, e.name, s.name, s.environment_id, rel.spec, d.id,
		       COALESCE(srv.capabilities->>'gateway_container', '')
		FROM services s
		JOIN environments e ON e.id = s.environment_id
		JOIN projects p ON p.id = e.project_id
		JOIN LATERAL (
			SELECT d.id, d.release_id, d.server_id FROM deployments d
			WHERE d.service_id = s.id AND d.phase = 'running'
			ORDER BY d.created_at DESC LIMIT 1) d ON true
		JOIN releases rel ON rel.id = d.release_id
		JOIN servers srv ON srv.id = d.server_id
		WHERE s.kind = 'model' AND s.deleted_at IS NULL`)
	if err != nil {
		return nil, err
	}
	type row struct {
		id, project, env, name, envID string
		spec                          []byte
		deployID, gatewayCtr          string
	}
	var rs []row
	for rows.Next() {
		var x row
		if err := rows.Scan(&x.id, &x.project, &x.env, &x.name, &x.envID, &x.spec, &x.deployID, &x.gatewayCtr); err != nil {
			rows.Close()
			return nil, err
		}
		rs = append(rs, x)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	out := make([]desiredModel, 0, len(rs))
	ext, err := r.desiredExternal(ctx)
	if err != nil {
		return nil, err
	}
	out = append(out, ext...)
	for _, x := range rs {
		var v spec.VLLM
		if err := json.Unmarshal(x.spec, &v); err != nil {
			return nil, err
		}
		d := desiredModel{ServiceID: x.id, Project: x.project}
		d.ID = x.id
		d.EnvID = x.envID
		d.Name = ModelName(x.project, x.env, x.name)
		d.Served = v.ServedModelName
		switch {
		case v.Domain != "":
			d.APIBase = "https://" + v.Domain + "/v1"
		case x.gatewayCtr != "":
			// Same Docker host: the gateway sits on the project network.
			d.APIBase = fmt.Sprintf("http://%s:8000/v1", localContainerName(x.project, x.env, x.name, x.deployID))
		default:
			d.Unreachable = "the model has no public domain, so the gateway cannot reach it; set a domain and redeploy, " +
				"or run the node agent with --gateway-container on the control plane host"
			out = append(out, d)
			continue
		}
		key, err := r.secret(ctx, x.envID, v.APIKeySecret)
		if err != nil {
			d.Unreachable = err.Error()
			out = append(out, d)
			continue
		}
		d.APIKey = key
		d.Timeout = spec.EffectiveRequestTimeout(v.RequestTimeout)
		d.Hash = hashStrings(d.Name, d.APIBase, d.Served, d.APIKey, strconv.Itoa(d.Timeout))
		out = append(out, d)
	}
	return out, nil
}

// desiredExternal returns hosted models: no deployment, just the latest spec.
func (r *Reconciler) desiredExternal(ctx context.Context) ([]desiredModel, error) {
	rows, err := r.DB.Query(ctx, `
		SELECT s.id, p.slug, e.name, s.name, s.environment_id,
		       (SELECT spec FROM releases WHERE service_id = s.id ORDER BY version DESC LIMIT 1)
		FROM services s
		JOIN environments e ON e.id = s.environment_id
		JOIN projects p ON p.id = e.project_id
		WHERE s.driver = 'model.external' AND s.deleted_at IS NULL`)
	if err != nil {
		return nil, err
	}
	type row struct {
		id, project, env, name, envID string
		spec                          []byte
	}
	var rs []row
	for rows.Next() {
		var x row
		if err := rows.Scan(&x.id, &x.project, &x.env, &x.name, &x.envID, &x.spec); err != nil {
			rows.Close()
			return nil, err
		}
		rs = append(rs, x)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]desiredModel, 0, len(rs))
	for _, x := range rs {
		var e spec.External
		if err := json.Unmarshal(x.spec, &e); err != nil {
			return nil, err
		}
		d := desiredModel{ServiceID: x.id, Project: x.project, EnvID: x.envID}
		d.ID = x.id
		d.Name = ModelName(x.project, x.env, x.name)
		d.Served = e.Model
		d.Upstream = e.LiteLLMModel()
		d.APIBase = e.APIBase
		if e.KeySecret != "" {
			key, err := r.secret(ctx, x.envID, e.KeySecret)
			if err != nil {
				d.Unreachable = err.Error()
				out = append(out, d)
				continue
			}
			d.APIKey = key
		}
		d.Timeout = spec.EffectiveRequestTimeout(e.RequestTimeout)
		d.Hash = hashStrings(d.Name, d.Upstream, d.APIBase, d.APIKey, strconv.Itoa(d.Timeout))
		out = append(out, d)
	}
	return out, nil
}

// registeredModel is a model the gateway serves, for computing key scopes.
type registeredModel struct{ Name, EnvID string }

// syncModels registers/removes models and returns registered models per project.
func (r *Reconciler) syncModels(ctx context.Context) (map[string][]registeredModel, error) {
	want, err := r.desiredModels(ctx)
	if err != nil {
		return nil, err
	}
	have, err := r.Client.ListModels(ctx)
	if err != nil {
		return nil, err
	}
	current := map[string]RegisteredModel{}
	for _, m := range have {
		current[m.ID] = m
	}

	registered := map[string][]registeredModel{}
	keep := map[string]bool{}
	for _, d := range want {
		keep[d.ServiceID] = true
		if d.Unreachable != "" {
			if _, ok := current[d.ServiceID]; ok {
				r.Client.DeleteModel(ctx, d.ServiceID) //nolint:errcheck
			}
			r.setStatus(ctx, d.ServiceID, d.Name, "unreachable", d.Unreachable)
			continue
		}
		if c, ok := current[d.ServiceID]; ok && c.Hash == d.Hash {
			registered[d.Project] = append(registered[d.Project], registeredModel{d.Name, d.EnvID})
			r.setStatus(ctx, d.ServiceID, d.Name, "registered", "")
			continue
		} else if ok {
			// Config changed (new domain, key, ...): replace it.
			if err := r.Client.DeleteModel(ctx, d.ServiceID); err != nil {
				r.setStatus(ctx, d.ServiceID, d.Name, "error", err.Error())
				continue
			}
		}
		if err := r.Client.AddModel(ctx, d.Model); err != nil {
			r.setStatus(ctx, d.ServiceID, d.Name, "error", err.Error())
			continue
		}
		r.Log.Info("gateway: model registered", "model", d.Name, "upstream", d.APIBase)
		registered[d.Project] = append(registered[d.Project], registeredModel{d.Name, d.EnvID})
		r.setStatus(ctx, d.ServiceID, d.Name, "registered", "")
	}

	// Anything Byrgi registered that is no longer running goes away.
	for id, m := range current {
		if keep[id] {
			continue
		}
		if err := r.Client.DeleteModel(ctx, id); err != nil {
			r.Log.Warn("gateway: remove model", "model", m.Name, "err", err)
			continue
		}
		r.Log.Info("gateway: model removed", "model", m.Name)
	}
	ids := make([]string, 0, len(keep))
	for id := range keep {
		ids = append(ids, id)
	}
	if _, err := r.DB.Exec(ctx, `DELETE FROM gateway_models WHERE NOT (service_id::text = ANY($1))`, ids); err != nil {
		return nil, err
	}
	return registered, nil
}

func (r *Reconciler) setStatus(ctx context.Context, serviceID, name, status, msg string) {
	_, err := r.DB.Exec(ctx, `
		INSERT INTO gateway_models (service_id, model_name, status, error) VALUES ($1, $2, $3, $4)
		ON CONFLICT (service_id) DO UPDATE SET model_name = EXCLUDED.model_name, status = EXCLUDED.status,
		  error = EXCLUDED.error, updated_at = now()
		WHERE gateway_models.status <> EXCLUDED.status OR gateway_models.error <> EXCLUDED.error
		   OR gateway_models.model_name <> EXCLUDED.model_name`, serviceID, name, status, truncate(msg, 1000))
	if err != nil {
		r.Log.Error("gateway status", "err", err)
	}
}

// KeyScope narrows a key to one environment (EnvID, empty = all) and to some
// public model names (empty = all in scope).
type KeyScope struct {
	EnvID  string
	Models []string
}

// filter returns the sorted names a key with this scope may call.
func (sc KeyScope) filter(ms []registeredModel) []string {
	allowed := map[string]bool{}
	for _, m := range sc.Models {
		allowed[m] = true
	}
	out := []string{}
	for _, m := range ms {
		if (sc.EnvID == "" || m.EnvID == sc.EnvID) && (len(allowed) == 0 || allowed[m.Name]) {
			out = append(out, m.Name)
		}
	}
	sort.Strings(out)
	return out
}

// syncKeys gives every active key exactly the registered models in its scope.
func (r *Reconciler) syncKeys(ctx context.Context, registered map[string][]registeredModel) error {
	rows, err := r.DB.Query(ctx, `
		SELECT k.id, k.token_hash, p.slug, k.models_synced, COALESCE(k.environment_id::text, ''), k.models
		FROM api_keys k JOIN projects p ON p.id = k.project_id
		WHERE k.revoked_at IS NULL AND (k.expires_at IS NULL OR k.expires_at > now())`)
	if err != nil {
		return err
	}
	type key struct {
		id, hash, project, synced string
		scope                     KeyScope
	}
	var ks []key
	for rows.Next() {
		var k key
		if err := rows.Scan(&k.id, &k.hash, &k.project, &k.synced, &k.scope.EnvID, &k.scope.Models); err != nil {
			rows.Close()
			return err
		}
		ks = append(ks, k)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	var errs []error
	for _, k := range ks {
		models := k.scope.filter(registered[k.project])
		h := hashStrings(models...)
		if h == k.synced {
			continue
		}
		if err := r.Client.UpdateKeyModels(ctx, k.hash, models); err != nil {
			errs = append(errs, fmt.Errorf("key %s: %w", k.id, err))
			continue
		}
		if _, err := r.DB.Exec(ctx, `UPDATE api_keys SET models_synced = $2 WHERE id = $1`, k.id, h); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// ProjectModels returns the registered model names a new key with this scope
// may call, and their hash (same as syncKeys computes, so no resync is needed).
func ProjectModels(ctx context.Context, db *pgxpool.Pool, projectSlug string, scope KeyScope) ([]string, string, error) {
	rows, err := db.Query(ctx, `
		SELECT g.model_name, s.environment_id::text FROM gateway_models g
		JOIN services s ON s.id = g.service_id
		JOIN environments e ON e.id = s.environment_id
		JOIN projects p ON p.id = e.project_id
		WHERE p.slug = $1 AND g.status = 'registered' AND s.deleted_at IS NULL`, projectSlug)
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()
	var ms []registeredModel
	for rows.Next() {
		var m registeredModel
		if err := rows.Scan(&m.Name, &m.EnvID); err != nil {
			return nil, "", err
		}
		ms = append(ms, m)
	}
	names := scope.filter(ms)
	return names, hashStrings(names...), rows.Err()
}

// reapDeleted removes services marked deleted once nothing runs on the node,
// together with their generated key secret.
func (r *Reconciler) reapDeleted(ctx context.Context) error {
	rows, err := r.DB.Query(ctx, `
		SELECT s.id, s.environment_id, s.kind,
		       COALESCE((SELECT spec->>'api_key_secret' FROM releases WHERE service_id = s.id ORDER BY version DESC LIMIT 1), '')
		FROM services s
		WHERE s.deleted_at IS NOT NULL
		  AND NOT EXISTS (SELECT 1 FROM deployments d WHERE d.service_id = s.id AND d.phase NOT IN ('stopped','failed'))
		  AND NOT EXISTS (SELECT 1 FROM jobs j JOIN deployments d ON d.id = j.deployment_id
		                  WHERE d.service_id = s.id AND j.status IN ('queued','sent'))`)
	if err != nil {
		return err
	}
	type svc struct{ id, envID, kind, keySecret string }
	var ss []svc
	for rows.Next() {
		var s svc
		if err := rows.Scan(&s.id, &s.envID, &s.kind, &s.keySecret); err != nil {
			rows.Close()
			return err
		}
		ss = append(ss, s)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, s := range ss {
		tx, err := r.DB.Begin(ctx)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM services WHERE id = $1`, s.id); err != nil {
			tx.Rollback(ctx) //nolint:errcheck
			return err
		}
		if s.kind != "app" && s.keySecret != "" { // generated key of a model, MCP gateway or agent
			if _, err := tx.Exec(ctx, `DELETE FROM secrets WHERE environment_id = $1 AND name = $2`, s.envID, s.keySecret); err != nil {
				tx.Rollback(ctx) //nolint:errcheck
				return err
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		r.Log.Info("service deleted", "service_id", s.id)
	}
	return nil
}

func (r *Reconciler) secret(ctx context.Context, envID, name string) (string, error) {
	var ct []byte
	if err := r.DB.QueryRow(ctx, `SELECT ciphertext FROM secrets WHERE environment_id = $1 AND name = $2`, envID, name).Scan(&ct); err != nil {
		return "", fmt.Errorf("secret %s is not set", name)
	}
	pt, err := r.Box.Open(ct, []byte(envID+"/"+name))
	if err != nil {
		return "", fmt.Errorf("decrypt secret %s: %w", name, err)
	}
	return string(pt), nil
}

func hashStrings(parts ...string) string {
	h := sha256.Sum256([]byte(strings.Join(parts, "\x00")))
	return hex.EncodeToString(h[:16])
}

// localContainerName mirrors drivers.ContainerName for a deployment.
func localContainerName(project, env, service, deploymentID string) string {
	if len(deploymentID) > 8 {
		deploymentID = deploymentID[:8]
	}
	return fmt.Sprintf("byrgi-%s-%s-%s-%s", project, env, service, deploymentID)
}
