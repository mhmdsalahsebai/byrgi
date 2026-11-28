package hf

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// ModelScope's API is not HF-compatible: model info and the file list are
// separate calls, and every file carries its SHA-256 (git and LFS alike), so
// downloads are verified the same way as Hugging Face weights.

type msEnvelope[T any] struct {
	Code    int    `json:"Code"`
	Message string `json:"Message"`
	Data    T      `json:"Data"`
}

type msModel struct {
	License string `json:"License"`
}

type msFiles struct {
	Files []struct {
		Path          string `json:"Path"`
		Type          string `json:"Type"` // blob | tree
		Size          int64  `json:"Size"`
		Sha256        string `json:"Sha256"`
		Revision      string `json:"Revision"` // last commit touching the file
		CommittedDate int64  `json:"CommittedDate"`
	} `json:"Files"`
}

func (c *Client) msGet(ctx context.Context, path string, q url.Values, out any) error {
	u := c.Endpoint + path
	if len(q) > 0 {
		u += "?" + q.Encode()
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return err
	}
	c.auth(req)
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusForbidden && isRateLimited(resp):
		return errors.New("ModelScope is rate limiting requests from this address; try again in a few minutes, or set a ModelScope token")
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
		return errors.New("access denied (private model: set a ModelScope token)")
	case resp.StatusCode == http.StatusNotFound:
		return errNotFound
	case resp.StatusCode != http.StatusOK:
		return fmt.Errorf("modelscope API: %s", resp.Status)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 32<<20)).Decode(out)
}

var errNotFound = errors.New("not found")

// isRateLimited spots ModelScope's throttling answer, a 403 whose body says
// "操作过于频繁" ("too many requests").
func isRateLimited(resp *http.Response) bool {
	var body struct {
		Code    int64  `json:"Code"`
		Message string `json:"Message"`
	}
	json.NewDecoder(io.LimitReader(resp.Body, 4096)).Decode(&body) //nolint:errcheck
	return strings.Contains(body.Message, "频繁") || strings.Contains(strings.ToLower(body.Message), "too many") || strings.Contains(strings.ToLower(body.Message), "frequent")
}

func (c *Client) inspectModelScope(ctx context.Context, repo, revision string) (*ModelInfo, error) {
	var m msEnvelope[msModel]
	if err := c.msGet(ctx, "/api/v1/models/"+repo, nil, &m); err != nil {
		if errors.Is(err, errNotFound) {
			return nil, fmt.Errorf("model %s not found on ModelScope", repo)
		}
		return nil, fmt.Errorf("%s: %w", repo, err)
	}
	var fs msEnvelope[msFiles]
	err := c.msGet(ctx, "/api/v1/models/"+repo+"/repo/files", url.Values{"Revision": {revision}, "Recursive": {"true"}}, &fs)
	if errors.Is(err, errNotFound) || (err == nil && fs.Code != 0 && fs.Code != 200) {
		return nil, fmt.Errorf("model %s@%s not found on ModelScope", repo, revision)
	}
	if err != nil {
		return nil, fmt.Errorf("%s: %w", repo, err)
	}
	// The newest commit touching any file pins the whole snapshot.
	am := &apiModel{}
	var newest int64
	for _, f := range fs.Data.Files {
		if f.Type != "blob" {
			continue
		}
		if f.CommittedDate >= newest {
			newest, am.SHA = f.CommittedDate, f.Revision
		}
		sib := apiSibling{RFilename: f.Path, Size: f.Size}
		if f.Sha256 != "" {
			sib.LFS = &lfsInfo{SHA256: f.Sha256, Size: f.Size}
		}
		am.Siblings = append(am.Siblings, sib)
	}
	licenseJSON, _ := json.Marshal(m.Data.License)
	am.CardData.License = licenseJSON
	// A user-given commit pins exactly that commit.
	if isCommit(revision) {
		am.SHA = revision
	}
	return buildInfo(repo, revision, am)
}

func isCommit(s string) bool {
	if len(s) != 40 {
		return false
	}
	for _, r := range s {
		if !(r >= '0' && r <= '9' || r >= 'a' && r <= 'f') {
			return false
		}
	}
	return true
}
