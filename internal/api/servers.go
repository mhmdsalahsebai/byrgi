package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"text/template"
	"time"

	"github.com/jackc/pgx/v5"

	"byrgi/deploy"
	"byrgi/internal/spec"
)

type server struct {
	ID           string          `json:"id"`
	Name         string          `json:"name"`
	Status       string          `json:"status"`
	AgentVersion string          `json:"agent_version"`
	Capabilities json.RawMessage `json:"capabilities"`
	LastSeenAt   *time.Time      `json:"last_seen_at"`
	CreatedAt    time.Time       `json:"created_at"`
}

const serverCols = `id, name, status, agent_version, capabilities, last_seen_at, created_at`

func scanServer(row pgx.Row) (*server, error) {
	var s server
	err := row.Scan(&s.ID, &s.Name, &s.Status, &s.AgentVersion, &s.Capabilities, &s.LastSeenAt, &s.CreatedAt)
	return &s, err
}

func (a *API) listServers(w http.ResponseWriter, r *http.Request) error {
	rows, err := a.DB.Query(r.Context(), `SELECT `+serverCols+` FROM servers ORDER BY created_at`)
	if err != nil {
		return err
	}
	defer rows.Close()
	out := []*server{}
	for rows.Next() {
		s, err := scanServer(rows)
		if err != nil {
			return err
		}
		out = append(out, s)
	}
	writeJSON(w, 200, out)
	return rows.Err()
}

func (a *API) getServer(w http.ResponseWriter, r *http.Request) error {
	s, err := scanServer(a.DB.QueryRow(r.Context(), `SELECT `+serverCols+` FROM servers WHERE id = $1`, r.PathValue("id")))
	if err != nil {
		return err
	}
	writeJSON(w, 200, s)
	return nil
}

// createJoinToken returns a one-time token and the install command for a new server.
func (a *API) createJoinToken(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Name string `json:"name"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	if !spec.ValidName(in.Name) {
		return errf(400, "server name must be lowercase letters, digits and dashes")
	}
	var exists bool
	if err := a.DB.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM servers WHERE name = $1)`, in.Name).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return errf(409, "a server named %q already exists", in.Name)
	}
	token := randomToken("dj_", 24)
	expires := time.Now().Add(24 * time.Hour)
	if _, err := a.DB.Exec(r.Context(), `INSERT INTO join_tokens (token_hash, name, expires_at) VALUES ($1, $2, $3)`,
		sha256Hex(token), in.Name, expires); err != nil {
		return err
	}
	a.audit(r.Context(), "server.join_token", in.Name, nil)
	base := strings.TrimRight(a.Cfg.AgentPublicURL, "/")
	// The CA is fetched without verification, then pinned by hash before
	// anything (including the install script) is trusted.
	hash := a.CA.Fingerprint()
	cmd := fmt.Sprintf("curl -fsSLk %[1]s/agent/v1/ca -o /tmp/byrgi-ca.pem && "+
		"echo \"%[2]s  /tmp/byrgi-ca.pem\" | sha256sum -c - && "+
		"curl -fsSL --cacert /tmp/byrgi-ca.pem %[1]s/agent/v1/install.sh | sudo sh -s -- --url %[1]s --token %[3]s --ca-hash %[4]s",
		base, strings.TrimPrefix(hash, "sha256:"), token, hash)
	writeJSON(w, 201, map[string]any{
		"token": token, "expires_at": expires, "install_command": cmd, "ca_hash": a.CA.Fingerprint(),
	})
	return nil
}

// join exchanges a join token + CSR for a client certificate.
func (a *API) join(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Token string `json:"token"`
		CSR   string `json:"csr"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	tx, err := a.DB.Begin(r.Context())
	if err != nil {
		return err
	}
	defer tx.Rollback(r.Context()) //nolint:errcheck

	var tokenID, name string
	err = tx.QueryRow(r.Context(), `
		SELECT id, name FROM join_tokens
		WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
		FOR UPDATE`, sha256Hex(in.Token)).Scan(&tokenID, &name)
	if errors.Is(err, pgx.ErrNoRows) {
		return errf(401, "join token is invalid, expired or already used")
	}
	if err != nil {
		return err
	}
	var serverID string
	if err := tx.QueryRow(r.Context(), `INSERT INTO servers (name) VALUES ($1) RETURNING id`, name).Scan(&serverID); err != nil {
		return err
	}
	cert, err := a.CA.SignAgentCSR([]byte(in.CSR), serverID)
	if err != nil {
		return errf(400, "invalid CSR: %v", err)
	}
	if _, err := tx.Exec(r.Context(), `UPDATE join_tokens SET used_at = now() WHERE id = $1`, tokenID); err != nil {
		return err
	}
	if err := tx.Commit(r.Context()); err != nil {
		return err
	}
	a.audit(r.Context(), "server.join", name, map[string]string{"server_id": serverID})
	writeJSON(w, 201, map[string]string{"server_id": serverID, "name": name, "cert": string(cert), "ca": string(a.CA.CertPEM)})
	return nil
}

var installTmpl = template.Must(template.New("install").Delims("[[", "]]").Parse(deploy.InstallScript))

func (a *API) installScript(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/x-shellscript")
	installTmpl.Execute(w, map[string]string{"Version": a.Cfg.Version}) //nolint:errcheck
}

var agentFileRe = regexp.MustCompile(`^byrgi-agent-linux-(amd64|arm64)$`)

func (a *API) downloadAgent(w http.ResponseWriter, r *http.Request) {
	file := r.PathValue("file")
	if !agentFileRe.MatchString(file) {
		http.NotFound(w, r)
		return
	}
	p := filepath.Join(a.Cfg.AgentBinDir, file)
	if _, err := os.Stat(p); err != nil {
		http.Error(w, "agent binary not available on this control plane", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	http.ServeFile(w, r, p)
}
