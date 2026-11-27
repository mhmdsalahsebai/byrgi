package spec

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestAgentRenderConfig(t *testing.T) {
	a := &Agent{Instruction: "Triage issues.", Model: "llm", MCP: "mcp", Tools: []string{"list_issues"}, APIKeySecret: "AGENT_BOT_TOKEN"}
	a.ApplyDefaults()
	if err := a.Validate(); err != nil {
		t.Fatal(err)
	}
	raw, err := a.RenderConfig(AgentWiring{ModelBaseURL: "http://llm:8000/v1", ModelName: "llm", MCPURL: "http://mcp:8811/mcp"})
	if err != nil {
		t.Fatal(err)
	}
	var cfg map[string]any
	if err := json.Unmarshal(raw, &cfg); err != nil {
		t.Fatal(err)
	}
	if cfg["permissions"] == nil {
		t.Error("auto approval should allow all (allowlisted) tools")
	}
	s := string(raw)
	for _, want := range []string{`"token_key": "BYRGI_MODEL_API_KEY"`, `"allow_private_ips": true`, `Bearer ${env.BYRGI_MCP_TOKEN}`, `"list_issues"`, `"max_iterations": 30`} {
		if !strings.Contains(s, want) {
			t.Errorf("config lacks %s:\n%s", want, s)
		}
	}

	a.ToolApproval, a.MCP, a.Tools = "client", "", nil
	raw, _ = a.RenderConfig(AgentWiring{ModelBaseURL: "http://llm:8000/v1", ModelName: "llm"})
	if strings.Contains(string(raw), "permissions") || strings.Contains(string(raw), "toolsets") {
		t.Errorf("client approval without a gateway should have no permissions or toolsets:\n%s", raw)
	}
}

func TestAgentValidate(t *testing.T) {
	bad := []Agent{
		{Model: "llm"},                                           // no instruction
		{Instruction: "x", Model: "LLM"},                         // bad model name
		{Instruction: "x", Model: "llm", Tools: []string{"a"}},   // tools without gateway
		{Instruction: "x", Model: "llm", ToolApproval: "always"}, // unknown approval
	}
	for i, a := range bad {
		a.ApplyDefaults()
		if a.Validate() == nil {
			t.Errorf("case %d should fail", i)
		}
	}
}

func TestMCPGatewayValidate(t *testing.T) {
	g := &MCPGateway{Servers: []MCPServer{{Name: "github-official", Secrets: map[string]string{"github.personal_access_token": "GITHUB_TOKEN"}}}}
	g.ApplyDefaults()
	if err := g.Validate(); err != nil {
		t.Fatal(err)
	}
	g.Servers = append(g.Servers, MCPServer{Name: "github-official"})
	if g.Validate() == nil {
		t.Error("duplicate server should fail")
	}
	g.Servers = []MCPServer{{Name: "x", Secrets: map[string]string{"x.key": "lower_case"}}}
	if g.Validate() == nil {
		t.Error("project secret names are upper case")
	}
}
