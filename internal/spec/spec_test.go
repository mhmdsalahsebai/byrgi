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

func TestRequestTimeout(t *testing.T) {
	if EffectiveRequestTimeout(0) != DefaultRequestTimeout || EffectiveRequestTimeout(90) != 90 {
		t.Fatal("effective timeout")
	}
	v := VLLM{HFRepo: "Qwen/Qwen2.5-7B-Instruct"}
	v.ApplyDefaults("llm")
	for _, bad := range []int{-1, MaxRequestTimeout + 1} {
		v.RequestTimeout = bad
		if err := v.Validate(); err == nil {
			t.Fatalf("request_timeout %d accepted", bad)
		}
	}
	v.RequestTimeout = 120
	if err := v.Validate(); err != nil {
		t.Fatal(err)
	}
	e := External{Provider: "openai", Model: "gpt-4.1-mini", KeySecret: "OPENAI_API_KEY", RequestTimeout: -5}
	if err := e.Validate(); err == nil {
		t.Fatal("negative request_timeout accepted for a hosted model")
	}
}
