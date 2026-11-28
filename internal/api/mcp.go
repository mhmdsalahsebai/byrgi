package api

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"

	"byrgi/internal/mcp"
	"byrgi/internal/spec"
)

// ---------- catalog ----------

type catalogItem struct {
	*mcp.Server
	Tools     []string `json:"tools,omitempty"` // hidden in listings
	ToolCount int      `json:"tool_count"`
}

func (a *API) catalog() (*mcp.Catalog, error) {
	if a.Catalog == nil {
		return nil, errf(http.StatusServiceUnavailable, "the MCP catalog is disabled on this server")
	}
	return a.Catalog, nil
}

func (a *API) listCatalog(w http.ResponseWriter, r *http.Request) error {
	c, err := a.catalog()
	if err != nil {
		return err
	}
	servers, err := c.List(r.Context(), r.URL.Query().Get("q"), r.URL.Query().Get("category"))
	if err != nil {
		return errf(http.StatusBadGateway, "%v", err)
	}
	onlySupported := r.URL.Query().Get("supported") == "true"
	out := []catalogItem{}
	categories := map[string]int{}
	for _, s := range servers {
		if onlySupported && !s.Supported {
			continue
		}
		categories[s.Category]++
		out = append(out, catalogItem{Server: s, ToolCount: len(s.Tools)})
	}
	writeJSON(w, 200, map[string]any{"servers": out, "categories": categories})
	return nil
}

func (a *API) getCatalogServer(w http.ResponseWriter, r *http.Request) error {
	c, err := a.catalog()
	if err != nil {
		return err
	}
	s, err := c.Get(r.Context(), r.PathValue("name"))
	if err != nil {
		return errf(http.StatusBadGateway, "%v", err)
	}
	if s == nil {
		return errf(404, "MCP server %q is not in the catalog", r.PathValue("name"))
	}
	writeJSON(w, 200, catalogItem{Server: s, Tools: s.Tools, ToolCount: len(s.Tools)})
	return nil
}

// ---------- spec checks ----------

