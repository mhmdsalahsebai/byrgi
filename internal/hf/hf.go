// Package hf reads model metadata from a model hub (Hugging Face, an
// HF-compatible mirror, or ModelScope) and downloads model weights with
// resume and checksum verification.
//
// LFS files (weights) are verified against their SHA-256; small git files
// (configs, tokenizers) against their git blob SHA-1. Downloads are pinned to
// the resolved commit so every file comes from the same revision.
package hf

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"time"
)

const DefaultEndpoint = "https://huggingface.co"

// ModelScopeEndpoint is the default ModelScope hub.
const ModelScopeEndpoint = "https://modelscope.cn"

// Hub selects the metadata and download API a Client speaks.
type Hub string

const (
	HubHuggingFace Hub = ""           // Hugging Face or any HF-compatible mirror
	HubModelScope  Hub = "modelscope" // modelscope.cn
)

type Client struct {
	Endpoint string
	Hub      Hub
	Token    string // optional, for gated/private repos
	HTTP     *http.Client
}

// NewModelScopeClient returns a client for ModelScope.
func NewModelScopeClient(token string) *Client {
	return &Client{Endpoint: ModelScopeEndpoint, Hub: HubModelScope, Token: token, HTTP: &http.Client{Timeout: 0}}
}

// DefaultRevision is the branch used when none is given.
func (c *Client) DefaultRevision() string {
	if c.Hub == HubModelScope {
		return "master"
	}
	return "main"
}

func NewClient(token string) *Client {
	return &Client{Endpoint: DefaultEndpoint, Token: token, HTTP: &http.Client{Timeout: 0}}
}

type File struct {
	Name   string `json:"name"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256,omitempty"`  // set for LFS files
	BlobID string `json:"blob_id,omitempty"` // git blob sha1, set for all files
}

type ModelInfo struct {
	Repo         string `json:"repo"`
	Revision     string `json:"revision"` // what the user asked for
	Commit       string `json:"commit"`   // resolved commit SHA
	License      string `json:"license"`
	Gated        bool   `json:"gated"`
	Files        []File `json:"files"`         // files that will be downloaded
	WeightsBytes int64  `json:"weights_bytes"` // total size of weight files
	TotalBytes   int64  `json:"total_bytes"`   // total download size
	EstVRAMBytes int64  `json:"est_vram_bytes"`
}

// restrictedLicenses need explicit acknowledgment before deployment.
var permissiveLicenses = map[string]bool{
	"apache-2.0": true, "mit": true, "bsd-3-clause": true, "bsd-2-clause": true, "cc-by-4.0": true,
}

// NeedsLicenseAck reports whether a license requires explicit user acknowledgment
// (anything that is not a well-known permissive license, including unknown).
func (m *ModelInfo) NeedsLicenseAck() bool {
	return m.Gated || !permissiveLicenses[strings.ToLower(m.License)]
}

type apiModel struct {
	SHA      string          `json:"sha"`
	Gated    json.RawMessage `json:"gated"` // false | "auto" | "manual"
	CardData struct {
		License json.RawMessage `json:"license"` // string or list
	} `json:"cardData"`
	Siblings []apiSibling `json:"siblings"`
}

type apiSibling struct {
	RFilename string   `json:"rfilename"`
	Size      int64    `json:"size"`
	BlobID    string   `json:"blobId"`
	LFS       *lfsInfo `json:"lfs"`
}

type lfsInfo struct {
	SHA256 string `json:"sha256"`
	Size   int64  `json:"size"`
}

// ValidRepo reports whether s looks like "owner/name".
func ValidRepo(s string) bool {
	parts := strings.Split(s, "/")
	if len(parts) != 2 {
		return false
	}
	for _, p := range parts {
		if p == "" || p == "." || p == ".." {
			return false
		}
		for _, r := range p {
			if !(r == '-' || r == '_' || r == '.' || r >= '0' && r <= '9' || r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z') {
				return false
			}
		}
	}
	return true
}

