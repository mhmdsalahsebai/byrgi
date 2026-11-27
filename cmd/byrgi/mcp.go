package main

import (
	"errors"
	"flag"
	"fmt"
	"net/url"
	"sort"
	"strings"
	"time"
)

type catalogServer struct {
	Name        string `json:"name"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Category    string `json:"category"`
	Image       string `json:"image"`
	Upstream    string `json:"upstream"`
	License     string `json:"license"`
	Tools       []string
	ToolCount   int  `json:"tool_count"`
	Dynamic     bool `json:"dynamic_tools"`
	Supported   bool `json:"supported"`
	Unsupported string `json:"unsupported_reason"`
	Secrets     []struct {
		Name, Env, Description string
	}
	Settings []struct {
		Name, Description string
		Required          bool
	}
}

type mcpGateway struct {
	ID, Environment, Name, Status string
	ServerName                    string `json:"server_name"`
	Spec                          struct {
		Servers []struct {
			Name    string
			Tools   []string
			Secrets map[string]string
			Config  map[string]string
		}
		BlockNetwork bool `json:"block_network"`
	}
}

func mcpCmd(args []string) error {
	if len(args) == 0 {
		return errors.New("usage: byrgi mcp catalog [QUERY] | show SERVER | PROJECT [allow|remove SERVER]")
	}
	switch args[0] {
	case "catalog":
		return mcpCatalog(args[1:])
	case "show":
		if len(args) < 2 {
			return errors.New("usage: byrgi mcp show SERVER")
		}
		return mcpShow(args[1])
	}
	project := args[0]
	rest := args[1:]
	action := ""
	if len(rest) > 0 && !strings.HasPrefix(rest[0], "-") {
		action, rest = rest[0], rest[1:]
	}
	var server string
	if action != "" {
		if len(rest) == 0 || strings.HasPrefix(rest[0], "-") {
			return fmt.Errorf("usage: byrgi mcp %s %s SERVER", project, action)
		}
		server, rest = rest[0], rest[1:]
	}
	fs := flag.NewFlagSet("mcp", flag.ExitOnError)
	env := fs.String("env", "production", "environment")
	var tools, secrets, settings multi
	fs.Var(&tools, "tool", "allow only this tool (repeatable; default all tools)")
	fs.Var(&secrets, "secret", "catalog.secret=PROJECT_SECRET (repeatable)")
	fs.Var(&settings, "set", "KEY=VALUE server setting (repeatable)")
	fs.Parse(rest) //nolint:errcheck

	gw, err := findGateway(project, *env)
	if err != nil {
		return err
	}
	switch action {
	case "":
		fmt.Printf("gateway %s (%s) on %s: %s\n", gw.Name, gw.ID, gw.ServerName, gw.Status)
		if len(gw.Spec.Servers) == 0 {
			fmt.Println("no MCP servers allowed yet: byrgi mcp", project, "allow SERVER")
			return nil
		}
		var rows [][]string
		for _, s := range gw.Spec.Servers {
			t := "all"
			if len(s.Tools) > 0 {
				t = strings.Join(s.Tools, ",")
			}
			var sec []string
			for k, v := range s.Secrets {
				sec = append(sec, k+"="+v)
			}
			sort.Strings(sec)
			rows = append(rows, []string{s.Name, t, strings.Join(sec, ",")})
		}
		table("SERVER\tTOOLS\tSECRETS", rows)
		return nil
	case "allow":
		body := map[string]any{"tools": tools, "secrets": kv(secrets), "config": kv(settings)}
		var out map[string]string
		if err := call("PUT", "/api/v1/services/"+gw.ID+"/mcp/servers/"+url.PathEscape(server), body, &out); err != nil {
			return err
		}
		fmt.Printf("%s allowed; gateway redeploying (deployment %s). Follow: byrgi status %s\n", server, out["deployment_id"], gw.ID)
		return nil
	case "remove":
		var out map[string]string
		if err := call("DELETE", "/api/v1/services/"+gw.ID+"/mcp/servers/"+url.PathEscape(server), nil, &out); err != nil {
			return err
		}
		fmt.Printf("%s removed; gateway redeploying (deployment %s)\n", server, out["deployment_id"])
		return nil
	}
	return fmt.Errorf("unknown action %q (allow or remove)", action)
}

func kv(items []string) map[string]string {
	m := map[string]string{}
	for _, it := range items {
		k, v, _ := strings.Cut(it, "=")
		m[k] = v
	}
	return m
}

func findGateway(project, env string) (*mcpGateway, error) {
	var ss []struct {
		mcpGateway
		Kind string
	}
	if err := call("GET", "/api/v1/services?project="+url.QueryEscape(project), nil, &ss); err != nil {
		return nil, err
	}
	for _, s := range ss {
		if s.Kind == "mcp" && s.Environment == env {
			g := s.mcpGateway
			return &g, nil
		}
	}
	return nil, fmt.Errorf("project %s (%s) has no MCP gateway: byrgi deploy mcp --project %s --server SERVER", project, env, project)
}

func mcpCatalog(args []string) error {
	fs := flag.NewFlagSet("mcp catalog", flag.ExitOnError)
	all := fs.Bool("all", false, "include servers Byrgi cannot run yet")
	var q string
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		q, args = args[0], args[1:]
	}
	fs.Parse(args) //nolint:errcheck
	path := "/api/v1/mcp/catalog?q=" + url.QueryEscape(q)
	if !*all {
		path += "&supported=true"
	}
	var out struct{ Servers []catalogServer }
	if err := call("GET", path, nil, &out); err != nil {
		return err
	}
	var rows [][]string
	for _, s := range out.Servers {
		tools := fmt.Sprint(s.ToolCount)
		if s.Dynamic {
			tools += "+"
		}
		var sec []string
		for _, x := range s.Secrets {
			sec = append(sec, x.Name)
		}
		note := ""
		if !s.Supported {
			note = "unsupported"
		}
		rows = append(rows, []string{s.Name, s.Title, s.Category, tools, strings.Join(sec, ","), note})
	}
	table("NAME\tTITLE\tCATEGORY\tTOOLS\tSECRETS\t", rows)
	return nil
}

func mcpShow(name string) error {
	var s catalogServer
	if err := call("GET", "/api/v1/mcp/catalog/"+url.PathEscape(name), nil, &s); err != nil {
		return err
	}
	fmt.Printf("%s (%s)\n%s\n\nimage:    %s\nsource:   %s\nlicense:  %s\n", s.Title, s.Name, s.Description, s.Image, s.Upstream, s.License)
	if !s.Supported {
		fmt.Println("NOT SUPPORTED:", s.Unsupported)
	}
	fmt.Printf("\ntools (%d):\n", len(s.Tools))
	for _, t := range s.Tools {
		fmt.Println("  " + t)
	}
	if s.Dynamic {
		fmt.Println("  (more tools are discovered at runtime)")
	}
	if len(s.Secrets) > 0 {
		fmt.Println("\nsecrets (--secret NAME=PROJECT_SECRET):")
		for _, x := range s.Secrets {
			fmt.Printf("  %s  -> env %s  %s\n", x.Name, x.Env, x.Description)
		}
	}
	if len(s.Settings) > 0 {
		fmt.Println("\nsettings (--set KEY=VALUE):")
		for _, x := range s.Settings {
			req := ""
			if x.Required {
				req = " (required)"
			}
			fmt.Printf("  %s%s  %s\n", x.Name, req, x.Description)
		}
	}
	return nil
}

type auditEntry struct {
	ID        int64
	Actor     string
	Action    string
	Target    string
	Details   map[string]any
	CreatedAt time.Time `json:"created_at"`
}

func auditList(project, action string, limit int) ([]auditEntry, error) {
	var out []auditEntry
	q := url.Values{"project": {project}, "action": {action}, "limit": {fmt.Sprint(limit)}}
	return out, call("GET", "/api/v1/audit?"+q.Encode(), nil, &out)
}

func toolCallsCmd(args []string) error {
	fs := flag.NewFlagSet("tool-calls", flag.ExitOnError)
	project := fs.String("project", "", "project slug")
	limit := fs.Int("limit", 50, "rows")
	fs.Parse(args) //nolint:errcheck
	es, err := auditList(*project, "mcp.tool_call", *limit)
	if err != nil {
		return err
	}
	var rows [][]string
	for _, e := range es {
		d := e.Details
		result := "no result"
		if d["completed"] == true {
			result = fmt.Sprintf("ok %vms", d["duration_ms"])
		}
		rows = append(rows, []string{e.CreatedAt.Local().Format("2006-01-02 15:04:05"), fmt.Sprintf("%v/%v", d["project"], d["environment"]),
			fmt.Sprint(d["mcp_server"]), fmt.Sprint(d["tool"]), result})
	}
	table("TIME\tPROJECT\tSERVER\tTOOL\tRESULT", rows)
	return nil
}

func auditCmd(args []string) error {
	fs := flag.NewFlagSet("audit", flag.ExitOnError)
	project := fs.String("project", "", "project slug")
	action := fs.String("action", "", "action, or a prefix ending in . (e.g. mcp.)")
	limit := fs.Int("limit", 50, "rows")
	fs.Parse(args) //nolint:errcheck
	es, err := auditList(*project, *action, *limit)
	if err != nil {
		return err
	}
	var rows [][]string
	for _, e := range es {
		rows = append(rows, []string{e.CreatedAt.Local().Format("2006-01-02 15:04:05"), e.Actor, e.Action, e.Target})
	}
	table("TIME\tACTOR\tACTION\tTARGET", rows)
	return nil
}