// prepareMCP checks the allowlist against the catalog and the project's secrets.
func (a *API) prepareMCP(ctx context.Context, envID string, g *spec.MCPGateway) ([]byte, error) {
	if err := g.Validate(); err != nil {
		return nil, errf(400, "%v", err)
	}
	var errs []error
	for _, srv := range g.Servers {
		if a.Catalog == nil {
			errs = append(errs, errors.New("the MCP catalog is disabled, so servers cannot be checked"))
			break
		}
		entry, err := a.Catalog.Get(ctx, srv.Name)
		if err != nil {
			return nil, errf(http.StatusBadGateway, "%v", err)
		}
		if entry == nil {
			errs = append(errs, fmt.Errorf("MCP server %q is not in the catalog", srv.Name))
			continue
		}
		if err := mcp.Check(entry, srv.Tools, srv.Secrets, srv.Config); err != nil {
			errs = append(errs, err)
		}
		for _, secretName := range srv.Secrets {
			var ok bool
			if err := a.DB.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM secrets WHERE environment_id = $1 AND name = $2)`, envID, secretName).Scan(&ok); err != nil {
				return nil, err
			}
			if !ok {
				errs = append(errs, fmt.Errorf("project secret %s is not set", secretName))
			}
		}
	}
	if err := errors.Join(errs...); err != nil {
		return nil, errf(400, "%v", err)
	}
	return json.Marshal(g)
}

// prepareAgent checks that the agent's model and MCP gateway exist in the
// environment and run on the same server (project networks are per node).
func (a *API) prepareAgent(ctx context.Context, envID, serverID string, ag *spec.Agent) ([]byte, error) {
	if err := ag.Validate(); err != nil {
		return nil, errf(400, "%v", err)
	}
	check := func(kind, name string) error {
		var server, driver string
		err := a.DB.QueryRow(ctx, `SELECT COALESCE(server_id::text, ''), driver FROM services WHERE environment_id = $1 AND name = $2 AND kind = $3 AND deleted_at IS NULL`,
			envID, name, kind).Scan(&server, &driver)
		if errors.Is(err, pgx.ErrNoRows) {
			what := map[string]string{"model": "model service", "mcp": "MCP gateway"}[kind]
			return errf(400, "%s %q not found in this environment", what, name)
		} else if err != nil {
			return err
		}
		if driver == DriverExternal {
			return errf(400, "%q is a hosted model; agents can only use models served by vLLM on the same server for now", name)
		}
		if server != serverID {
			return errf(400, "%q runs on another server; agents must run on the same server as their model and MCP gateway", name)
		}
		return nil
	}
	if err := check("model", ag.Model); err != nil {
		return nil, err
	}
	if ag.MCP != "" {
		if err := check("mcp", ag.MCP); err != nil {
			return nil, err
		}
	}
	return json.Marshal(ag)
}

// ---------- allowlist ----------

// gatewayService loads an MCP gateway service and its latest spec. name is
// qualified (<project>/<env>/<service>) for audit targets.
func (a *API) gatewayService(ctx context.Context, id string) (envID, serverID, name string, g *spec.MCPGateway, err error) {
	var raw []byte
	err = a.DB.QueryRow(ctx, `
		SELECT s.environment_id, COALESCE(s.server_id::text, ''), p.slug || '/' || e.name || '/' || s.name,
		       (SELECT spec FROM releases WHERE service_id = s.id ORDER BY version DESC LIMIT 1)
		FROM services s JOIN environments e ON e.id = s.environment_id JOIN projects p ON p.id = e.project_id
		WHERE s.id::text = $1 AND s.kind = 'mcp' AND s.deleted_at IS NULL`, id).Scan(&envID, &serverID, &name, &raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", "", nil, errf(404, "MCP gateway service not found")
	} else if err != nil {
		return
	}
	g = &spec.MCPGateway{}
	err = json.Unmarshal(raw, g)
	g.ApplyDefaults()
	return
}

// putMCPServer allows a catalog server (or changes its tools, secrets or
// settings) and deploys the gateway with the new allowlist.
func (a *API) putMCPServer(w http.ResponseWriter, r *http.Request) error {
	var in struct {
		Tools   []string          `json:"tools,omitempty"`
		Secrets map[string]string `json:"secrets,omitempty"`
		Config  map[string]string `json:"config,omitempty"`
	}
	if err := readJSON(r, &in); err != nil {
		return err
	}
	ctx := r.Context()
	envID, serverID, name, g, err := a.gatewayService(ctx, r.PathValue("id"))
	if err != nil {
		return err
	}
	sort.Strings(in.Tools)
	entry := spec.MCPServer{Name: r.PathValue("name"), Tools: in.Tools, Secrets: in.Secrets, Config: in.Config}
	action := "mcp.server.allow"
	if cur := g.Server(entry.Name); cur != nil {
		*cur, action = entry, "mcp.server.update"
	} else {
		g.Servers = append(g.Servers, entry)
	}
	raw, err := a.prepareMCP(ctx, envID, g)
	if err != nil {
		return err
	}
	deploymentID, err := a.releaseSpec(ctx, r.PathValue("id"), serverID, raw)
	if err != nil {
		return err
	}
	tools := "all"
	if len(in.Tools) > 0 {
		tools = strings.Join(in.Tools, ",")
	}
	a.audit(ctx, action, name+"/"+entry.Name, map[string]any{"tools": tools, "deployment_id": deploymentID, "secrets": keys(in.Secrets)})
	writeJSON(w, 201, map[string]string{"deployment_id": deploymentID})
	return nil
}

func (a *API) deleteMCPServer(w http.ResponseWriter, r *http.Request) error {
	ctx := r.Context()
	envID, serverID, name, g, err := a.gatewayService(ctx, r.PathValue("id"))
	if err != nil {
		return err
	}
	kept := []spec.MCPServer{}
	for _, s := range g.Servers {
		if s.Name != r.PathValue("name") {
			kept = append(kept, s)
		}
	}
	if len(kept) == len(g.Servers) {
		return errf(404, "MCP server %q is not allowed in this gateway", r.PathValue("name"))
	}
	g.Servers = kept
	raw, err := a.prepareMCP(ctx, envID, g)
	if err != nil {
		return err
	}
	deploymentID, err := a.releaseSpec(ctx, r.PathValue("id"), serverID, raw)
	if err != nil {
		return err
	}
	a.audit(ctx, "mcp.server.remove", name+"/"+r.PathValue("name"), map[string]string{"deployment_id": deploymentID})
	writeJSON(w, 201, map[string]string{"deployment_id": deploymentID})
	return nil
}

func (a *API) releaseSpec(ctx context.Context, serviceID, serverID string, raw []byte) (string, error) {
	tx, err := a.DB.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	id, err := a.release(ctx, tx, serviceID, serverID, raw)
	if err != nil {
		return "", err
	}
	return id, tx.Commit(ctx)
}

func keys(m map[string]string) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
