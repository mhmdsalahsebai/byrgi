package main

import (
	"errors"
	"flag"
	"fmt"
	"net/url"
	"strings"
)

// ---------- gateway, API keys, usage, models, cache ----------

func gatewayCmd(args []string) error {
	var g struct {
		Configured bool   `json:"configured"`
		Healthy    bool   `json:"healthy"`
		PublicURL  string `json:"public_url"`
		Usage      bool   `json:"usage_tracking"`
		Error      string `json:"error"`
	}
	if err := call("GET", "/api/v1/gateway", nil, &g); err != nil {
		return err
	}
	if !g.Configured {
		fmt.Println("gateway: not configured (set BYRGI_GATEWAY_URL and BYRGI_GATEWAY_MASTER_KEY on the server)")
		return nil
	}
	state := "healthy"
	if !g.Healthy {
		state = "unreachable: " + g.Error
	}
	fmt.Printf("gateway:  %s\nbase URL: %s/v1\nusage:    %v\n", state, strings.TrimRight(g.PublicURL, "/"), g.Usage)
	return nil
}

type limitFlags struct {
	rpm, tpm, parallel *int
	budget             *float64
	period             *string
}

func addLimitFlags(fs *flag.FlagSet) limitFlags {
	return limitFlags{
		rpm:      fs.Int("rpm", 0, "requests per minute (0 = no limit)"),
		tpm:      fs.Int("tpm", 0, "tokens per minute (0 = no limit)"),
		parallel: fs.Int("parallel", 0, "max parallel requests (0 = no limit)"),
		budget:   fs.Float64("budget", 0, "max spend in USD (0 = no limit)"),
		period:   fs.String("budget-period", "", "budget reset period, e.g. 30d, 1mo (empty = lifetime)"),
	}
}

func (l limitFlags) body() map[string]any {
	return map[string]any{"rpm_limit": *l.rpm, "tpm_limit": *l.tpm, "max_parallel": *l.parallel, "max_budget": *l.budget, "budget_duration": *l.period}
}

func keysCmd(args []string) error {
	if len(args) < 1 {
		return errors.New("usage: byrgi keys PROJECT [create NAME [limits] | limits KEY_ID [limits] | revoke KEY_ID]")
	}
	project := url.PathEscape(args[0])
	base := "/api/v1/projects/" + project + "/api-keys"
	if len(args) >= 3 && args[1] == "create" {
		fs := flag.NewFlagSet("keys create", flag.ExitOnError)
		lim := addLimitFlags(fs)
		days := fs.Int("expires-days", 0, "expire after N days (0 = never)")
		fs.Parse(args[3:]) //nolint:errcheck
		body := lim.body()
		body["name"] = args[2]
		body["expires_in_days"] = *days
		var out struct {
			ID      string   `json:"id"`
			Key     string   `json:"key"`
			BaseURL string   `json:"base_url"`
			Models  []string `json:"models"`
		}
		if err := call("POST", base, body, &out); err != nil {
			return err
		}
		fmt.Printf("API key %s created. It is shown only once:\n\n  %s\n\n", out.ID, out.Key)
		if out.BaseURL != "" {
			fmt.Printf("base URL: %s\n", out.BaseURL)
		}
		if len(out.Models) > 0 {
			fmt.Printf("models:   %s (new models in this project are added automatically)\n", strings.Join(out.Models, ", "))
		} else {
			fmt.Println("models:   none yet; models deployed in this project are added automatically")
		}
		return nil
	}
	if len(args) >= 3 && args[1] == "limits" {
		fs := flag.NewFlagSet("keys limits", flag.ExitOnError)
		lim := addLimitFlags(fs)
		fs.Parse(args[3:]) //nolint:errcheck
		if err := call("PATCH", base+"/"+url.PathEscape(args[2]), lim.body(), nil); err != nil {
			return err
		}
		fmt.Println("limits updated")
		return nil
	}
	if len(args) == 3 && args[1] == "revoke" {
		if err := call("DELETE", base+"/"+url.PathEscape(args[2]), nil, nil); err != nil {
			return err
		}
		fmt.Println("key revoked")
		return nil
	}
	if len(args) != 1 {
		return errors.New("usage: byrgi keys PROJECT [create NAME [limits] | limits KEY_ID [limits] | revoke KEY_ID]")
	}
	var ks []struct {
		ID, Name, Prefix string
		RPM              *int     `json:"rpm_limit"`
		TPM              *int     `json:"tpm_limit"`
		Budget           *float64 `json:"max_budget"`
		Period           string   `json:"budget_duration"`
		Revoked          *string  `json:"revoked_at"`
		Expires          *string  `json:"expires_at"`
		Requests         int64    `json:"requests"`
		Tokens           int64    `json:"total_tokens"`
	}
	if err := call("GET", base, nil, &ks); err != nil {
		return err
	}
	var rows [][]string
	for _, k := range ks {
		state := "active"
		if k.Revoked != nil {
			state = "revoked"
		} else if k.Expires != nil {
			state = "expires " + (*k.Expires)[:10]
		}
		budget := "-"
		if k.Budget != nil {
			budget = fmt.Sprintf("$%.2f", *k.Budget)
			if k.Period != "" {
				budget += "/" + k.Period
			}
		}
		rows = append(rows, []string{k.ID, k.Name, k.Prefix + "…", state, intOr(k.RPM), intOr(k.TPM), budget, fmt.Sprint(k.Requests), fmt.Sprint(k.Tokens)})
	}
	table("ID\tNAME\tKEY\tSTATE\tRPM\tTPM\tBUDGET\tREQUESTS\tTOKENS", rows)
	return nil
}

