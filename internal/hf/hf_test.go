package hf

import (
	"context"
	"crypto/sha1" //nolint:gosec
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
)

func fakeHub(t *testing.T, files map[string][]byte, corrupt string) (*httptest.Server, *int) {
	t.Helper()
	rangeRequests := 0
	mux := http.NewServeMux()
	mux.HandleFunc("/api/models/acme/tiny/revision/main", func(w http.ResponseWriter, r *http.Request) {
		var sib []map[string]any
		for name, body := range files {
			h := sha1.New() //nolint:gosec
			fmt.Fprintf(h, "blob %d\x00", len(body))
			h.Write(body)
			s := map[string]any{"rfilename": name, "size": len(body), "blobId": hex.EncodeToString(h.Sum(nil))}
			if strings.HasSuffix(name, ".safetensors") {
				sum := sha256.Sum256(body)
				s["lfs"] = map[string]any{"sha256": hex.EncodeToString(sum[:]), "size": len(body)}
			}
			sib = append(sib, s)
		}
		json.NewEncoder(w).Encode(map[string]any{ //nolint:errcheck
			"sha": "abc123", "gated": false,
			"cardData": map[string]any{"license": "llama3"},
			"siblings": sib,
		})
	})
	mux.HandleFunc("/acme/tiny/resolve/abc123/", func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(r.URL.Path, "/acme/tiny/resolve/abc123/")
		body, ok := files[name]
		if !ok {
			http.NotFound(w, r)
			return
		}
		if name == corrupt {
			body = append([]byte("X"), body[1:]...)
		}
		if rg := r.Header.Get("Range"); rg != "" {
			rangeRequests++
			start, _ := strconv.Atoi(strings.TrimSuffix(strings.TrimPrefix(rg, "bytes="), "-"))
			w.WriteHeader(http.StatusPartialContent)
			w.Write(body[start:]) //nolint:errcheck
			return
		}
		w.Write(body) //nolint:errcheck
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv, &rangeRequests
}

var tinyFiles = map[string][]byte{
	"config.json":              []byte(`{"architectures":["X"]}`),
	"model.safetensors":        []byte(strings.Repeat("weights!", 1000)),
	"pytorch_model.bin":        []byte("duplicate weights, should be skipped"),
	"tokenizer/tokenizer.json": []byte(`{"v":1}`),
}

func TestInspectFiltersAndLicense(t *testing.T) {
	srv, _ := fakeHub(t, tinyFiles, "")
	c := NewClient("")
	c.Endpoint = srv.URL
	info, err := c.Inspect(context.Background(), "acme/tiny", "")
	if err != nil {
		t.Fatal(err)
	}
	if info.Commit != "abc123" || info.License != "llama3" {
		t.Fatalf("bad info: %+v", info)
	}
	if len(info.Files) != 3 {
		t.Fatalf("expected .bin to be filtered, got %d files", len(info.Files))
	}
	if !info.NeedsLicenseAck() {
		t.Fatal("llama3 license should need acknowledgment")
	}
	if info.WeightsBytes != int64(len(tinyFiles["model.safetensors"])) {
		t.Fatalf("weights bytes = %d", info.WeightsBytes)
	}
}

func TestDownloadResumeAndVerify(t *testing.T) {
	srv, ranges := fakeHub(t, tinyFiles, "")
	c := NewClient("")
	c.Endpoint = srv.URL
	info, err := c.Inspect(context.Background(), "acme/tiny", "main")
	if err != nil {
		t.Fatal(err)
	}
	dir := ModelDir(t.TempDir(), info.Repo, info.Commit)

	// Simulate an interrupted download: half of the weights already on disk.
	w := tinyFiles["model.safetensors"]
	os.MkdirAll(dir, 0o755)                                                         //nolint:errcheck
	os.WriteFile(filepath.Join(dir, "model.safetensors.part"), w[:len(w)/2], 0o644) //nolint:errcheck

	if err := c.Download(context.Background(), info, dir, nil); err != nil {
		t.Fatal(err)
	}
	if *ranges != 1 {
		t.Fatalf("expected 1 resumed range request, got %d", *ranges)
	}
	got, _ := os.ReadFile(filepath.Join(dir, "model.safetensors"))
	if string(got) != string(w) {
		t.Fatal("resumed file content differs")
	}
	if !IsComplete(dir) {
		t.Fatal("complete marker missing")
	}
}

func TestDownloadChecksumMismatch(t *testing.T) {
	srv, _ := fakeHub(t, tinyFiles, "model.safetensors")
	c := NewClient("")
	c.Endpoint = srv.URL
	info, _ := c.Inspect(context.Background(), "acme/tiny", "main")
	dir := ModelDir(t.TempDir(), info.Repo, info.Commit)
	err := c.Download(context.Background(), info, dir, nil)
	if !errors.Is(err, ErrChecksum) {
		t.Fatalf("expected checksum error, got %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, "model.safetensors.part")); !os.IsNotExist(err) {
		t.Fatal("corrupt partial file should be removed")
	}
}

func TestValidRepo(t *testing.T) {
	for s, ok := range map[string]bool{"Qwen/Qwen2.5-7B-Instruct": true, "a/b": true, "../etc": false, "a/b/c": false, "a/..": false, "a b/c": false} {
		if ValidRepo(s) != ok {
			t.Errorf("ValidRepo(%q) != %v", s, ok)
		}
	}
}
