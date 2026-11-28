package drivers

import (
	"context"
	"crypto/md5" //nolint:gosec // S3 ETags of single-part uploads are MD5 by definition
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"syscall"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"

	agentv1 "byrgi/gen/agent/v1"
	"byrgi/internal/hf"
	"byrgi/internal/spec"
)

// fetchWeights makes the model folder available on this node and returns its
// host path (bind-mounted read-only at /model).
func (v *VLLM) fetchWeights(ctx context.Context, s *agentv1.VllmSpec, report Reporter) (string, error) {
	switch s.Source {
	case spec.SourceLocal:
		return v.localWeights(s, report)
	case spec.SourceS3:
		return v.s3Weights(ctx, s, report)
	default:
		return v.hubWeights(ctx, s, report)
	}
}

// hubWeights downloads from Hugging Face (or a mirror) or ModelScope, pinned
// to a commit and checksum-verified.
func (v *VLLM) hubWeights(ctx context.Context, s *agentv1.VllmSpec, report Reporter) (string, error) {
	client := hf.NewClient(s.HfToken)
	switch {
	case s.Source == spec.SourceModelScope:
		client = hf.NewModelScopeClient(s.HfToken)
	case s.HfEndpoint != "":
		client.Endpoint = strings.TrimRight(s.HfEndpoint, "/")
	case v.HFEndpoint != "":
		client.Endpoint = v.HFEndpoint
	}
	info, err := client.Inspect(ctx, s.HfRepo, s.Revision)
	if err != nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_DOWNLOAD, "%v", err)
	}
	// Commit ids are unique per hub, so ModelScope revisions share the layout.
	dir := hf.ModelDir(v.CacheDir, info.Repo, info.Commit)
	if !hf.IsComplete(dir) {
		err = client.Download(ctx, info, dir, downloadProgress(report))
		if err := downloadFailure(err); err != nil {
			return "", err
		}
	}
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_VERIFYING, fmt.Sprintf("%d files verified (commit %.12s)", len(info.Files), info.Commit), 1)
	return dir, nil
}

// localWeights uses a folder that is already on the node, under LocalDir.
func (v *VLLM) localWeights(s *agentv1.VllmSpec, report Reporter) (string, error) {
	if v.LocalDir == "" || !spec.ValidLocalPath(s.LocalPath) {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "invalid local_path %q", s.LocalPath)
	}
	root, err := filepath.EvalSymlinks(v.LocalDir)
	if err != nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "local models directory %s does not exist on this node", v.LocalDir)
	}
	dir, err := filepath.EvalSymlinks(filepath.Join(root, filepath.FromSlash(s.LocalPath)))
	if err != nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "folder %s not found in %s on this node", s.LocalPath, v.LocalDir)
	}
	// Symlinks must not lead outside the local models directory.
	if rel, err := filepath.Rel(root, dir); err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "%s points outside %s", s.LocalPath, v.LocalDir)
	}
	if _, err := os.Stat(filepath.Join(dir, "config.json")); err != nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC,
			"%s has no config.json; point local_path at a folder in Hugging Face layout (config.json, weights, tokenizer)", s.LocalPath)
	}
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_VERIFYING, "using local folder "+s.LocalPath, 1)
	return dir, nil
}

type s3Object struct {
	Key, Name, ETag string
	Size            int64
}

var cacheNameRe = regexp.MustCompile(`[^A-Za-z0-9_.-]+`)

// s3CacheRepo maps a bucket and prefix onto the cache's owner/name layout,
// so S3 models are listed and purged like hub models.
func s3CacheRepo(bucket, prefix string) string {
	name := strings.Trim(cacheNameRe.ReplaceAllString(strings.ReplaceAll(prefix, "/", "_"), "_"), "._-")
	if name == "" {
		name = "root"
	}
	return "s3." + bucket + "/" + name
}

