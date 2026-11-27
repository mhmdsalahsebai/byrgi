#!/usr/bin/env bash
# Regenerate Go code from proto/ into gen/.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p "$ROOT/.cache/protoc"
docker run --rm -v "$ROOT:/src:z" -v "$ROOT/.cache/protoc:/out:z" -w /src golang:1.26-bookworm bash -ec '
  if [ ! -x /out/bin/protoc ]; then
    apt-get update -qq && apt-get install -y -qq unzip >/dev/null
    curl -sSL -o /tmp/protoc.zip https://github.com/protocolbuffers/protobuf/releases/download/v32.1/protoc-32.1-linux-x86_64.zip
    unzip -q -o /tmp/protoc.zip -d /out
  fi
  GOBIN=/out/bin go install google.golang.org/protobuf/cmd/protoc-gen-go@v1.36.10
  GOBIN=/out/bin go install google.golang.org/grpc/cmd/protoc-gen-go-grpc@v1.5.1
  export PATH=/out/bin:$PATH
  protoc -I proto --go_out=. --go_opt=module=byrgi --go-grpc_out=. --go-grpc_opt=module=byrgi proto/agent/v1/agent.proto
  chown -R '"$(id -u):$(id -g)"' gen
'
