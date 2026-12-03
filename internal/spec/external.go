package spec

import (
	"errors"
	"fmt"
	"sort"
	"strings"
)

// External is a hosted model (OpenAI, Anthropic, ...) served through the
// gateway. Nothing runs on a node: LiteLLM calls the provider with the
// project's key, so project API keys, budgets and usage work the same as for
// self-hosted models.
type External struct {
	Provider string `json:"provider"`           // see Providers
	Model    string `json:"model"`              // the provider's model id, e.g. gpt-4.1-mini
	APIBase  string `json:"api_base,omitempty"` // required for "openai-compatible", optional otherwise
	// KeySecret names the project secret holding the provider API key. It
	// belongs to the user (never generated or deleted by Byrgi).
	KeySecret string `json:"key_secret,omitempty"`
	// RequestTimeout: see VLLM.RequestTimeout.
	RequestTimeout int `json:"request_timeout,omitempty"`
}

// Provider describes a hosted provider LiteLLM can call.
type Provider struct {
	ID           string `json:"id"`
	Label        string `json:"label"`
	LiteLLM      string `json:"-"`          // LiteLLM model prefix
	KeySecret    string `json:"key_secret"` // suggested secret name
	NeedsBase    bool   `json:"needs_base"` // api_base is required
	NeedsKey     bool   `json:"needs_key"`  // key secret is required
	ExampleModel string `json:"example_model"`
}

// Providers are the hosted providers Byrgi offers. All of them speak through
// LiteLLM, which translates to each provider's API.
var Providers = map[string]Provider{
	"openai":            {ID: "openai", Label: "OpenAI", LiteLLM: "openai", KeySecret: "OPENAI_API_KEY", NeedsKey: true, ExampleModel: "gpt-4.1-mini"},
	"anthropic":         {ID: "anthropic", Label: "Anthropic", LiteLLM: "anthropic", KeySecret: "ANTHROPIC_API_KEY", NeedsKey: true, ExampleModel: "claude-sonnet-5-5"},
	"gemini":            {ID: "gemini", Label: "Google Gemini", LiteLLM: "gemini", KeySecret: "GEMINI_API_KEY", NeedsKey: true, ExampleModel: "gemini-2.5-flash"},
	"mistral":           {ID: "mistral", Label: "Mistral", LiteLLM: "mistral", KeySecret: "MISTRAL_API_KEY", NeedsKey: true, ExampleModel: "mistral-small-latest"},
	"groq":              {ID: "groq", Label: "Groq", LiteLLM: "groq", KeySecret: "GROQ_API_KEY", NeedsKey: true, ExampleModel: "llama-3.3-70b-versatile"},
	"deepseek":          {ID: "deepseek", Label: "DeepSeek", LiteLLM: "deepseek", KeySecret: "DEEPSEEK_API_KEY", NeedsKey: true, ExampleModel: "deepseek-chat"},
	"xai":               {ID: "xai", Label: "xAI", LiteLLM: "xai", KeySecret: "XAI_API_KEY", NeedsKey: true, ExampleModel: "grok-4"},
	"together":          {ID: "together", Label: "Together AI", LiteLLM: "together_ai", KeySecret: "TOGETHER_API_KEY", NeedsKey: true, ExampleModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo"},
	"fireworks":         {ID: "fireworks", Label: "Fireworks AI", LiteLLM: "fireworks_ai", KeySecret: "FIREWORKS_API_KEY", NeedsKey: true, ExampleModel: "accounts/fireworks/models/llama-v3p3-70b-instruct"},
	"openrouter":        {ID: "openrouter", Label: "OpenRouter", LiteLLM: "openrouter", KeySecret: "OPENROUTER_API_KEY", NeedsKey: true, ExampleModel: "openai/gpt-4.1-mini"},
	"openai-compatible": {ID: "openai-compatible", Label: "Other OpenAI-compatible API", LiteLLM: "openai", KeySecret: "LLM_API_KEY", NeedsBase: true, ExampleModel: "my-model"},
}

// ProviderList returns Providers sorted for display (OpenAI-compatible last).
func ProviderList() []Provider {
	out := make([]Provider, 0, len(Providers))
	for _, p := range Providers {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool {
		if (out[i].ID == "openai-compatible") != (out[j].ID == "openai-compatible") {
			return out[j].ID == "openai-compatible"
		}
		return out[i].Label < out[j].Label
	})
	return out
}

// LiteLLMModel is the litellm_params.model string, e.g. "anthropic/claude-sonnet-5-5".
func (e *External) LiteLLMModel() string {
	return Providers[e.Provider].LiteLLM + "/" + e.Model
}

func (e *External) Validate() error {
	var errs []error
	p, ok := Providers[e.Provider]
	if !ok {
		errs = append(errs, fmt.Errorf("unknown provider %q", e.Provider))
	}
	if strings.TrimSpace(e.Model) == "" || strings.ContainsAny(e.Model, " \t\n") || len(e.Model) > 200 {
		errs = append(errs, errors.New("model is required (the provider's model id, no spaces)"))
	}
	if e.APIBase != "" && !validBaseURL(e.APIBase) {
		errs = append(errs, errors.New("api_base must be an http(s) URL"))
	}
	if ok && p.NeedsBase && e.APIBase == "" {
		errs = append(errs, errors.New("api_base is required for an OpenAI-compatible provider"))
	}
	if ok && p.NeedsKey && e.KeySecret == "" {
		errs = append(errs, fmt.Errorf("key_secret is required (the project secret holding your %s API key)", p.Label))
	}
	if e.KeySecret != "" && !secretRe.MatchString(e.KeySecret) {
		errs = append(errs, fmt.Errorf("invalid secret name %q", e.KeySecret))
	}
	if err := validateRequestTimeout(e.RequestTimeout); err != nil {
		errs = append(errs, err)
	}
	return errors.Join(errs...)
}