// s3Weights mirrors an S3 prefix into the cache. The cache revision is a hash
// of the listing (keys, sizes, ETags), so changed objects download again.
func (v *VLLM) s3Weights(ctx context.Context, s *agentv1.VllmSpec, report Reporter) (string, error) {
	src := s.GetS3()
	if src == nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "s3 settings are required")
	}
	bucket, prefix, err := spec.ParseS3URL(src.Url)
	if err != nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "%v", err)
	}
	client, err := s3Client(src)
	if err != nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC, "%v", err)
	}

	objs, err := listS3(ctx, client, bucket, prefix)
	if err != nil {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_DOWNLOAD, "list %s: %v", src.Url, err)
	}
	var total int64
	h := sha256.New()
	hasConfig := false
	for _, o := range objs {
		fmt.Fprintf(h, "%s\x00%d\x00%s\n", o.Name, o.Size, o.ETag)
		total += o.Size
		hasConfig = hasConfig || o.Name == "config.json"
	}
	if !hasConfig {
		return "", fail(agentv1.FailureReason_FAILURE_REASON_INVALID_SPEC,
			"%s has no config.json; the prefix must hold a model folder in Hugging Face layout", src.Url)
	}
	rev := hex.EncodeToString(h.Sum(nil))[:16]
	dir := hf.ModelDir(v.CacheDir, s3CacheRepo(bucket, prefix), rev)
	if hf.IsComplete(dir) {
		report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_VERIFYING, fmt.Sprintf("%d files cached (revision %s)", len(objs), rev), 1)
		return dir, nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	progress := downloadProgress(report)
	var done int64
	for _, o := range objs {
		dst, err := safeJoin(dir, o.Name)
		if err != nil {
			return "", fail(agentv1.FailureReason_FAILURE_REASON_DOWNLOAD, "%v", err)
		}
		if st, err := os.Stat(dst); err == nil && st.Size() == o.Size {
			done += o.Size
			continue
		}
		base := done
		err = downloadS3Object(ctx, client, bucket, o, dst, func(n int64) { progress(base+n, total, o.Name) })
		if err := downloadFailure(err); err != nil {
			return "", err
		}
		done += o.Size
	}
	if err := os.WriteFile(filepath.Join(dir, ".byrgi-complete"), []byte(src.Url+"\n"), 0o644); err != nil {
		return "", err
	}
	report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_VERIFYING, fmt.Sprintf("%d files downloaded and verified (revision %s)", len(objs), rev), 1)
	return dir, nil
}

func s3Client(src *agentv1.S3Source) (*minio.Client, error) {
	host, secure := "s3.amazonaws.com", true
	if src.Endpoint != "" {
		u, err := url.Parse(src.Endpoint)
		if err != nil || u.Host == "" {
			return nil, fmt.Errorf("invalid S3 endpoint %q", src.Endpoint)
		}
		host, secure = u.Host, u.Scheme == "https"
	}
	creds := credentials.NewStaticV4(src.AccessKey, src.SecretKey, "")
	if src.AccessKey == "" {
		creds = credentials.New(&credentials.Static{Value: credentials.Value{SignerType: credentials.SignatureAnonymous}})
	}
	opts := &minio.Options{Creds: creds, Secure: secure, Region: src.Region}
	if src.Endpoint != "" {
		opts.BucketLookup = minio.BucketLookupPath // MinIO and most S3-compatible stores
	}
	return minio.New(host, opts)
}

