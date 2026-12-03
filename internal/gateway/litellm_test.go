package gateway

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

type recorded struct {
	path string
	auth string
	body map[string]any
}

func fake(t *testing.T, status int, reply string) (*Client, *[]recorded) {
	t.Helper()
	var calls []recorded
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		json.NewDecoder(r.Body).Decode(&body) //nolint:errcheck
		calls = append(calls, recorded{path: r.URL.Path, auth: r.Header.Get("Authorization"), body: body})
		w.WriteHeader(status)
		w.Write([]byte(reply)) //nolint:errcheck
	}))
	t.Cleanup(srv.Close)
	return NewClient(srv.URL+"/", "sk-master"), &calls
}

func TestModelName(t *testing.T) {
	if got := ModelName("demo", "production", "llm"); got != "demo/llm" {
		t.Fatal(got)
	}
	if got := ModelName("demo", "staging", "llm"); got != "demo/staging/llm" {
		t.Fatal(got)
	}
}

func TestHashKeyMatchesLiteLLM(t *testing.T) {
	// LiteLLM stores hashlib.sha256(key.encode()).hexdigest().
	if got := HashKey("sk-1234"); got != "88dc28d0f030c55ed4ab77ed8faf098196cb1c05df778539800c9f1243fe6b4b" {
		t.Fatal(got)
	}
}

func TestGenerateKeyNeverSendsEmptyModelList(t *testing.T) {
	c, calls := fake(t, 200, `{"key":"sk-x"}`)
	err := c.GenerateKey(context.Background(), KeyRequest{Key: "sk-byrgi-abc", Alias: "demo/k", Limits: Limits{RPM: 10}})
	if err != nil {
		t.Fatal(err)
	}
	got := (*calls)[0]
	if got.path != "/key/generate" || got.auth != "Bearer sk-master" {
		t.Fatalf("%+v", got)
	}
	models := got.body["models"].([]any)
	if len(models) != 1 || models[0] != NoModels {
		t.Fatalf("models = %v; an empty list would grant every model", models)
	}
	if got.body["rpm_limit"].(float64) != 10 || got.body["tpm_limit"] != nil {
		t.Fatalf("limits = %v", got.body)
	}
}

func TestUpdateKeyModels(t *testing.T) {
	c, calls := fake(t, 200, `{}`)
	if err := c.UpdateKeyModels(context.Background(), "abc", []string{"demo/llm"}); err != nil {
		t.Fatal(err)
	}
	b := (*calls)[0].body
	if b["key"] != "abc" || len(b["models"].([]any)) != 2 {
		t.Fatalf("%v", b)
	}
}

func TestListModelsOnlyByrgi(t *testing.T) {
	c, _ := fake(t, 200, `{"data":[
		{"model_name":"demo/llm","model_info":{"id":"s1","byrgi":true,"byrgi_hash":"h1"}},
		{"model_name":"gpt-4o","model_info":{"id":"x"}}]}`)
	ms, err := c.ListModels(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(ms) != 1 || ms[0].ID != "s1" || ms[0].Hash != "h1" {
		t.Fatalf("%+v", ms)
	}
}

func TestDeleteMissingIsNotAnError(t *testing.T) {
	c, _ := fake(t, 400, `{"error":{"message":"Model with id=s1 not found in db"}}`)
	if err := c.DeleteModel(context.Background(), "s1"); err != nil {
		t.Fatal(err)
	}
	c, _ = fake(t, 500, `boom`)
	if err := c.DeleteModel(context.Background(), "s1"); err == nil {
		t.Fatal("want error")
	}
}

func TestAddHostedModel(t *testing.T) {
	c, calls := fake(t, 200, `{}`)
	err := c.AddModel(context.Background(), Model{ID: "svc1", Name: "demo/claude", Upstream: "anthropic/claude-sonnet-5-5", Served: "claude-sonnet-5-5", APIKey: "sk-ant"})
	if err != nil {
		t.Fatal(err)
	}
	p := (*calls)[0].body["litellm_params"].(map[string]any)
	if p["model"] != "anthropic/claude-sonnet-5-5" || p["api_key"] != "sk-ant" {
		t.Fatalf("params %v", p)
	}
	if _, ok := p["api_base"]; ok {
		t.Fatal("api_base must be omitted so LiteLLM uses the provider default")
	}
}

func TestAddModelTimeout(t *testing.T) {
	c, calls := fake(t, 200, `{}`)
	if err := c.AddModel(context.Background(), Model{ID: "svc1", Name: "demo/llm", Served: "llm", APIBase: "https://llm.example.com/v1", Timeout: 120}); err != nil {
		t.Fatal(err)
	}
	p := (*calls)[0].body["litellm_params"].(map[string]any)
	if p["timeout"] != float64(120) || p["stream_timeout"] != float64(120) {
		t.Fatalf("a stalled upstream must time out: params %v", p)
	}

	c, calls = fake(t, 200, `{}`)
	if err := c.AddModel(context.Background(), Model{ID: "svc1", Name: "demo/llm", Served: "llm"}); err != nil {
		t.Fatal(err)
	}
	p = (*calls)[0].body["litellm_params"].(map[string]any)
	if _, ok := p["timeout"]; ok {
		t.Fatalf("zero timeout must be omitted: params %v", p)
	}
}
