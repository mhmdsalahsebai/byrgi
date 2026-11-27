package hf

import (
	"context"
	"crypto/sha1" //nolint:gosec // git blob ids are SHA-1 by definition
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"hash"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
)

// ErrChecksum is returned when a downloaded file does not match its hash.
var ErrChecksum = errors.New("checksum mismatch")

// ErrDiskFull is returned when the cache volume runs out of space.
var ErrDiskFull = errors.New("not enough disk space for model weights")

// Progress is called with bytes done / total across all files.
type Progress func(done, total int64, file string)

const completeMarker = ".byrgi-complete"

// ModelDir is where a model revision lives inside the cache root.
func ModelDir(root, repo, commit string) string {
	return filepath.Join(root, strings.ReplaceAll(repo, "/", "--"), commit)
}

// IsComplete reports whether the model was fully downloaded and verified.
func IsComplete(dir string) bool {
	_, err := os.Stat(filepath.Join(dir, completeMarker))
	return err == nil
}

// Download fetches every file of info into dir, resuming partial files and
// verifying each against its checksum. It is safe to call again after an
// interruption.
func (c *Client) Download(ctx context.Context, info *ModelInfo, dir string, onProgress Progress) error {
	if IsComplete(dir) {
		return nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	var done int64
	for _, f := range info.Files {
		if err := ctx.Err(); err != nil {
			return err
		}
		dst, err := safeJoin(dir, f.Name)
		if err != nil {
			return err
		}
		if st, err := os.Stat(dst); err == nil && st.Size() == f.Size {
			done += f.Size // verified on a previous run (only renamed after verification)
			if onProgress != nil {
				onProgress(done, info.TotalBytes, f.Name)
			}
			continue
		}
		base := done
		err = c.downloadFile(ctx, info, f, dst, func(n int64) {
			if onProgress != nil {
				onProgress(base+n, info.TotalBytes, f.Name)
			}
		})
		if err != nil {
			return fmt.Errorf("%s: %w", f.Name, err)
		}
		done += f.Size
	}
	return os.WriteFile(filepath.Join(dir, completeMarker), []byte(info.Commit+"\n"), 0o644)
}

func (c *Client) downloadFile(ctx context.Context, info *ModelInfo, f File, dst string, progress func(int64)) error {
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
	if offset > f.Size {
		if err := out.Truncate(0); err != nil {
			return err
		}
		offset, _ = out.Seek(0, io.SeekStart)
	}

	if offset < f.Size {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.fileURL(info.Repo, info.Commit, f.Name), nil)
		if err != nil {
			return err
		}
		c.auth(req)
		if offset > 0 {
			req.Header.Set("Range", "bytes="+strconv.FormatInt(offset, 10)+"-")
		}
		resp, err := c.HTTP.Do(req)
		if err != nil {
			return err
		}
		defer resp.Body.Close()
		switch resp.StatusCode {
		case http.StatusPartialContent:
		case http.StatusOK: // server ignored Range: start over
			if err := out.Truncate(0); err != nil {
				return err
			}
			if offset, err = out.Seek(0, io.SeekStart); err != nil {
				return err
			}
		case http.StatusRequestedRangeNotSatisfiable:
			// already have every byte; fall through to verification
		default:
			return fmt.Errorf("download: %s", resp.Status)
		}
		if resp.StatusCode != http.StatusRequestedRangeNotSatisfiable {
			w := &countingWriter{w: out, n: offset, cb: progress}
			if _, err := io.Copy(w, resp.Body); err != nil {
				if errors.Is(err, syscall.ENOSPC) {
					return ErrDiskFull
				}
				return err
			}
		}
	}

	if err := verify(out, f); err != nil {
		// Corrupt file: discard it so the next attempt starts clean.
		out.Close()
		os.Remove(part)
		return err
	}
	if err := out.Sync(); err != nil {
		return err
	}
	return os.Rename(part, dst)
}

func verify(fh *os.File, f File) error {
	if _, err := fh.Seek(0, io.SeekStart); err != nil {
		return err
	}
	var h hash.Hash
	var want string
	switch {
	case f.SHA256 != "":
		h, want = sha256.New(), f.SHA256
	case f.BlobID != "":
		h, want = sha1.New(), f.BlobID //nolint:gosec
		fmt.Fprintf(h, "blob %d\x00", f.Size)
	default:
		return nil // nothing to verify against
	}
	n, err := io.Copy(h, fh)
	if err != nil {
		return err
	}
	if n != f.Size {
		return fmt.Errorf("%w: size %d, expected %d", ErrChecksum, n, f.Size)
	}
	if got := hex.EncodeToString(h.Sum(nil)); !strings.EqualFold(got, want) {
		return fmt.Errorf("%w: got %s, expected %s", ErrChecksum, got, want)
	}
	return nil
}

// safeJoin prevents path traversal through malicious file names.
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
