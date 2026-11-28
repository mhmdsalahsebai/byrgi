package drivers

import (
	"os"
	"path/filepath"
	"testing"

	agentv1 "byrgi/gen/agent/v1"
)

func TestLocalWeights(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	os.MkdirAll(filepath.Join(root, "good"), 0o755)                               //nolint:errcheck
	os.WriteFile(filepath.Join(root, "good", "config.json"), []byte("{}"), 0o644) //nolint:errcheck
	os.MkdirAll(filepath.Join(root, "empty"), 0o755)                              //nolint:errcheck
	os.WriteFile(filepath.Join(outside, "config.json"), []byte("{}"), 0o644)      //nolint:errcheck
	os.Symlink(outside, filepath.Join(root, "escape"))                            //nolint:errcheck

	v := &VLLM{LocalDir: root}
	nop := func(agentv1.DeploymentPhase, string, float64) {}
	if dir, err := v.localWeights(&agentv1.VllmSpec{LocalPath: "good"}, nop); err != nil || filepath.Base(dir) != "good" {
		t.Fatal(dir, err)
	}
	for _, p := range []string{"empty", "missing", "escape", "../x"} {
		if _, err := v.localWeights(&agentv1.VllmSpec{LocalPath: p}, nop); err == nil {
			t.Errorf("%s: expected an error", p)
		}
	}
}

func TestS3CacheRepo(t *testing.T) {
	if got := s3CacheRepo("models", "llama/v2"); got != "s3.models/llama_v2" {
		t.Fatal(got)
	}
	if got := s3CacheRepo("models", ""); got != "s3.models/root" {
		t.Fatal(got)
	}
}