func listS3(ctx context.Context, c *minio.Client, bucket, prefix string) ([]s3Object, error) {
	p := prefix
	if p != "" {
		p += "/"
	}
	var out []s3Object
	for o := range c.ListObjects(ctx, bucket, minio.ListObjectsOptions{Prefix: p, Recursive: true}) {
		if o.Err != nil {
			return nil, o.Err
		}
		name := strings.TrimPrefix(o.Key, p)
		if name == "" || strings.HasSuffix(name, "/") || strings.HasPrefix(name, ".") || strings.Contains(name, "/.") {
			continue
		}
		out = append(out, s3Object{Key: o.Key, Name: name, ETag: strings.Trim(o.ETag, `"`), Size: o.Size})
	}
	if len(out) == 0 {
		return nil, errors.New("no objects under this prefix")
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}

// downloadS3Object resumes a partial file and checks size (and MD5 when the
// ETag is a plain MD5, i.e. not a multipart upload).
func downloadS3Object(ctx context.Context, c *minio.Client, bucket string, o s3Object, dst string, progress func(int64)) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	part := dst + ".part"
	out, err := os.OpenFile(part, os.O_CREATE|os.O_RDWR, 0o644)
	if err != nil {
		return err
	}
	defer out.Close()
	offset, err := out.Seek(0, io.SeekEnd)
	if err != nil {
		return err
	}
	if offset > o.Size {
		if err := out.Truncate(0); err != nil {
			return err
		}
		offset, _ = out.Seek(0, io.SeekStart)
	}
	if offset < o.Size {
		opts := minio.GetObjectOptions{}
		if offset > 0 {
			if err := opts.SetRange(offset, 0); err != nil {
				return err
			}
		}
		obj, err := c.GetObject(ctx, bucket, o.Key, opts)
		if err != nil {
			return err
		}
		defer obj.Close()
		if _, err := io.Copy(&countingWriter{w: out, n: offset, cb: progress}, obj); err != nil {
			if errors.Is(err, syscall.ENOSPC) {
				return hf.ErrDiskFull
			}
			return err
		}
	}
	if err := verifyS3(out, o); err != nil {
		out.Close()
		os.Remove(part)
		return err
	}
	if err := out.Sync(); err != nil {
		return err
	}
	return os.Rename(part, dst)
}

func verifyS3(fh *os.File, o s3Object) error {
	if _, err := fh.Seek(0, io.SeekStart); err != nil {
		return err
	}
	h := md5.New() //nolint:gosec
	n, err := io.Copy(h, fh)
	if err != nil {
		return err
	}
	if n != o.Size {
		return fmt.Errorf("%w: %s size %d, expected %d", hf.ErrChecksum, o.Name, n, o.Size)
	}
	if len(o.ETag) == 32 && !strings.Contains(o.ETag, "-") {
		if got := hex.EncodeToString(h.Sum(nil)); !strings.EqualFold(got, o.ETag) {
			return fmt.Errorf("%w: %s md5 %s, expected %s", hf.ErrChecksum, o.Name, got, o.ETag)
		}
	}
	return nil
}

func downloadProgress(report Reporter) hf.Progress {
	var last time.Time
	return func(done, total int64, file string) {
		if time.Since(last) < 2*time.Second && done < total {
			return
		}
		last = time.Now()
		report(agentv1.DeploymentPhase_DEPLOYMENT_PHASE_DOWNLOADING,
			fmt.Sprintf("downloading %s (%.1f / %.1f GiB)", file, gibf(done), gibf(total)), float64(done)/float64(max(total, 1)))
	}
}

func downloadFailure(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, hf.ErrChecksum):
		return fail(agentv1.FailureReason_FAILURE_REASON_CHECKSUM, "%v", err)
	case errors.Is(err, hf.ErrDiskFull):
		return fail(agentv1.FailureReason_FAILURE_REASON_DISK_FULL, "%v", err)
	default:
		return fail(agentv1.FailureReason_FAILURE_REASON_DOWNLOAD, "%v", err)
	}
}

// safeJoin prevents path traversal through object names.
func safeJoin(dir, name string) (string, error) {
	p := filepath.Join(dir, filepath.FromSlash(name))
	if !strings.HasPrefix(p, filepath.Clean(dir)+string(os.PathSeparator)) {
		return "", fmt.Errorf("unsafe file name %q", name)
	}
	return p, nil
}

type countingWriter struct {
	w  io.Writer
	n  int64
	cb func(int64)
}

func (c *countingWriter) Write(p []byte) (int, error) {
	n, err := c.w.Write(p)
	c.n += int64(n)
	if c.cb != nil {
		c.cb(c.n)
	}
	return n, err
}
