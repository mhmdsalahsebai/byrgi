package spec

import "testing"

func TestAppValidate(t *testing.T) {
	ok := App{Image: "ghcr.io/open-webui/open-webui:main", Port: 8080, Domain: "chat.example.com",
		Env: map[string]string{"FOO": "1"}, Secrets: map[string]string{"TOKEN": "MY_TOKEN"}}
	if err := ok.Validate(); err != nil {
		t.Fatal(err)
	}
	bad := App{Image: "", Domain: "not a domain", Env: map[string]string{"1X": "a"}}
	if err := bad.Validate(); err == nil {
		t.Fatal("expected errors")
	}
}

func TestVLLMValidate(t *testing.T) {
	v := VLLM{HFRepo: "Qwen/Qwen2.5-7B-Instruct"}
	v.ApplyDefaults("llm")
	if err := v.Validate(); err != nil {
		t.Fatal(err)
	}
	if v.ServedModelName != "llm" || v.Image != DefaultVLLMImage {
		t.Fatalf("defaults not applied: %+v", v)
	}
	v.ExtraArgs = []string{"--api-key=leak"}
	if err := v.Validate(); err == nil {
		t.Fatal("expected managed flag to be rejected")
	}
}
