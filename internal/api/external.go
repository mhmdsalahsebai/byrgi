package api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"byrgi/internal/hf"
	"byrgi/internal/spec"
)

// hubClient returns a metadata client for a vLLM model's hub: ModelScope, an
// HF-compatible mirror (endpoint), or Hugging Face.
func (a *API) hubClient(source, endpoint, token string) *hf.Client {
	if source == spec.SourceModelScope {
		return hf.NewModelScopeClient(token)
	}
	c := a.HF(token)
	if endpoint != "" {
		c.Endpoint = strings.TrimRight(endpoint, "/")
	}
	return c
}

func (a *API) requireSecret(ctx context.Context, envID, name string) error {
	var ok bool
	if err := a.DB.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM secrets WHERE environment_id = $1 AND name = $2)`, envID, name).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return errf(400, "secret %s is not set in this environment; add it under Environments & secrets first", name)
	}
	return nil
}

func (a *API) prepareExternal(ctx context.Context, envID string, e *spec.External) ([]byte, error) {
	if e == nil {
		return nil, errf(400, "external spec is required")
	}
	e.APIBase = strings.TrimRight(strings.TrimSpace(e.APIBase), "/")
	e.Model = strings.TrimSpace(e.Model)
	if err := e.Validate(); err != nil {
		return nil, errf(400, "%v", err)
	}
	if e.KeySecret != "" {
		if err := a.requireSecret(ctx, envID, e.KeySecret); err != nil {
			return nil, err
		}
	}
	return json.Marshal(e)
}

// createExternal adds a hosted model. It runs on no server: the gateway
// registers it on its next pass, which is its whole "deployment".
func (a *API) createExternal(w http.ResponseWriter, r *http.Request, envID string, in *serviceIn) error {
	ctx := r.Context()
	raw, err := a.prepareExternal(ctx, envID, in.External)
	if err != nil {
		return err
	}
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var serviceID string
	if err := tx.QueryRow(ctx, `
		INSERT INTO services (environment_id, name, kind, driver) VALUES ($1, $2, 'model', $3) RETURNING id`,
		envID, in.Name, DriverExternal).Scan(&serviceID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO releases (service_id, version, spec) VALUES ($1, 1, $2)`, serviceID, raw); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	a.kick()
	a.audit(ctx, "service.create", in.Project+"/"+in.Name, map[string]string{"driver": DriverExternal,
		"provider": in.External.Provider, "model": in.External.Model})
	writeJSON(w, 201, map[string]any{"service_id": serviceID})
	return nil
}

// releaseExternal stores a new spec (other model, key or base URL); the
// gateway picks it up on its next pass.
func (a *API) releaseExternal(w http.ResponseWriter, r *http.Request, envID, serviceID, name string, e *spec.External) error {
	ctx := r.Context()
	raw, err := a.prepareExternal(ctx, envID, e)
	if err != nil {
		return err
	}
	if _, err := a.DB.Exec(ctx, `
		INSERT INTO releases (service_id, version, spec)
		VALUES ($1, COALESCE((SELECT max(version) FROM releases WHERE service_id = $1), 0) + 1, $2)`, serviceID, raw); err != nil {
		return err
	}
	a.kick()
	a.audit(ctx, "service.release", name, map[string]string{"provider": e.Provider, "model": e.Model})
	writeJSON(w, 201, map[string]string{"service_id": serviceID})
	return nil
}

// listProviders returns the hosted providers for the "add model" form.
func (a *API) listProviders(w http.ResponseWriter, r *http.Request) error {
	writeJSON(w, 200, spec.ProviderList())
	return nil
}
