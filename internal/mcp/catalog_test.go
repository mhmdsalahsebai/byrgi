package mcp

import (
	"strings"
	"testing"
)

const doc = `{"registry": {
 "github-official": {"title": "GitHub Official", "type": "server", "image": "ghcr.io/github/github-mcp-server@sha256:abc",
   "tools": [{"name": "list_issues"}, {"name": "create_issue"}],
   "secrets": [{"name": "github.personal_access_token", "env": "GITHUB_PERSONAL_ACCESS_TOKEN"}],
   "metadata": {"category": "devops"}},
 "couchbase": {"title": "Couchbase", "type": "server", "image": "mcp/couchbase",
   "config": [{"name": "couchbase", "properties": [{"Name": "cb_username", "Schema": {"description": "user"}}, {"Name": "cb_unused"}]}],
   "env": [{"name": "CB_USERNAME", "value": "{{couchbase.cb_username}}"}]},
 "context7": {"title": "Context7", "type": "remote", "remote": {"url": "https://mcp.context7.com/mcp"}}
}}`

func TestParseAndCheck(t *testing.T) {
	servers, err := Parse(strings.NewReader(doc))
	if err != nil {
		t.Fatal(err)
	}
	gh := servers["github-official"]
	if !gh.Supported || len(gh.Tools) != 2 || gh.Tools[0] != "create_issue" {
		t.Fatalf("github: %+v", gh)
	}
	if servers["context7"].Supported {
		t.Error("remote servers are not supported yet")
	}
	if err := Check(gh, []string{"list_issues"}, map[string]string{"github.personal_access_token": "GITHUB_TOKEN"}, nil); err != nil {
		t.Errorf("valid entry: %v", err)
	}
	if err := Check(gh, []string{"delete_repo"}, map[string]string{"github.personal_access_token": "GITHUB_TOKEN"}, nil); err == nil {
		t.Error("unknown tool should fail")
	}
	if err := Check(gh, nil, nil, nil); err == nil || !strings.Contains(err.Error(), "needs secret github.personal_access_token") {
		t.Errorf("missing secret: %v", err)
	}

	cb := servers["couchbase"]
	if len(cb.Settings) != 2 || !cb.Settings[0].Required || cb.Settings[1].Required {
		t.Fatalf("settings: %+v", cb.Settings)
	}
	if err := Check(cb, nil, nil, nil); err == nil {
		t.Error("required setting missing should fail")
	}
	if err := Check(cb, nil, nil, map[string]string{"cb_username": "app"}); err != nil {
		t.Error(err)
	}
	if err := Check(servers["context7"], nil, nil, nil); err == nil {
		t.Error("unsupported server should fail")
	}
}
