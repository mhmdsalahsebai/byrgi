// byrgi is the command-line client for the Byrgi API.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"text/tabwriter"
	"time"
)

type config struct {
	API   string `json:"api"`
	Token string `json:"token"`
}

func configPath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = "."
	}
	return filepath.Join(dir, "byrgi", "config.json")
}

func loadConfig() config {
	var c config
	if raw, err := os.ReadFile(configPath()); err == nil {
		json.Unmarshal(raw, &c) //nolint:errcheck
	}
	if v := os.Getenv("BYRGI_API"); v != "" {
		c.API = v
	}
	if v := os.Getenv("BYRGI_TOKEN"); v != "" {
		c.Token = v
	}
	return c
}

type multi []string

func (m *multi) String() string     { return strings.Join(*m, ",") }
func (m *multi) Set(v string) error { *m = append(*m, v); return nil }

func main() {
	if len(os.Args) < 2 {
		usage()
	}
	var err error
	args := os.Args[2:]
	switch os.Args[1] {
	case "login":
		err = login(args)
	case "projects":
		err = projects(args)
	case "servers":
		err = servers(args)
	case "secrets":
		err = secretsCmd(args)
	case "deploy":
		err = deploy(args)
	case "services", "ps":
		err = services(args)
	case "status":
		err = status(args)
	case "stop":
		err = simplePost(args, "stop")
	case "redeploy":
		err = simplePost(args, "redeploy")
	case "inspect-model":
		err = inspectModel(args)
	case "gateway":
		err = gatewayCmd(args)
	case "keys":
		err = keysCmd(args)
	case "usage":
		err = usageCmd(args)
	case "models":
		err = modelsCmd(args)
	case "delete", "rm":
		err = deleteCmd(args)
	case "cache":
		err = cacheCmd(args)
	case "mcp":
		err = mcpCmd(args)
	case "tool-calls":
		err = toolCallsCmd(args)
	case "audit":
		err = auditCmd(args)
	default:
		usage()
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprint(os.Stderr, `usage: byrgi <command>

  login --api URL --token TOKEN        save API address and admin token
  projects [create SLUG [NAME]]        list or create projects
  servers [add NAME]                   list servers, or get an install command for a new one
  secrets PROJECT [set NAME VALUE|-]   list or set project secrets (- reads stdin)
  deploy app   --project P --server S --name N --image IMG [--port N --domain D --env K=V --secret ENV=SECRET --model M]
  deploy model --project P --server S --name N --repo OWNER/MODEL [--gpus N --domain D --max-model-len N --request-timeout SEC
               --accept-license --force]
               weights from elsewhere: --source modelscope --repo OWNER/MODEL | --hf-endpoint https://hf-mirror.com
               | --source local --local-path DIR | --source s3 --s3-url s3://BUCKET/PREFIX [--s3-endpoint URL
               --s3-region R --s3-access-key-secret NAME --s3-secret-key-secret NAME]
  deploy external --project P --name N --provider openai|anthropic|gemini|... --external-model ID
               [--key-secret NAME --api-base URL --request-timeout SEC]   hosted model through the gateway (no server)
  services [--project P]               list services
  status SERVICE_ID                    show deployments and events
  stop SERVICE_ID | redeploy SERVICE_ID
  inspect-model OWNER/MODEL            license, size and VRAM estimate
  delete SERVICE_ID                    stop and remove a service

  gateway                              gateway status and base URL
  keys PROJECT                         list gateway API keys
  keys PROJECT create NAME [--rpm N --tpm N --parallel N --budget USD --budget-period 30d --expires-days N]
  keys PROJECT limits KEY_ID [same limit flags]   replace a key's limits
  keys PROJECT revoke KEY_ID
  usage [--project P --days N]         requests and tokens by model, key and day
  models                               model services with license, size and gateway state
  cache SERVER [purge OWNER/MODEL COMMIT]  list or delete cached model weights

  deploy mcp   --project P --server S [--name mcp --block-network]   the environment's MCP gateway
  deploy agent --project P --server S --name N --model M --instruction TEXT|--instruction-file F
               [--mcp GATEWAY --tool T --max-iterations N --tool-approval auto|client --domain D]
  mcp catalog [QUERY] [--all]          browse the MCP catalog (--all includes unsupported servers)
  mcp show SERVER                      tools, secrets and settings of a catalog server
  mcp PROJECT [--env E]                the project's tool allowlist
  mcp PROJECT allow SERVER [--tool T --secret catalog.secret=PROJECT_SECRET --set KEY=VALUE]
  mcp PROJECT remove SERVER
  tool-calls [--project P --limit N]   MCP tool calls from the audit log
  audit [--project P --action A]       audit log
`)
	os.Exit(2)
}

// ---------- HTTP ----------

type apiError struct {
	Status  int
	Message string
	Details map[string]any
}

func (e *apiError) Error() string { return e.Message }

func call(method, path string, in, out any) error {
	c := loadConfig()
	if c.API == "" || c.Token == "" {
		return errors.New("not logged in: run `byrgi login --api http://localhost:8080 --token ...`")
	}
	var body io.Reader
	if in != nil {
		raw, _ := json.Marshal(in)
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, strings.TrimRight(c.API, "/")+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.Token)
	req.Header.Set("Content-Type", "application/json")
	resp, err := (&http.Client{Timeout: 60 * time.Second}).Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode >= 300 {
		var e struct {
			Error   string         `json:"error"`
			Details map[string]any `json:"details"`
		}
		json.Unmarshal(raw, &e) //nolint:errcheck
		if e.Error == "" {
			e.Error = resp.Status
		}
		return &apiError{Status: resp.StatusCode, Message: e.Error, Details: e.Details}
	}
	if out != nil && len(raw) > 0 {
		return json.Unmarshal(raw, out)
	}
	return nil
}

func table(header string, rows [][]string) {
	w := tabwriter.NewWriter(os.Stdout, 0, 2, 2, ' ', 0)
	fmt.Fprintln(w, header)
	for _, r := range rows {
		fmt.Fprintln(w, strings.Join(r, "\t"))
	}
	w.Flush()
}

// ---------- commands ----------

func login(args []string) error {
	fs := flag.NewFlagSet("login", flag.ExitOnError)
	api := fs.String("api", "http://localhost:8080", "API URL")
	token := fs.String("token", "", "admin token")
	fs.Parse(args) //nolint:errcheck
	if *token == "" {
		return errors.New("--token is required")
	}
	if err := os.MkdirAll(filepath.Dir(configPath()), 0o700); err != nil {
		return err
	}
	raw, _ := json.MarshalIndent(config{API: *api, Token: *token}, "", "  ")
	if err := os.WriteFile(configPath(), raw, 0o600); err != nil {
		return err
	}
	var ps []map[string]any
	if err := call("GET", "/api/v1/projects", nil, &ps); err != nil {
		return fmt.Errorf("saved, but the API check failed: %w", err)
	}
	fmt.Println("logged in to", *api)
	return nil
}

func projects(args []string) error {
	if len(args) >= 2 && args[0] == "create" {
		name := args[1]
		if len(args) > 2 {
			name = args[2]
		}
		var p map[string]any
		if err := call("POST", "/api/v1/projects", map[string]string{"slug": args[1], "name": name}, &p); err != nil {
			return err
		}
		fmt.Println("created project", p["slug"])
		return nil
	}
	var ps []struct {
		Slug, Name   string
		Environments []string
	}
	if err := call("GET", "/api/v1/projects", nil, &ps); err != nil {
		return err
	}
	var rows [][]string
	for _, p := range ps {
		rows = append(rows, []string{p.Slug, p.Name, strings.Join(p.Environments, ",")})
	}
	table("SLUG\tNAME\tENVIRONMENTS", rows)
	return nil
}

type serverInfo struct {
	ID, Name, Status string
	AgentVersion     string `json:"agent_version"`
	Capabilities     struct {
		Hostname      string `json:"hostname"`
		DockerVersion string `json:"docker_version"`
		NvidiaDriver  string `json:"nvidia_driver_version"`
		CUDA          string `json:"cuda_version"`
		DiskFree      any    `json:"disk_free_bytes"`
		GPUs          []struct {
			Name        string `json:"name"`
			MemoryTotal any    `json:"memory_total_bytes"`
		} `json:"gpus"`
		Warnings []string `json:"warnings"`
	} `json:"capabilities"`
}

func servers(args []string) error {
	if len(args) >= 2 && args[0] == "add" {
		var out struct {
			InstallCommand string `json:"install_command"`
			ExpiresAt      string `json:"expires_at"`
		}
		if err := call("POST", "/api/v1/servers/join-tokens", map[string]string{"name": args[1]}, &out); err != nil {
			return err
		}
		fmt.Printf("Run this on the new server (token expires %s):\n\n  %s\n\n", out.ExpiresAt, out.InstallCommand)
		fmt.Println("Add --acme-email you@example.com to enable Let's Encrypt certificates.")
		return nil
	}
	var ss []serverInfo
	if err := call("GET", "/api/v1/servers", nil, &ss); err != nil {
		return err
	}
	var rows [][]string
	for _, s := range ss {
		var gpus []string
		for _, g := range s.Capabilities.GPUs {
			gpus = append(gpus, fmt.Sprintf("%s (%s)", g.Name, gib(g.MemoryTotal)))
		}
		gpu := strings.Join(gpus, ", ")
		if gpu == "" {
			gpu = "-"
		}
		rows = append(rows, []string{s.ID, s.Name, s.Status, s.Capabilities.DockerVersion, gpu, s.Capabilities.NvidiaDriver, strings.Join(s.Capabilities.Warnings, "; ")})
	}
	table("ID\tNAME\tSTATUS\tDOCKER\tGPUS\tDRIVER\tWARNINGS", rows)
	return nil
}

func gib(v any) string {
	var f float64
	switch n := v.(type) {
	case float64:
		f = n
	case int64:
		f = float64(n)
	case string:
		fmt.Sscan(n, &f) //nolint:errcheck
	}
	return fmt.Sprintf("%.1f GiB", f/(1<<30))
}

func secretsCmd(args []string) error {
	if len(args) < 1 {
		return errors.New("usage: byrgi secrets PROJECT [set NAME VALUE|-]")
	}
	project := args[0]
	if len(args) >= 4 && args[1] == "set" {
		value := args[3]
		if value == "-" {
			raw, err := io.ReadAll(os.Stdin)
			if err != nil {
				return err
			}
			value = strings.TrimRight(string(raw), "\n")
		}
		if err := call("PUT", "/api/v1/projects/"+project+"/secrets/"+args[2], map[string]string{"value": value}, nil); err != nil {
			return err
		}
		fmt.Println("secret", args[2], "saved")
		return nil
	}
	var ss []struct {
		Name      string
		UpdatedAt string `json:"updated_at"`
	}
	if err := call("GET", "/api/v1/projects/"+project+"/secrets", nil, &ss); err != nil {
		return err
	}
	var rows [][]string
	for _, s := range ss {
		rows = append(rows, []string{s.Name, s.UpdatedAt})
	}
	table("NAME\tUPDATED", rows)
	return nil
}

func resolveServer(nameOrID string) (string, error) {
	var ss []serverInfo
	if err := call("GET", "/api/v1/servers", nil, &ss); err != nil {
		return "", err
	}
	for _, s := range ss {
		if s.ID == nameOrID || s.Name == nameOrID {
			return s.ID, nil
		}
	}
	return "", fmt.Errorf("server %q not found", nameOrID)
}

type svc struct {
	ID, Project, Environment, Name, Kind, Status, Endpoint string
	ServerName                                             string `json:"server_name"`
}

func findService(project, name string) (*svc, error) {
	var ss []svc
	if err := call("GET", "/api/v1/services?project="+project, nil, &ss); err != nil {
		return nil, err
	}
	for i := range ss {
		if ss[i].Name == name {
			return &ss[i], nil
		}
	}
	return nil, nil
}

func deploy(args []string) error {
	if len(args) < 1 || (args[0] != "app" && args[0] != "model" && args[0] != "external" && args[0] != "mcp" && args[0] != "agent") {
		return errors.New("usage: byrgi deploy app|model|external|mcp|agent [flags]")
	}
	kind := args[0]
	fs := flag.NewFlagSet("deploy "+kind, flag.ExitOnError)
	project := fs.String("project", "", "project slug")
	server := fs.String("server", "", "server name or ID")
	name := fs.String("name", "", "service name")
	domain := fs.String("domain", "", "public hostname")
	force := fs.Bool("force", false, "skip the VRAM / disk fit check")
	// app
	img := fs.String("image", "", "container image")
	port := fs.Int("port", 0, "container port")
	var envs, secrets, models, cmdArgs multi
	fs.Var(&envs, "env", "KEY=VALUE (repeatable)")
	fs.Var(&secrets, "secret", "ENV_VAR=SECRET_NAME (repeatable)")
	fs.Var(&models, "model", "model service to inject as <NAME>_BASE_URL/_API_KEY/_MODEL (repeatable)")
	fs.Var(&cmdArgs, "cmd", "command argument (repeatable)")
	// model
	repo := fs.String("repo", "", "Hugging Face repo (owner/model)")
	revision := fs.String("revision", "", "branch, tag or commit")
	gpus := fs.Int("gpus", 1, "number of GPUs (tensor parallel)")
	maxLen := fs.Int("max-model-len", 0, "max context length")
	util := fs.Float64("gpu-memory-utilization", 0, "fraction of GPU memory vLLM may use")
	cpu := fs.Bool("cpu", false, "run the model on CPU (no GPU needed; slow, for tiny models)")
	accept := fs.Bool("accept-license", false, "acknowledge the model license")
	hfToken := fs.String("hf-token-secret", "", "project secret holding a Hugging Face token (gated models)")
	var extra multi
	fs.Var(&extra, "vllm-arg", "extra vLLM argument (repeatable)")
	source := fs.String("source", "", "weights source: huggingface (default), modelscope, local or s3")
	hfEndpoint := fs.String("hf-endpoint", "", "Hugging Face mirror, e.g. https://hf-mirror.com")
	localPath := fs.String("local-path", "", "source=local: folder under the node's local models directory")
	s3URL := fs.String("s3-url", "", "source=s3: s3://bucket/prefix holding the model folder")
	s3Endpoint := fs.String("s3-endpoint", "", "source=s3: S3-compatible endpoint (MinIO, ...); empty = AWS")
	s3Region := fs.String("s3-region", "", "source=s3: region (default us-east-1)")
	s3Access := fs.String("s3-access-key-secret", "", "source=s3: project secret with the access key")
	s3Secret := fs.String("s3-secret-key-secret", "", "source=s3: project secret with the secret key")
	// external (hosted) model
	provider := fs.String("provider", "", "hosted provider: openai, anthropic, gemini, mistral, groq, deepseek, xai, together, fireworks, openrouter, openai-compatible")
	extModel := fs.String("external-model", "", "the provider's model id, e.g. gpt-4.1-mini")
	keySecret := fs.String("key-secret", "", "project secret holding the provider API key")
	apiBase := fs.String("api-base", "", "provider base URL (required for openai-compatible)")
	reqTimeout := fs.Int("request-timeout", 0, "model/external: seconds the gateway waits for the model before failing a request (default 600)")
	// mcp gateway
	blockNet := fs.Bool("block-network", false, "MCP servers may only reach the hosts their catalog entry allows")
	// agent
	agentModel := fs.String("agent-model", "", "model service the agent uses (same environment)")
	mcpGW := fs.String("mcp", "", "MCP gateway service the agent uses for tools")
	instruction := fs.String("instruction", "", "agent instruction (system prompt)")
	instructionFile := fs.String("instruction-file", "", "read the instruction from a file")
	description := fs.String("description", "", "agent description")
	maxIter := fs.Int("max-iterations", 0, "max tool-calling iterations per request (default 30)")
	approval := fs.String("tool-approval", "", `"auto" (default: allowlisted tools run without asking) or "client"`)
	var tools multi
	fs.Var(&tools, "tool", "limit the agent to this gateway tool (repeatable)")
	fs.Parse(args[1:]) //nolint:errcheck

	if kind == "mcp" && *name == "" {
		*name = "mcp"
	}
	if *project == "" || *name == "" {
		return errors.New("--project and --name are required")
	}
	body := map[string]any{"force": *force}
	if kind == "app" {
		env := map[string]string{}
		for _, e := range envs {
			k, v, _ := strings.Cut(e, "=")
			env[k] = v
		}
		sec := map[string]string{}
		for _, s := range secrets {
			k, v, ok := strings.Cut(s, "=")
			if !ok {
				return fmt.Errorf("--secret wants ENV_VAR=SECRET_NAME, got %q", s)
			}
			sec[k] = v
		}
		body["app"] = map[string]any{"image": *img, "port": *port, "domain": *domain, "env": env, "secrets": sec, "models": models, "command": cmdArgs}
	} else if kind == "mcp" {
		body["mcp"] = map[string]any{"image": *img, "block_network": *blockNet}
	} else if kind == "agent" {
		if *instructionFile != "" {
			raw, err := os.ReadFile(*instructionFile)
			if err != nil {
				return err
			}
			*instruction = string(raw)
		}
		if *agentModel == "" && len(models) > 0 {
			*agentModel = models[0]
		}
		body["agent"] = map[string]any{"image": *img, "model": *agentModel, "mcp": *mcpGW, "instruction": *instruction,
			"description": *description, "tools": tools, "max_iterations": *maxIter, "tool_approval": *approval, "domain": *domain}
	} else if kind == "external" {
		body["external"] = map[string]any{"provider": *provider, "model": *extModel, "key_secret": *keySecret, "api_base": *apiBase,
			"request_timeout": *reqTimeout}
	} else {
		if *cpu {
			*gpus = 0
		}
		v := map[string]any{"source": *source, "hf_repo": *repo, "revision": *revision, "hf_endpoint": *hfEndpoint,
			"local_path": *localPath, "gpu_count": *gpus, "cpu": *cpu, "domain": *domain,
			"max_model_len": *maxLen, "gpu_memory_utilization": *util, "license_ack": *accept,
			"hf_token_secret": *hfToken, "extra_args": extra, "request_timeout": *reqTimeout}
		if *s3URL != "" {
			v["source"] = "s3"
			v["s3"] = map[string]any{"url": *s3URL, "endpoint": *s3Endpoint, "region": *s3Region,
				"access_key_secret": *s3Access, "secret_key_secret": *s3Secret}
		}
		body["vllm"] = v
	}

	existing, err := findService(*project, *name)
	if err != nil {
		return err
	}
	var out map[string]any
	if existing != nil && kind == "mcp" {
		return fmt.Errorf("MCP gateway %s already exists; change its servers with `byrgi mcp %s allow|remove`", *name, *project)
	}
	if existing != nil {
		err = call("POST", "/api/v1/services/"+existing.ID+"/releases", body, &out)
		if err == nil {
			out["service_id"] = existing.ID
		}
	} else if kind == "external" {
		body["project"], body["name"] = *project, *name
		err = call("POST", "/api/v1/services", body, &out)
	} else {
		if *server == "" {
			return errors.New("--server is required for a new service")
		}
		sid, rerr := resolveServer(*server)
		if rerr != nil {
			return rerr
		}
		body["project"], body["name"], body["server_id"] = *project, *name, sid
		err = call("POST", "/api/v1/services", body, &out)
	}
	if err != nil {
		var ae *apiError
		if errors.As(err, &ae) && ae.Details["code"] == "license_ack_required" {
			return fmt.Errorf("%s\nre-run with --accept-license after reviewing the license", ae.Message)
		}
		return err
	}
	fmt.Println("service:   ", out["service_id"])
	if kind == "external" {
		fmt.Println("hosted model added; the gateway registers it within a few seconds (byrgi status", out["service_id"].(string)+")")
		return nil
	}
	fmt.Println("deployment:", out["deployment_id"])
	if k, ok := out["api_key"]; ok {
		fmt.Println("api key:   ", k, "(shown once; stored as secret", out["api_key_secret"].(string)+")")
	}
	fmt.Printf("follow progress: byrgi status %v\n", out["service_id"])
	return nil
}

func services(args []string) error {
	fs := flag.NewFlagSet("services", flag.ExitOnError)
	project := fs.String("project", "", "filter by project")
	fs.Parse(args) //nolint:errcheck
	var ss []svc
	if err := call("GET", "/api/v1/services?project="+*project, nil, &ss); err != nil {
		return err
	}
	var rows [][]string
	for _, s := range ss {
		rows = append(rows, []string{s.ID, s.Project + "/" + s.Environment, s.Name, s.Kind, s.ServerName, s.Status, s.Endpoint})
	}
	table("ID\tPROJECT\tNAME\tKIND\tSERVER\tSTATUS\tENDPOINT", rows)
	return nil
}

func status(args []string) error {
	if len(args) != 1 {
		return errors.New("usage: byrgi status SERVICE_ID")
	}
	var s struct {
		svc
		Deployments []struct {
			ID, Phase, Message string
			Version            int
			FailureReason      string  `json:"failure_reason"`
			Progress           float64 `json:"progress"`
			CreatedAt          string  `json:"created_at"`
		}
	}
	if err := call("GET", "/api/v1/services/"+args[0], nil, &s); err != nil {
		return err
	}
	fmt.Printf("%s/%s  %s  (%s on %s)  status: %s\n", s.Project, s.Environment, s.Name, s.Kind, s.ServerName, s.Status)
	if s.Endpoint != "" {
		fmt.Println("endpoint:", s.Endpoint)
	}
	fmt.Println()
	var rows [][]string
	for _, d := range s.Deployments {
		phase := d.Phase
		if d.Phase == "downloading" {
			phase = fmt.Sprintf("downloading %.0f%%", d.Progress*100)
		}
		if d.FailureReason != "" {
			phase += " (" + d.FailureReason + ")"
		}
		rows = append(rows, []string{d.ID, fmt.Sprintf("v%d", d.Version), phase, d.CreatedAt})
	}
	table("DEPLOYMENT\tRELEASE\tPHASE\tCREATED", rows)
	if len(s.Deployments) > 0 {
		var d struct {
			Events []struct{ Phase, Message string }
		}
		if err := call("GET", "/api/v1/deployments/"+s.Deployments[0].ID, nil, &d); err == nil {
			fmt.Println("\nlatest deployment events:")
			for _, e := range d.Events {
				fmt.Printf("  [%s] %s\n", e.Phase, strings.ReplaceAll(e.Message, "\n", "\n      "))
			}
		}
	}
	return nil
}

func simplePost(args []string, action string) error {
	if len(args) != 1 {
		return fmt.Errorf("usage: byrgi %s SERVICE_ID", action)
	}
	var out map[string]any
	if err := call("POST", "/api/v1/services/"+args[0]+"/"+action, map[string]any{}, &out); err != nil {
		return err
	}
	fmt.Println(action, "requested:", out)
	return nil
}

func inspectModel(args []string) error {
	if len(args) != 1 {
		return errors.New("usage: byrgi inspect-model OWNER/MODEL")
	}
	var m map[string]any
	if err := call("GET", "/api/v1/models/inspect?repo="+args[0], nil, &m); err != nil {
		return err
	}
	fmt.Printf("repo:            %v @ %v\nlicense:         %v (gated: %v, needs ack: %v)\nweights:         %s\nest. VRAM:       %s\ndownload:        %s in %v files\n",
		m["repo"], m["commit"], m["license"], m["gated"], m["needs_license_ack"], gib(m["weights_bytes"]), gib(m["est_vram_bytes"]), gib(m["total_bytes"]), m["files"])
	return nil
}