// Inspect fetches metadata for repo at revision (default: the hub's main branch).
func (c *Client) Inspect(ctx context.Context, repo, revision string) (*ModelInfo, error) {
	if !ValidRepo(repo) {
		return nil, fmt.Errorf("invalid model repo %q (want owner/name)", repo)
	}
	if revision == "" || (c.Hub == HubModelScope && revision == "main") {
		revision = c.DefaultRevision()
	}
	if c.Hub == HubModelScope {
		return c.inspectModelScope(ctx, repo, revision)
	}
	u := fmt.Sprintf("%s/api/models/%s/revision/%s?blobs=true", c.Endpoint, repo, url.PathEscape(revision))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return nil, err
	}
	c.auth(req)
	ctx2, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	resp, err := c.HTTP.Do(req.WithContext(ctx2))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
		return nil, fmt.Errorf("access to %s denied (gated or private model: set a Hugging Face token)", repo)
	case resp.StatusCode == http.StatusNotFound:
		return nil, fmt.Errorf("model %s@%s not found", repo, revision)
	case resp.StatusCode != http.StatusOK:
		return nil, fmt.Errorf("hugging face API: %s", resp.Status)
	}
	var am apiModel
	if err := json.NewDecoder(io.LimitReader(resp.Body, 32<<20)).Decode(&am); err != nil {
		return nil, fmt.Errorf("decode model info: %w", err)
	}
	return buildInfo(repo, revision, &am)
}

func buildInfo(repo, revision string, am *apiModel) (*ModelInfo, error) {
	info := &ModelInfo{Repo: repo, Revision: revision, Commit: am.SHA}
	info.Gated = len(am.Gated) > 0 && string(am.Gated) != "false"
	info.License = parseLicense(am.CardData.License)

	hasSafetensors := false
	for _, s := range am.Siblings {
		if strings.HasSuffix(s.RFilename, ".safetensors") {
			hasSafetensors = true
			break
		}
	}
	for _, s := range am.Siblings {
		if !wanted(s.RFilename, hasSafetensors) {
			continue
		}
		f := File{Name: s.RFilename, Size: s.Size, BlobID: s.BlobID}
		if s.LFS != nil {
			f.SHA256 = s.LFS.SHA256
			f.Size = s.LFS.Size
		}
		info.Files = append(info.Files, f)
		info.TotalBytes += f.Size
		if isWeight(f.Name) {
			info.WeightsBytes += f.Size
		}
	}
	if info.Commit == "" || len(info.Files) == 0 {
		return nil, errors.New("model has no downloadable files")
	}
	info.EstVRAMBytes = EstimateVRAM(info.WeightsBytes)
	return info, nil
}

// EstimateVRAM is a deliberately rough estimate: weights + 10% runtime
// overhead + 2 GiB minimum KV cache / activations. vLLM fills the rest of
// the reserved GPU memory with KV cache.
func EstimateVRAM(weights int64) int64 {
	return weights + weights/10 + 2<<30
}

func parseLicense(raw json.RawMessage) string {
	if len(raw) == 0 {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) == nil {
		return s
	}
	var list []string
	if json.Unmarshal(raw, &list) == nil && len(list) > 0 {
		return strings.Join(list, ",")
	}
	return ""
}

func isWeight(name string) bool {
	for _, ext := range []string{".safetensors", ".bin", ".pt", ".pth", ".gguf"} {
		if strings.HasSuffix(name, ext) {
			return true
		}
	}
	return false
}

// wanted filters out duplicate weight formats vLLM does not need.
func wanted(name string, hasSafetensors bool) bool {
	if strings.HasPrefix(name, ".") || strings.Contains(name, "/.") {
		return false
	}
	if hasSafetensors {
		if strings.HasPrefix(name, "original/") || strings.HasPrefix(name, "onnx/") {
			return false
		}
		for _, ext := range []string{".bin", ".pt", ".pth", ".gguf", ".onnx", ".h5", ".msgpack", ".ot"} {
			if strings.HasSuffix(name, ext) {
				return false
			}
		}
	}
	return true
}

func (c *Client) auth(req *http.Request) {
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
}

// fileURL returns the resolve URL pinned to a commit.
func (c *Client) fileURL(repo, commit, name string) string {
	if c.Hub == HubModelScope {
		q := url.Values{"Revision": {commit}, "FilePath": {name}}
		return c.Endpoint + "/api/v1/models/" + repo + "/repo?" + q.Encode()
	}
	segs := strings.Split(name, "/")
	for i, s := range segs {
		segs[i] = url.PathEscape(s)
	}
	return c.Endpoint + "/" + repo + "/resolve/" + commit + "/" + path.Join(segs...)
}
