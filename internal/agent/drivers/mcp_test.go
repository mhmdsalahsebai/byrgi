package drivers

import (
	"slices"
	"testing"
	"time"

	agentv1 "byrgi/gen/agent/v1"
)

func TestGatewayArgs(t *testing.T) {
	args := GatewayArgs(&agentv1.McpGatewaySpec{Servers: []*agentv1.McpServer{
		{Name: "github-official", Tools: []string{"list_issues", "get_issue"}},
		{Name: "duckduckgo"},
	}})
	for _, want := range []string{"--transport=streaming", "--port=8811", "--servers=github-official,duckduckgo",
		"--tools=github-official:list_issues", "--tools=github-official:get_issue", "--tools=duckduckgo:*"} {
		if !slices.Contains(args, want) {
			t.Errorf("missing %s in %v", want, args)
		}
	}
}

func TestToolCallLog(t *testing.T) {
	l := &ToolCallLog{MaxPending: time.Minute}
	t0 := time.Date(2026, 11, 27, 22, 0, 0, 0, time.UTC)
	if got := l.Line(t0, "  - Calling tool search with arguments: object with 2 field(s)"); got != nil {
		t.Fatal("start line should not emit")
	}
	l.Line(t0.Add(time.Second), "  - Calling tool fetch_content with arguments: object with 1 field(s)") // rejected: no result line
	got := l.Line(t0.Add(5*time.Second), "  > Calling tool search took: 5.099319476s")
	if len(got) != 1 || got[0].Tool != "search" || !got[0].Completed || got[0].DurationMs != 5099 || got[0].StartedUnixMs != t0.UnixMilli() {
		t.Fatalf("done: %+v", got)
	}
	if exp := l.Expire(t0.Add(30*time.Second), false); len(exp) != 0 {
		t.Fatalf("too early: %+v", exp)
	}
	exp := l.Expire(t0.Add(2*time.Minute), false)
	if len(exp) != 1 || exp[0].Tool != "fetch_content" || exp[0].Completed {
		t.Fatalf("expired: %+v", exp)
	}
	if l.Line(t0, "- duckduckgo: INFO Processing request") != nil {
		t.Error("server output is ignored")
	}
}
