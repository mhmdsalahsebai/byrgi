#!/usr/bin/env bash
# Run the Go toolchain inside the official golang image, so contributors do
# not need Go installed locally. Caches live in .cache/ (git-ignored).
# Usage: scripts/go.sh go test ./...
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/.cache/go" "$ROOT/.cache/build"
exec docker run --rm -i \
  -u "$(id -u):$(id -g)" \
  -e HOME=/tmp -e GOPATH=/cache/go -e GOCACHE=/cache/build -e GOFLAGS="${GOFLAGS:-}" \
  -e CGO_ENABLED="${CGO_ENABLED:-0}" -e GOOS="${GOOS:-linux}" -e GOARCH="${GOARCH:-amd64}" \
  -v "$ROOT:/src:z" -v "$ROOT/.cache:/cache:z" -w /src \
  ${DOCKER_EXTRA:-} golang:1.26-bookworm "$@"