func intOr(p *int) string {
	if p == nil {
		return "-"
	}
	return fmt.Sprint(*p)
}

type usageRow struct {
	Key, Name, Project string
	Requests           int64   `json:"requests"`
	Errors             int64   `json:"errors"`
	Prompt             int64   `json:"prompt_tokens"`
	Completion         int64   `json:"completion_tokens"`
	Total              int64   `json:"total_tokens"`
	Spend              float64 `json:"spend"`
}

func usageCmd(args []string) error {
	fs := flag.NewFlagSet("usage", flag.ExitOnError)
	project := fs.String("project", "", "only this project")
	days := fs.Int("days", 30, "period in days")
	fs.Parse(args) //nolint:errcheck
	var u struct {
		Tracking bool       `json:"tracking"`
		Totals   usageRow   `json:"totals"`
		ByDay    []usageRow `json:"by_day"`
		ByModel  []usageRow `json:"by_model"`
		ByKey    []usageRow `json:"by_key"`
	}
	q := url.Values{"days": {fmt.Sprint(*days)}, "project": {*project}}
	if err := call("GET", "/api/v1/usage?"+q.Encode(), nil, &u); err != nil {
		return err
	}
	if !u.Tracking {
		fmt.Println("note: usage tracking is off (set BYRGI_LITELLM_DATABASE_URL on the server)")
	}
	fmt.Printf("last %d days: %d requests (%d rejected or failed), %d tokens (%d prompt, %d completion)\n\n", *days, u.Totals.Requests, u.Totals.Errors, u.Totals.Total, u.Totals.Prompt, u.Totals.Completion)
	section := func(title, col string, rs []usageRow, name func(usageRow) string) {
		if len(rs) == 0 {
			return
		}
		var rows [][]string
		for _, r := range rs {
			rows = append(rows, []string{name(r), fmt.Sprint(r.Requests), fmt.Sprint(r.Errors), fmt.Sprint(r.Prompt), fmt.Sprint(r.Completion), fmt.Sprint(r.Total)})
		}
		fmt.Println(title)
		table(col+"\tREQUESTS\tERRORS\tPROMPT\tCOMPLETION\tTOTAL", rows)
		fmt.Println()
	}
	section("by model", "MODEL", u.ByModel, func(r usageRow) string { return r.Key })
	section("by key", "KEY", u.ByKey, func(r usageRow) string {
		if r.Project != "" {
			return r.Project + "/" + r.Name
		}
		return r.Name
	})
	section("by day", "DAY", u.ByDay, func(r usageRow) string { return r.Key })
	return nil
}

func modelsCmd(args []string) error {
	var ms []struct {
		ServiceID     string `json:"service_id"`
		Project       string `json:"project"`
		Environment   string `json:"environment"`
		Name          string `json:"name"`
		ServerName    string `json:"server_name"`
		HFRepo        string `json:"hf_repo"`
		Status        string `json:"status"`
		License       string `json:"license"`
		Weights       int64  `json:"weights_bytes"`
		GatewayModel  string `json:"gateway_model"`
		GatewayStatus string `json:"gateway_status"`
		Requests      int64  `json:"requests_30d"`
	}
	if err := call("GET", "/api/v1/models", nil, &ms); err != nil {
		return err
	}
	var rows [][]string
	for _, m := range ms {
		rows = append(rows, []string{m.ServiceID, m.GatewayModel, m.HFRepo, m.ServerName, m.Status, m.GatewayStatus, m.License, gib(m.Weights), fmt.Sprint(m.Requests)})
	}
	table("SERVICE ID\tGATEWAY MODEL\tHF REPO\tSERVER\tSTATUS\tGATEWAY\tLICENSE\tWEIGHTS\tREQ (30D)", rows)
	return nil
}

func deleteCmd(args []string) error {
	if len(args) != 1 {
		return errors.New("usage: byrgi delete SERVICE_ID")
	}
	if err := call("DELETE", "/api/v1/services/"+url.PathEscape(args[0]), nil, nil); err != nil {
		return err
	}
	fmt.Println("deleting: deployments are stopping; the service is removed once the node confirms")
	return nil
}

func cacheCmd(args []string) error {
	if len(args) < 1 {
		return errors.New("usage: byrgi cache SERVER [purge OWNER/MODEL COMMIT]")
	}
	id, err := resolveServer(args[0])
	if err != nil {
		return err
	}
	if len(args) == 4 && args[1] == "purge" {
		var out struct {
			JobID string `json:"job_id"`
		}
		if err := call("POST", "/api/v1/servers/"+id+"/cache/purge", map[string]string{"repo": args[2], "commit": args[3]}, &out); err != nil {
			return err
		}
		fmt.Println("purge requested, job", out.JobID, "(the agent refuses if a container uses the model)")
		return nil
	}
	var s struct {
		Capabilities struct {
			DiskFree any `json:"disk_free_bytes"`
			Cache    []struct {
				Repo, Commit string
				Bytes        any  `json:"bytes"`
				Complete     bool `json:"complete"`
				InUse        bool `json:"in_use"`
			} `json:"model_cache"`
		} `json:"capabilities"`
	}
	if err := call("GET", "/api/v1/servers/"+id, nil, &s); err != nil {
		return err
	}
	var rows [][]string
	for _, c := range s.Capabilities.Cache {
		state := "partial"
		if c.Complete {
			state = "verified"
		}
		rows = append(rows, []string{c.Repo, c.Commit, gib(c.Bytes), state, fmt.Sprint(c.InUse)})
	}
	table("REPO\tCOMMIT\tSIZE\tSTATE\tIN USE", rows)
	fmt.Println("\nfree disk:", gib(s.Capabilities.DiskFree))
	return nil
}
