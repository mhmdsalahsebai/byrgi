package api

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"byrgi/internal/spec"
)

type project struct {
	ID           string    `json:"id"`
	Slug         string    `json:"slug"`
	Name         string    `json:"name"`
	Environments []string  `json:"environments"`
	CreatedAt    time.Time `json:"created_at"`
}

func (a *API) listProjects(w http.ResponseWriter, r *http.Request) error {
	rows, err := a.DB.Query(r.Context(), `
		SELECT p.id, p.slug, p.name, p.created_at, COALESCE(array_agg(e.name ORDER BY e.name) FILTER (WHERE e.name IS NOT NULL), '{}')
		FROM projects p LEFT JOIN environments e ON e.project_id = p.id
		GROUP BY p.id ORDER BY p.created_at`)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []project{}
	for rows.Next() {
		var p project
		if err := rows.Scan(&p.ID, &p.Slug, &p.Name, &p.CreatedAt, &p.Environments); err != nil {
			return err
		}
		out = append(out, p)
	}
	writeJSON(w, 200, out)
	return rows.Err()
}

func (a *API) createProject(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Slug string `json:"slug"`
		Name string `json:"name"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if !spec.ValidName(in.Slug) {
		return errf(400, "slug must be lowercase letters, digits and dashes (max 39)")
	}
	if in.Name == "" {
		in.Name = in.Slug
	}
	tx, err := a.DB.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck
	var p project
	if err := tx.QueryRow(r.Context(), `INSERT INTO projects (slug, name) VALUES ($1, $2) RETURNING id, slug, name, created_at`,
		in.Slug, in.Name).Scan(&p.ID, &p.Slug, &p.Name, &p.CreatedAt); err != nil {
		return err
	}
	if _, err := tx.Exec(r.Context(), `INSERT INTO environments (project_id, name) VALUES ($1, 'production')`, p.ID); err != nil {
		return err
	}
	if err := tx.Commit(r.Context()); err != nil {
		return err
	}
	p.Environments = []string{"production"}
	a.audit(r.Context(), "project.create", p.Slug, nil)
	writeJSON(w, 201, p)
	return nil
}

// envID resolves project slug + environment name (default "production").
func (a *API) envID(r *http.Request, slug, env string) (string, error) {
	if env == "" {
		env = "production"
	}
	var id string
	err := a.DB.QueryRow(r.Context(), `
		SELECT e.id FROM environments e JOIN projects p ON p.id = e.project_id
		WHERE p.slug = $1 AND e.name = $2`, slug, env).Scan(&id)
	if err != nil {
		return "", errf(404, "project %q / environment %q not found", slug, env)
	}
	return id, nil
}

// ---------- secrets (values are write-only through the API) ----------

func (a *API) listSecrets(w http.ResponseWriter, r *http.Request) error {
	envID, err := a.envID(r, r.PathValue("slug"), r.URL.Query().Get("env"))
	if err != nil {
		return err
	}
	rows, err := a.DB.Query(r.Context(), `SELECT name, updated_at FROM secrets WHERE environment_id = $1 ORDER BY name`, envID)
	if err != nil {
		return err
	}
	defer rows.Close()
	type item struct {
		Name      string    `json:"name"`
		UpdatedAt time.Time `json:"updated_at"`
	}
	out := []item{}
	for rows.Next() {
		var it item
		if err := rows.Scan(&it.Name, &it.UpdatedAt); err != nil {
			return err
		}
		out = append(out, it)
	}
	writeJSON(w, 200, out)
	return rows.Err()
}

func (a *API) putSecret(w http.ResponseWriter, r *http.Request) error {
	envID, err := a.envID(r, r.PathValue("slug"), r.URL.Query().Get("env"))
	if err != nil {
		return err
	}
	var in struct {
		Value string `json:"value"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	name := r.PathValue("name")
	if err := a.setSecret(r, envID, name, in.Value); err != nil {
		return err
	}
	a.audit(r.Context(), "secret.set", r.PathValue("slug")+"/"+name, nil)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (a *API) setSecret(r *http.Request, envID, name, value string) error {
	return a.setSecretIn(r.Context(), a.DB, envID, name, value)
}

type execer interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// setSecretIn writes a secret through db (the pool or a transaction).
func (a *API) setSecretIn(ctx context.Context, db execer, envID, name, value string) error {
	ct, err := a.Box.Seal([]byte(value), []byte(envID+"/"+name))
	if err != nil {
		return err
	}
	_, err = db.Exec(ctx, `
		INSERT INTO secrets (environment_id, name, ciphertext) VALUES ($1, $2, $3)
		ON CONFLICT (environment_id, name) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, updated_at = now()`,
		envID, name, ct)
	return err
}

func (a *API) deleteSecret(w http.ResponseWriter, r *http.Request) error {
	envID, err := a.envID(r, r.PathValue("slug"), r.URL.Query().Get("env"))
	if err != nil {
		return err
	}
	tag, err := a.DB.Exec(r.Context(), `DELETE FROM secrets WHERE environment_id = $1 AND name = $2`, envID, r.PathValue("name"))
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return errf(404, "secret not found")
	}
	a.audit(r.Context(), "secret.delete", r.PathValue("slug")+"/"+r.PathValue("name"), nil)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (a *API) listAudit(w http.ResponseWriter, r *http.Request) error {
	q := r.URL.Query()
	limit := 200
	if n, err := strconv.Atoi(q.Get("limit")); err == nil && n > 0 && n <= 1000 {
		limit = n
	}
	// project matches tool calls (details.project) and admin actions on the project's resources.
	rows, err := a.DB.Query(r.Context(), `
		SELECT id, actor, action, target, details, created_at FROM audit_log
		WHERE ($1 = '' OR action = $1 OR ($1 LIKE '%.' AND action LIKE $1 || '%'))
		  AND ($2 = '' OR details->>'project' = $2 OR target = $2 OR target LIKE $2 || '/%')
		ORDER BY id DESC LIMIT $3`, q.Get("action"), q.Get("project"), limit)
	if err != nil {
		return err
	}
	defer rows.Close()
	type entry struct {
		ID        int64          `json:"id"`
		Actor     string         `json:"actor"`
		Action    string         `json:"action"`
		Target    string         `json:"target"`
		Details   map[string]any `json:"details"`
		CreatedAt time.Time      `json:"created_at"`
	}
	out := []entry{}
	for rows.Next() {
		var e entry
		if err := rows.Scan(&e.ID, &e.Actor, &e.Action, &e.Target, &e.Details, &e.CreatedAt); err != nil {
			return err
		}
		out = append(out, e)
	}
	writeJSON(w, 200, out)
	return rows.Err()
}
