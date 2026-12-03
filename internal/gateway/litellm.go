// Package gateway connects Byrgi to the LiteLLM proxy, the OpenAI-compatible
// gateway in front of every deployed model. LiteLLM does auth, rate limits,
// budgets and spend logging; Byrgi owns which models and keys exist and keeps
// LiteLLM in sync with that (see Reconciler).
//
// Only a small, stable part of the LiteLLM admin API is used, so swapping the
// gateway means re-implementing this file.
package gateway

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// NoModels is always in a key's model list. LiteLLM treats an empty list as
// "every model", so a project without models must still have a non-empty list.
const NoModels = "byrgi-no-models"

// Client talks to the LiteLLM admin API with the master key.
type Client struct {
	URL       string // e.g. http://litellm:4000
	MasterKey string
	HTTP      *http.Client
}

func NewClient(url, masterKey string) *Client {
	return &Client{URL: strings.TrimRight(url, "/"), MasterKey: masterKey, HTTP: &http.Client{Timeout: 20 * time.Second}}
}

// HashKey is how LiteLLM stores a virtual key (sha256 hex of the raw key).
func HashKey(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

// APIError is a non-2xx answer from LiteLLM.
type APIError struct {
	Status int
	Body   string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("gateway: HTTP %d: %s", e.Status, truncate(e.Body, 300))
}

func (c *Client) do(ctx context.Context, method, path string, in, out any) error {
	var body io.Reader
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.URL+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.MasterKey)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return fmt.Errorf("gateway: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if resp.StatusCode/100 != 2 {
		return &APIError{Status: resp.StatusCode, Body: string(raw)}
	}
	if out != nil && len(raw) > 0 {
		if err := json.Unmarshal(raw, out); err != nil {
			return fmt.Errorf("gateway: decode %s: %w", path, err)
		}
	}
	return nil
}

// Health checks that LiteLLM is up and the master key works.
func (c *Client) Health(ctx context.Context) error {
	return c.do(ctx, http.MethodGet, "/v1/models", nil, nil)
}

// ---------- models ----------

// Model is one deployment registered in LiteLLM.
type Model struct {
	ID      string // model_info.id; Byrgi uses the service ID
	Name    string // public model name clients send, e.g. demo/llm
	APIBase string // upstream base URL, e.g. https://llm.example.com/v1; empty = the provider's default
	APIKey  string // upstream key (the vLLM --api-key, or a provider key)
	Served  string // model name the upstream expects
	// Upstream is the full LiteLLM model string for hosted providers, e.g.
	// "anthropic/claude-sonnet-5-5". Empty means an OpenAI-compatible
	// upstream serving Served (vLLM).
	Upstream string
	Hash     string // Byrgi config hash, stored in model_info to detect drift
	// Timeout (seconds) fails a request the upstream does not answer, so a
	// stalled model returns an error instead of hanging the client. 0 leaves
	// LiteLLM's default (6000 s).
	Timeout int
}

type modelInfo struct {
	ID        string `json:"id"`
	Byrgi     bool   `json:"byrgi,omitempty"`
	ByrgiHash string `json:"byrgi_hash,omitempty"`
}

// AddModel registers m. LiteLLM must run with STORE_MODEL_IN_DB=True.
func (c *Client) AddModel(ctx context.Context, m Model) error {
	params := map[string]any{"model": "openai/" + m.Served} // vLLM speaks the OpenAI API
	if m.Upstream != "" {
		params["model"] = m.Upstream
	}
	if m.APIBase != "" {
		params["api_base"] = m.APIBase
	}
	if m.APIKey != "" {
		params["api_key"] = m.APIKey
	}
	if m.Timeout > 0 {
		// LiteLLM uses stream_timeout for streaming requests and timeout otherwise.
		params["timeout"] = m.Timeout
		params["stream_timeout"] = m.Timeout
	}
	return c.do(ctx, http.MethodPost, "/model/new", map[string]any{
		"model_name":     m.Name,
		"litellm_params": params,
		"model_info":     modelInfo{ID: m.ID, Byrgi: true, ByrgiHash: m.Hash},
	}, nil)
}

// DeleteModel removes a model by its ID. A missing model is not an error.
func (c *Client) DeleteModel(ctx context.Context, id string) error {
	err := c.do(ctx, http.MethodPost, "/model/delete", map[string]string{"id": id}, nil)
	if isNotFound(err) {
		return nil
	}
	return err
}

// RegisteredModel is what ListModels returns for models Byrgi created.
type RegisteredModel struct {
	ID, Name, Hash string
}

