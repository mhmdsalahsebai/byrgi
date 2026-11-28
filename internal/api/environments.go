package api

import (
	"net/http"
	"regexp"
	"time"
)

// Environment names match the environments table check.
var envNameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,20}$`)

type environment struct {
	Name      string    `json:"name"`
	Services  int       `json:"services"`
	Secrets   int       `json:"secrets"`
	APIKeys   int       `json:"api_keys"` // active keys scoped to this environment
	CreatedAt time.Time `json:"created_at"`
}

func (a *API) projectID(r *http.Request, slug string) (string, error) {
	var id string
	if err := a.DB.QueryRow(r.Context(), `SELECT id FROM projects WHERE slug = $1`, slug).Scan(&id); err != nil {
		return "", errf(404, "project %q not found", slug)
	}
	return id, nil
}

func (a *API) listEnvironments(w http.ResponseWriter, r *http.Request) error {
	pid, err := a.projectID(r, r.PathValue("slug"))
	if err != nil {
		return err
	}
	rows, err := a.DB.Query(r.Context(), `
		SELECT e.name, e.created_at,
		       (SELECT count(*) FROM services s WHERE s.environment_id = e.id AND s.deleted_at IS NULL),
		       (SELECT count(*) FROM secrets x WHERE x.environment_id = e.id),
		       (SELECT count(*) FROM api_keys k WHERE k.environment_id = e.id AND k.revoked_at IS NULL)
		FROM environments e WHERE e.project_id = $1
		ORDER BY e.name <> 'production', e.created_at`, pid)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []environment{}
	for rows.Next() {
		var e environment
		if err := rows.Scan(&e.Name, &e.CreatedAt, &e.Services, &e.Secrets, &e.APIKeys); err != nil {
			return err
		}
		out = append(out, e)
	}
	writeJSON(w, 200, out)
	return rows.Err()
}

// createEnvironment adds an environment, optionally copying another
// environment's secrets (re-encrypted, since ciphertexts are bound to it).
func (a *API) createEnvironment(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name            string `json:"name"`
		CopySecretsFrom string `json:"copy_secrets_from,omitempty"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if !envNameRe.MatchString(in.Name) {
		return errf(400, "environment name must be lowercase letters, digits and dashes (max 21)")
	}
	ctx := r.Context()
	slug := r.PathValue("slug")
	pid, err := a.projectID(r, slug)
	if err != nil {
		return err
	}
	var fromID string
	if in.CopySecretsFrom != "" {
		if fromID, err = a.envID(r, slug, in.CopySecretsFrom); err != nil {
			return err
		}
	}
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	var id string
	if err := tx.QueryRow(ctx, `INSERT INTO environments (project_id, name) VALUES ($1, $2) RETURNING id`, pid, in.Name).Scan(&id); err != nil {
		return err
	}
	copied := 0
	if fromID != "" {
		rows, err := tx.Query(ctx, `SELECT name, ciphertext FROM secrets WHERE environment_id = $1`, fromID)
		if err != nil {
			return err
		}
		type sec struct {
			name string
			ct   []byte
		}
		var secs []sec
		for rows.Next() {
			var s sec
			if err := rows.Scan(&s.name, &s.ct); err != nil {
				rows.Close()
				return err
			}
			secs = append(secs, s)
		}
		rows.Close()
		for _, s := range secs {
			plain, err := a.Box.Open(s.ct, []byte(fromID+"/"+s.name))
			if err != nil {
				return errf(500, "decrypt secret %s: %v", s.name, err)
			}
			if err := a.setSecretIn(ctx, tx, id, s.name, string(plain)); err != nil {
				return err
			}
			copied++
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	a.audit(ctx, "environment.create", slug+"/"+in.Name, map[string]any{"copied_secrets_from": in.CopySecretsFrom, "secrets": copied})
	writeJSON(w, 201, map[string]any{"name": in.Name, "secrets_copied": copied})
	return nil
}

// deleteEnvironment removes an empty environment: no services (including
// ones still being deleted) and no active keys scoped to it. Its secrets go
// with it. The last environment of a project cannot be removed.
func (a *API) deleteEnvironment(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	slug, name := r.PathValue("slug"), r.PathValue("env")
	envID, err := a.envID(r, slug, name)
	if err != nil {
		return err
	}
	var services, keys, envs int
	if err := a.DB.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM services WHERE environment_id = $1),
		       (SELECT count(*) FROM api_keys WHERE environment_id = $1 AND revoked_at IS NULL),
		       (SELECT count(*) FROM environments WHERE project_id = (SELECT project_id FROM environments WHERE id = $1))`,
		envID).Scan(&services, &keys, &envs); err != nil {
		return err
	}
	switch {
	case envs <= 1:
		return &httpError{Status: 409, Message: "a project needs at least one environment", Details: map[string]any{"code": "last_environment"}}
	case services > 0:
		return &httpError{Status: 409, Message: "delete the environment's services first (and wait until they are gone)",
			Details: map[string]any{"code": "environment_not_empty", "services": services}}
	case keys > 0:
		return &httpError{Status: 409, Message: "revoke the API keys scoped to this environment first",
			Details: map[string]any{"code": "environment_has_keys", "api_keys": keys}}
	}
	if _, err := a.DB.Exec(ctx, `DELETE FROM environments WHERE id = $1`, envID); err != nil {
		return err
	}
	a.audit(ctx, "environment.delete", slug+"/"+name, nil)
	w.WriteHeader(http.StatusNoContent)
	return nil
}
