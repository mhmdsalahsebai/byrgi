// Package mcp reads Docker's MCP catalog: the list of MCP servers the
// gateway can run, with their tools, secrets and settings. Byrgi uses it to
// show the catalog and to validate a project's tool allowlist.
package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// DefaultCatalogURL is the catalog the pinned gateway reads by default, so
// Byrgi and the gateway agree on what each server name means.
const DefaultCatalogURL = "https://desktop.docker.com/mcp/catalog/v3/catalog.json"

type Secret struct {
	Name        string `json:"name"` // e.g. github.personal_access_token
	Env         string `json:"env"`
	Description string `json:"description,omitempty"`
	Example     string `json:"example,omitempty"`
}

// Setting is one non-secret config value a server reads (from its config schema).
type Setting struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Required    bool   `json:"required"` // referenced by the server's env
}

type Server struct {
	Name        string    `json:"name"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Type        string    `json:"type"` // server | remote | poci
	Image       string    `json:"image,omitempty"`
	Icon        string    `json:"icon,omitempty"`
	Category    string    `json:"category,omitempty"`
	Tags        []string  `json:"tags,omitempty"`
	License     string    `json:"license,omitempty"`
	Owner       string    `json:"owner,omitempty"`
	Upstream    string    `json:"upstream,omitempty"`
	Readme      string    `json:"readme,omitempty"`
	Tools       []string  `json:"tools"`
	DynamicTool bool      `json:"dynamic_tools,omitempty"` // tools are discovered at runtime
	Secrets     []Secret  `json:"secrets"`
	Settings    []Setting `json:"settings"`
	AllowHosts  []string  `json:"allow_hosts,omitempty"`
	Supported   bool      `json:"supported"`
	Unsupported string    `json:"unsupported_reason,omitempty"`
}

// Catalog fetches the catalog lazily and refreshes it every TTL. When a
// refresh fails it keeps serving the last good copy.
type Catalog struct {
	URL  string
	HTTP *http.Client
	TTL  time.Duration

	mu        sync.Mutex
	servers   map[string]*Server
	fetchedAt time.Time
}

func New(url string) *Catalog {
	if url == "" {
		url = DefaultCatalogURL
	}
	return &Catalog{URL: url, HTTP: &http.Client{Timeout: 30 * time.Second}, TTL: 6 * time.Hour}
}

func (c *Catalog) load(ctx context.Context) (map[string]*Server, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.servers != nil && time.Since(c.fetchedAt) < c.TTL {
		return c.servers, nil
	}
	servers, err := c.fetch(ctx)
	if err != nil {
		if c.servers != nil {
			c.fetchedAt = time.Now().Add(-c.TTL + 5*time.Minute) // retry in 5 minutes
			return c.servers, nil
		}
		return nil, fmt.Errorf("MCP catalog: %w", err)
	}
	c.servers, c.fetchedAt = servers, time.Now()
	return servers, nil
}

func (c *Catalog) fetch(ctx context.Context) (map[string]*Server, error) {
	req, err := http.NewRequestWithContext(ctx, "GET", c.URL, nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("GET %s: %s", c.URL, resp.Status)
	}
	return Parse(io.LimitReader(resp.Body, 64<<20))
}

type rawServer struct {
	Title       string   `json:"title"`
	Description string   `json:"description"`
	Type        string   `json:"type"`
	Image       string   `json:"image"`
	Icon        string   `json:"icon"`
	Readme      string   `json:"readme"`
	Upstream    string   `json:"upstream"`
	AllowHosts  []string `json:"allowHosts"`
	Tools       []struct {
		Name string `json:"name"`
	} `json:"tools"`
	Dynamic *struct {
		Tools bool `json:"tools"`
	} `json:"dynamic"`
	Secrets []Secret `json:"secrets"`
	Config  []struct {
		Name       string `json:"name"`
		Properties []struct {
			Name   string `json:"Name"`
			Schema struct {
				Description string `json:"description"`
			} `json:"Schema"`
		} `json:"properties"`
	} `json:"config"`
	Env []struct {
		Name  string `json:"name"`
		Value string `json:"value"`
	} `json:"env"`
	OAuth *struct {
		Providers []json.RawMessage `json:"providers"`
	} `json:"oauth"`
	Metadata struct {
		Category string   `json:"category"`
		Tags     []string `json:"tags"`
		License  string   `json:"license"`
		Owner    string   `json:"owner"`
	} `json:"metadata"`
}

var templateRe = regexp.MustCompile(`\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}`)

// Parse reads a catalog document ({"registry": {name: entry}}).
func Parse(r io.Reader) (map[string]*Server, error) {
	var doc struct {
		Registry map[string]rawServer `json:"registry"`
	}
	if err := json.NewDecoder(r).Decode(&doc); err != nil {
		return nil, err
	}
	if len(doc.Registry) == 0 {
		return nil, errors.New("catalog has no servers")
	}
	out := make(map[string]*Server, len(doc.Registry))
	for name, x := range doc.Registry {
		s := &Server{
			Name: name, Title: x.Title, Description: x.Description, Type: x.Type, Image: x.Image, Icon: x.Icon,
			Category: x.Metadata.Category, Tags: x.Metadata.Tags, License: x.Metadata.License, Owner: x.Metadata.Owner,
			Upstream: x.Upstream, Readme: x.Readme, AllowHosts: x.AllowHosts, Secrets: x.Secrets,
			Tools: []string{}, Settings: []Setting{},
		}
		if s.Secrets == nil {
			s.Secrets = []Secret{}
		}
		for _, t := range x.Tools {
			s.Tools = append(s.Tools, t.Name)
		}
		sort.Strings(s.Tools)
		s.DynamicTool = x.Dynamic != nil && x.Dynamic.Tools
		// Settings: config properties, keyed "<server>.<property>" in env templates.
		used := map[string]bool{}
		for _, e := range x.Env {
			for _, m := range templateRe.FindAllStringSubmatch(e.Value, -1) {
				used[m[1]] = true
			}
		}
		for _, c := range x.Config {
			for _, p := range c.Properties {
				s.Settings = append(s.Settings, Setting{Name: p.Name, Description: p.Schema.Description, Required: used[c.Name+"."+p.Name]})
			}
		}
		switch {
		case x.Type != "server":
			s.Unsupported = "only container servers are supported for now (this one is " + x.Type + ")"
		case x.Image == "":
			s.Unsupported = "the catalog entry has no image"
		default:
			s.Supported = true
		}
		out[name] = s
	}
	return out, nil
}

// Get returns one server, or nil when the catalog has no such server.
func (c *Catalog) Get(ctx context.Context, name string) (*Server, error) {
	servers, err := c.load(ctx)
	if err != nil {
		return nil, err
	}
	return servers[name], nil
}

// List returns servers matching q (name, title, description, tags, tools),
// supported ones first, then by title.
func (c *Catalog) List(ctx context.Context, q, category string) ([]*Server, error) {
	servers, err := c.load(ctx)
	if err != nil {
		return nil, err
	}
	q = strings.ToLower(strings.TrimSpace(q))
	out := []*Server{}
	for _, s := range servers {
		if category != "" && s.Category != category {
			continue
		}
		if q != "" && !matches(s, q) {
			continue
		}
		out = append(out, s)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Supported != out[j].Supported {
			return out[i].Supported
		}
		return strings.ToLower(out[i].Title) < strings.ToLower(out[j].Title)
	})
	return out, nil
}

func matches(s *Server, q string) bool {
	hay := strings.ToLower(strings.Join(append([]string{s.Name, s.Title, s.Description, s.Category}, append(s.Tags, s.Tools...)...), " "))
	return strings.Contains(hay, q)
}

// ToolServer returns which of servers offers tool, or "" if none or unknown.
// It never fetches the catalog; it only uses what is already loaded.
func (c *Catalog) ToolServer(tool string, servers []string) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, name := range servers {
		if s := c.servers[name]; s != nil {
			for _, t := range s.Tools {
				if t == tool {
					return name
				}
			}
		}
	}
	if len(servers) == 1 {
		return servers[0]
	}
	return ""
}

// Check validates an allowlist entry against the catalog entry.
func Check(s *Server, tools []string, secrets, settings map[string]string) error {
	if !s.Supported {
		return fmt.Errorf("%s: %s", s.Name, s.Unsupported)
	}
	var errs []error
	if !s.DynamicTool && len(s.Tools) > 0 {
		known := map[string]bool{}
		for _, t := range s.Tools {
			known[t] = true
		}
		for _, t := range tools {
			if !known[t] {
				errs = append(errs, fmt.Errorf("%s has no tool %q", s.Name, t))
			}
		}
	}
	declared := map[string]bool{}
	for _, sec := range s.Secrets {
		declared[sec.Name] = true
		if secrets[sec.Name] == "" {
			errs = append(errs, fmt.Errorf("%s needs secret %s (%s): map it to a project secret", s.Name, sec.Name, sec.Env))
		}
	}
	for k := range secrets {
		if !declared[k] {
			errs = append(errs, fmt.Errorf("%s does not use secret %s", s.Name, k))
		}
	}
	known := map[string]bool{}
	for _, st := range s.Settings {
		known[st.Name] = true
		if st.Required && settings[st.Name] == "" {
			errs = append(errs, fmt.Errorf("%s needs setting %s", s.Name, st.Name))
		}
	}
	for k := range settings {
		if !known[k] {
			errs = append(errs, fmt.Errorf("%s has no setting %s", s.Name, k))
		}
	}
	return errors.Join(errs...)
}