// ListModels returns the models Byrgi registered (others are ignored).
func (c *Client) ListModels(ctx context.Context) ([]RegisteredModel, error) {
	var out struct {
		Data []struct {
			ModelName string    `json:"model_name"`
			ModelInfo modelInfo `json:"model_info"`
		} `json:"data"`
	}
	if err := c.do(ctx, http.MethodGet, "/model/info", nil, &out); err != nil {
		// LiteLLM answers 500 "LLM Model List not loaded" while it has no models.
		var e *APIError
		if errors.As(err, &e) && strings.Contains(e.Body, "Model List not loaded") {
			return nil, nil
		}
		return nil, err
	}
	var ms []RegisteredModel
	for _, d := range out.Data {
		if d.ModelInfo.Byrgi && d.ModelInfo.ID != "" {
			ms = append(ms, RegisteredModel{ID: d.ModelInfo.ID, Name: d.ModelName, Hash: d.ModelInfo.ByrgiHash})
		}
	}
	return ms, nil
}

// ---------- keys ----------

// Limits are enforced by LiteLLM per key. Zero values mean "no limit".
type Limits struct {
	RPM            int     `json:"rpm_limit,omitempty"`
	TPM            int     `json:"tpm_limit,omitempty"`
	MaxParallel    int     `json:"max_parallel_requests,omitempty"`
	MaxBudget      float64 `json:"max_budget,omitempty"`
	BudgetDuration string  `json:"budget_duration,omitempty"`
}

type KeyRequest struct {
	Key      string            // raw key, generated by Byrgi (must start with sk-)
	Alias    string            // shown in LiteLLM's UI
	Models   []string          // public model names the key may call
	Limits   Limits            //
	Expires  *time.Time        // nil = never
	Metadata map[string]string // e.g. byrgi_project, byrgi_key_id
}

func modelList(models []string) []string {
	return append([]string{NoModels}, models...)
}

// GenerateKey creates a virtual key with the given raw value.
func (c *Client) GenerateKey(ctx context.Context, k KeyRequest) error {
	body := map[string]any{
		"key":       k.Key,
		"key_alias": k.Alias,
		"models":    modelList(k.Models),
		"metadata":  k.Metadata,
	}
	addLimits(body, k.Limits)
	if k.Expires != nil {
		d := time.Until(*k.Expires)
		if d < time.Minute {
			return fmt.Errorf("expiry must be in the future")
		}
		body["duration"] = fmt.Sprintf("%ds", int(d.Seconds()))
	}
	return c.do(ctx, http.MethodPost, "/key/generate", body, nil)
}

func addLimits(body map[string]any, l Limits) {
	// Explicit nulls clear a limit on update; LiteLLM reads null as "no limit".
	set := func(k string, v any, zero bool) {
		if zero {
			body[k] = nil
		} else {
			body[k] = v
		}
	}
	set("rpm_limit", l.RPM, l.RPM == 0)
	set("tpm_limit", l.TPM, l.TPM == 0)
	set("max_parallel_requests", l.MaxParallel, l.MaxParallel == 0)
	set("max_budget", l.MaxBudget, l.MaxBudget == 0)
	set("budget_duration", l.BudgetDuration, l.BudgetDuration == "")
}

// UpdateKeyModels replaces the model list of the key with this hash.
func (c *Client) UpdateKeyModels(ctx context.Context, tokenHash string, models []string) error {
	return c.do(ctx, http.MethodPost, "/key/update", map[string]any{"key": tokenHash, "models": modelList(models)}, nil)
}

// UpdateKeyLimits replaces the limits of the key with this hash.
func (c *Client) UpdateKeyLimits(ctx context.Context, tokenHash string, l Limits) error {
	body := map[string]any{"key": tokenHash}
	addLimits(body, l)
	return c.do(ctx, http.MethodPost, "/key/update", body, nil)
}

// DeleteKey revokes the key with this hash. A missing key is not an error.
func (c *Client) DeleteKey(ctx context.Context, tokenHash string) error {
	err := c.do(ctx, http.MethodPost, "/key/delete", map[string]any{"keys": []string{tokenHash}}, nil)
	if isNotFound(err) {
		return nil
	}
	return err
}

func isNotFound(err error) bool {
	e, ok := err.(*APIError)
	if !ok {
		return false
	}
	if e.Status == http.StatusNotFound {
		return true
	}
	b := strings.ToLower(e.Body)
	return e.Status == http.StatusBadRequest && (strings.Contains(b, "not found") || strings.Contains(b, "does not exist"))
}

func truncate(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
