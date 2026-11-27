#!/bin/sh
# Byrgi node installer (agent version [[.Version]]).
# Served by the control plane at /agent/v1/install.sh. Usage:
#   sh install.sh --url https://cp:8443 --token dj_... --ca-hash sha256:...
set -eu

URL="" TOKEN="" CA_HASH="" ACME_EMAIL="" SKIP_GPU=0
while [ $# -gt 0 ]; do
  case "$1" in
    --url) URL="$2"; shift 2 ;;
    --token) TOKEN="$2"; shift 2 ;;
    --ca-hash) CA_HASH="$2"; shift 2 ;;
    --acme-email) ACME_EMAIL="$2"; shift 2 ;;
    --no-gpu) SKIP_GPU=1; shift ;;
    *) echo "unknown flag: $1" >&2; exit 2 ;;
  esac
done
[ -n "$URL" ] && [ -n "$TOKEN" ] && [ -n "$CA_HASH" ] || { echo "--url, --token and --ca-hash are required" >&2; exit 2; }

say()  { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33mwarning:\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"
[ "$(uname -s)" = "Linux" ] || die "Byrgi nodes must run Linux"
case "$(uname -m)" in
  x86_64) ARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) die "unsupported CPU architecture $(uname -m)" ;;
esac

# ---- prerequisite checks ---------------------------------------------------
say "Checking Docker"
command -v docker >/dev/null 2>&1 || die "Docker Engine is not installed. Install it first: https://docs.docker.com/engine/install/"
docker info >/dev/null 2>&1 || die "Docker daemon is not running"
DOCKER_MAJOR=$(docker version --format '{{.Server.Version}}' | cut -d. -f1)
[ "$DOCKER_MAJOR" -ge 24 ] 2>/dev/null || die "Docker 24 or newer required (found $(docker version --format '{{.Server.Version}}'))"

GPU=0
if [ "$SKIP_GPU" -eq 0 ] && command -v nvidia-smi >/dev/null 2>&1; then
  say "Checking NVIDIA GPU stack"
  nvidia-smi >/dev/null 2>&1 || die "nvidia-smi failed: the NVIDIA driver is not working"
  DRIVER=$(nvidia-smi --query-gpu=driver_version --format=csv,noheader | head -1)
  DRIVER_MAJOR=$(echo "$DRIVER" | cut -d. -f1)
  # vLLM images ship CUDA 12.8+, which needs driver >= 570.
  [ "$DRIVER_MAJOR" -ge 570 ] || die "NVIDIA driver $DRIVER is too old; vLLM needs >= 570"
  if ! docker info --format '{{json .Runtimes}}' | grep -q nvidia && ! command -v nvidia-ctk >/dev/null 2>&1; then
    die "NVIDIA Container Toolkit is missing: https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html"
  fi
  CC=$(nvidia-smi --query-gpu=compute_cap --format=csv,noheader | head -1)
  CC_MAJOR=$(echo "$CC" | cut -d. -f1)
  [ "$CC_MAJOR" -ge 7 ] || die "GPU compute capability $CC is not supported by vLLM (needs >= 7.0)"
  say "Testing GPU access from a container"
  docker run --rm --gpus all ubuntu:24.04 nvidia-smi -L >/dev/null 2>&1 || die "containers cannot access the GPU; check the NVIDIA Container Toolkit configuration (nvidia-ctk runtime configure --runtime=docker)"
  GPU=1
else
  warn "no NVIDIA GPU detected; this node can run apps but not GPU models"
fi

DATA=/var/lib/byrgi
mkdir -p "$DATA/models" /etc/byrgi
FREE_GB=$(df -Pk "$DATA" | awk 'NR==2 {print int($4/1024/1024)}')
if [ "$GPU" -eq 1 ] && [ "$FREE_GB" -lt 200 ]; then
  warn "only ${FREE_GB} GB free in $DATA; model weights often need 200 GB or more"
fi

# ---- agent -----------------------------------------------------------------
CA_FILE=/etc/byrgi/ca.pem
say "Fetching control plane CA"
curl -fsSLk "$URL/agent/v1/ca" -o "$CA_FILE.tmp"
GOT="sha256:$(sha256sum "$CA_FILE.tmp" | cut -d' ' -f1)"
[ "$GOT" = "$CA_HASH" ] || { rm -f "$CA_FILE.tmp"; die "CA fingerprint mismatch (got $GOT); refusing to continue"; }
mv "$CA_FILE.tmp" "$CA_FILE"

say "Downloading byrgi-agent"
curl -fsSL --cacert "$CA_FILE" "$URL/agent/v1/download/byrgi-agent-linux-$ARCH" -o /usr/local/bin/byrgi-agent.tmp
chmod 0755 /usr/local/bin/byrgi-agent.tmp
mv /usr/local/bin/byrgi-agent.tmp /usr/local/bin/byrgi-agent

say "Joining control plane"
/usr/local/bin/byrgi-agent join --url "$URL" --token "$TOKEN" --ca-hash "$CA_HASH" --config-dir /etc/byrgi

# ---- Traefik (ingress + TLS) -------------------------------------------------
say "Starting Traefik"
docker network inspect byrgi-edge >/dev/null 2>&1 || docker network create byrgi-edge >/dev/null
docker volume create byrgi-traefik-acme >/dev/null
docker rm -f byrgi-traefik >/dev/null 2>&1 || true
ACME_ARGS="" RESOLVER=""
if [ -n "$ACME_EMAIL" ]; then
  RESOLVER=le
  ACME_ARGS="--certificatesresolvers.le.acme.email=$ACME_EMAIL --certificatesresolvers.le.acme.storage=/acme/acme.json --certificatesresolvers.le.acme.httpchallenge.entrypoint=web"
else
  warn "no --acme-email given; Let's Encrypt certificates are disabled and Traefik serves its default certificate"
fi
# shellcheck disable=SC2086
docker run -d --name byrgi-traefik --restart unless-stopped \
  --network byrgi-edge -p 80:80 -p 443:443 \
  -v /var/run/docker.sock:/var/run/docker.sock:ro -v byrgi-traefik-acme:/acme \
  --label byrgi.managed=true \
  traefik:v3.5 \
  --providers.docker=true --providers.docker.exposedbydefault=false \
  --entrypoints.web.address=:80 --entrypoints.websecure.address=:443 \
  --entrypoints.web.http.redirections.entrypoint.to=websecure \
  --entrypoints.web.http.redirections.entrypoint.scheme=https \
  $ACME_ARGS >/dev/null

# ---- systemd ---------------------------------------------------------------
say "Installing systemd service"
cat >/etc/systemd/system/byrgi-agent.service <<EOF
[Unit]
Description=Byrgi node agent
After=docker.service network-online.target
Requires=docker.service
Wants=network-online.target

[Service]
Environment=BYRGI_TLS_RESOLVER=$RESOLVER
ExecStart=/usr/local/bin/byrgi-agent run --config-dir /etc/byrgi --data-dir $DATA
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now byrgi-agent >/dev/null
say "Done. The server should appear as online in the Byrgi dashboard within a few seconds."
