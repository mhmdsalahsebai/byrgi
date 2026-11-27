package drivers

import (
	"context"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/filters"

	agentv1 "byrgi/gen/agent/v1"
	"byrgi/internal/hf"
)

var commitRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`)

// mountedDirs returns host paths bind-mounted into Byrgi containers.
func (d *Docker) mountedDirs(ctx context.Context) (map[string]bool, error) {
	cs, err := d.C.ContainerList(ctx, container.ListOptions{All: true,
		Filters: filters.NewArgs(filters.Arg("label", LabelManaged+"=true"))})
	if err != nil {
		return nil, err
	}
	used := map[string]bool{}
	for _, c := range cs {
		for _, m := range c.Mounts {
			used[filepath.Clean(m.Source)] = true
		}
	}
	return used, nil
}

// ListCache reports the model revisions in the cache root (layout from
// hf.ModelDir: <root>/<owner>--<name>/<commit>).
func ListCache(ctx context.Context, d *Docker, root string) []*agentv1.CachedModel {
	var used map[string]bool
	if d != nil {
		used, _ = d.mountedDirs(ctx)
	}
	repos, err := os.ReadDir(root)
	if err != nil {
		return nil
	}
	var out []*agentv1.CachedModel
	for _, r := range repos {
		if !r.IsDir() || !strings.Contains(r.Name(), "--") {
			continue
		}
		repo := strings.Replace(r.Name(), "--", "/", 1)
		revs, err := os.ReadDir(filepath.Join(root, r.Name()))
		if err != nil {
			continue
		}
		for _, rev := range revs {
			if !rev.IsDir() {
				continue
			}
			dir := filepath.Join(root, r.Name(), rev.Name())
			out = append(out, &agentv1.CachedModel{
				Repo: repo, Commit: rev.Name(), Bytes: dirSize(dir),
				Complete: hf.IsComplete(dir), InUse: used[filepath.Clean(dir)],
			})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Repo+out[i].Commit < out[j].Repo+out[j].Commit })
	return out
}

func dirSize(dir string) uint64 {
	var n uint64
	filepath.WalkDir(dir, func(_ string, e fs.DirEntry, err error) error { //nolint:errcheck
		if err == nil && !e.IsDir() {
			if info, err := e.Info(); err == nil {
				n += uint64(info.Size())
			}
		}
		return nil
	})
	return n
}

// PurgeCache deletes one model revision unless a container still mounts it.
func PurgeCache(ctx context.Context, d *Docker, root, repo, commit string) error {
	if !hf.ValidRepo(repo) || !commitRe.MatchString(commit) {
		return fmt.Errorf("invalid model %q @ %q", repo, commit)
	}
	dir := filepath.Clean(hf.ModelDir(root, repo, commit))
	if rel, err := filepath.Rel(root, dir); err != nil || strings.HasPrefix(rel, "..") {
		return fmt.Errorf("invalid model path")
	}
	if _, err := os.Stat(dir); os.IsNotExist(err) {
		return nil // already gone
	}
	used, err := d.mountedDirs(ctx)
	if err != nil {
		return err
	}
	if used[dir] {
		return fmt.Errorf("%s @ %.12s is used by a container; stop or delete the model service first", repo, commit)
	}
	if err := os.RemoveAll(dir); err != nil {
		return err
	}
	os.Remove(filepath.Dir(dir)) //nolint:errcheck // only succeeds when no other revision is left
	return nil
}
