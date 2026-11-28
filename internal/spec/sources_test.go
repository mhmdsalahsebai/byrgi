package spec

import "testing"

func TestVLLMSources(t *testing.T) {
	ok := []VLLM{
		{HFRepo: "Qwen/Qwen2.5-0.5B-Instruct"},
		{Source: SourceHuggingFace, HFRepo: "a/b", HFEndpoint: "https://hf-mirror.com"},
		{Source: SourceModelScope, HFRepo: "Qwen/Qwen2.5-0.5B-Instruct"},
		{Source: SourceLocal, LocalPath: "finetunes/llama-v2"},
		{Source: SourceS3, S3: &S3Source{URL: "s3://models/llama/v2", Endpoint: "http://minio:9000", AccessKeySecret: "S3_KEY", SecretKeySecret: "S3_SECRET"}},
		{Source: SourceS3, S3: &S3Source{URL: "s3://public-models"}},
	}
	for _, v := range ok {
		v.ApplyDefaults("llm")
		if err := v.Validate(); err != nil {
			t.Errorf("%+v: %v", v, err)
		}
	}
	bad := []VLLM{
		{Source: SourceLocal, LocalPath: "../etc"},
		{Source: SourceLocal, LocalPath: "/abs/path"},
		{Source: SourceLocal, LocalPath: "a/../../b"},
		{Source: SourceS3, S3: &S3Source{URL: "https://bucket/x"}},
		{Source: SourceS3, S3: &S3Source{URL: "s3://b/x", AccessKeySecret: "ONLY_ONE"}},
		{Source: SourceS3},
		{Source: SourceModelScope, HFRepo: "a/b", HFEndpoint: "https://x"},
		{Source: "ftp", HFRepo: "a/b"},
	}
	for _, v := range bad {
		v.ApplyDefaults("llm")
		if err := v.Validate(); err == nil {
			t.Errorf("%+v: expected an error", v)
		}
	}
}

func TestModelScopeDefaultRevision(t *testing.T) {
	v := VLLM{Source: SourceModelScope, HFRepo: "a/b"}
	v.ApplyDefaults("llm")
	if v.Revision != "master" {
		t.Fatal(v.Revision)
	}
}

func TestExternal(t *testing.T) {
	e := External{Provider: "anthropic", Model: "claude-sonnet-5-5", KeySecret: "ANTHROPIC_API_KEY"}
	if err := e.Validate(); err != nil || e.LiteLLMModel() != "anthropic/claude-sonnet-5-5" {
		t.Fatal(err, e.LiteLLMModel())
	}
	for _, b := range []External{
		{Provider: "anthropic", Model: "claude"},                          // key required
		{Provider: "openai-compatible", Model: "m"},                       // base required
		{Provider: "nope", Model: "m", KeySecret: "K"},                    // unknown provider
		{Provider: "openai", Model: "gpt 4", KeySecret: "OPENAI_API_KEY"}, // spaces
	} {
		if err := b.Validate(); err == nil {
			t.Errorf("%+v: expected an error", b)
		}
	}
	if err := (&External{Provider: "openai-compatible", Model: "m", APIBase: "http://llm:8000/v1"}).Validate(); err != nil {
		t.Fatal(err)
	}
}
