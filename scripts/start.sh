#!/usr/bin/env bash
# Start the local Byrgi control plane (Postgres, API, LiteLLM, dashboard).
#   scripts/start.sh          build and start, then wait until healthy
#   scripts/start.sh --host 203.0.113.5       on a server, plain HTTP on that address
#   scripts/start.sh --domain cp.example.com  optional: HTTPS on that domain (see setup-env.sh)
#   scripts/start.sh down     stop (data is kept in Docker volumes)
#   scripts/start.sh logs     follow logs
#   scripts/start.sh status   show containers
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yaml" --env-file "$ROOT/deploy/.env")

usage() { echo "usage: scripts/start.sh [up [--host HOST|--domain DOMAIN]|down|logs [SERVICE]|status]" >&2; exit 2; }
cmd=up
case "${1:-}" in
  up|down|logs|status) cmd=$1; shift ;;
  ""|--domain|--domain=*|--host|--host=*) ;;
  *) usage ;;
esac
# Compose takes COMPOSE_PROFILES from the shell, not from --env-file, in every
# version; export it so "down" and "logs" include the proxy too.
if [ -f "$ROOT/deploy/.env" ]; then
  PROFILES=$(grep -E "^COMPOSE_PROFILES=" "$ROOT/deploy/.env" | head -1 | cut -d= -f2- || true)
  [ -n "$PROFILES" ] && export COMPOSE_PROFILES="$PROFILES"
fi
case "$cmd" in
  down) exec "${COMPOSE[@]}" down ;;
  logs) exec "${COMPOSE[@]}" logs -f --tail 100 "$@" ;;
  status) exec "${COMPOSE[@]}" ps ;;
esac

"$ROOT/scripts/setup-env.sh" "$@"
val() { grep -E "^$1=" "$ROOT/deploy/.env" | head -1 | cut -d= -f2- || true; } # optional keys may be absent
API_PORT=$(val BYRGI_API_PORT); API_PORT=${API_PORT:-8080}
WEB_PORT=$(val BYRGI_WEB_PORT); WEB_PORT=${WEB_PORT:-3000}
GW_PORT=$(val BYRGI_GATEWAY_PORT); GW_PORT=${GW_PORT:-4000}
DOMAIN=$(val BYRGI_DOMAIN)
WEB_URL=$(val BYRGI_WEB_PUBLIC_URL); WEB_URL=${WEB_URL:-http://localhost:$WEB_PORT}
GW_URL=$(val BYRGI_GATEWAY_PUBLIC_URL); GW_URL=${GW_URL:-http://localhost:$GW_PORT}
PROFILES=$(val COMPOSE_PROFILES)
if [ -n "$PROFILES" ]; then export COMPOSE_PROFILES="$PROFILES"; else unset COMPOSE_PROFILES; fi
if [ -z "$DOMAIN" ] && [[ ",$PROFILES," == *,proxy,* ]]; then
  echo "COMPOSE_PROFILES includes proxy but BYRGI_DOMAIN is empty; run: scripts/start.sh --domain <domain>" >&2
  exit 1
fi

echo "building and starting the control plane (first build takes a few minutes)..."
"${COMPOSE[@]}" up -d --build

wait_for() { # name url
  for _ in $(seq 1 90); do
    if curl -fs -o /dev/null "$2" 2>/dev/null; then echo "  $1 is up"; return 0; fi
    sleep 2
  done
  echo "  $1 did not come up; see: scripts/start.sh logs" >&2
  return 1
}
wait_for "API" "http://localhost:$API_PORT/healthz"
wait_for "dashboard" "http://localhost:$WEB_PORT/login"
wait_for "gateway" "http://localhost:$GW_PORT/health/liveliness" || true

if [ -n "$DOMAIN" ]; then
  cat <<EOF

Byrgi is running on https://$DOMAIN
Caddy requests the certificate on the first visit: DNS for $DOMAIN must point at this
machine and ports 80 and 443 must be open (check: scripts/start.sh logs proxy).
  dashboard  https://$DOMAIN          (BYRGI_ADMIN_EMAIL / BYRGI_DASHBOARD_PASSWORD in deploy/.env)
  API        https://$DOMAIN/api/v1   (admin token: BYRGI_ADMIN_TOKEN in deploy/.env)
  gateway    https://$DOMAIN/v1       (OpenAI-compatible; keys are created per project)
  nodes      https://$DOMAIN:8443     (open port 8443 for remote nodes)

After signing in, change the admin password and turn on two-step verification (Account page).
CLI login (build the CLI with: scripts/go.sh go build -o bin/ ./cmd/...):
  bin/byrgi login --api https://$DOMAIN --token "\$(grep ^BYRGI_ADMIN_TOKEN= deploy/.env | cut -d= -f2-)"
EOF
  exit 0
fi

cat <<EOF

Byrgi is running:
  dashboard  $WEB_URL   (BYRGI_ADMIN_EMAIL / BYRGI_DASHBOARD_PASSWORD in deploy/.env)
  API        http://localhost:$API_PORT   (admin token: BYRGI_ADMIN_TOKEN in deploy/.env)
  gateway    $GW_URL/v1 (OpenAI-compatible; keys are created per project)

Open the dashboard at exactly that address: sign-in is refused from any other one.
On a server, run: scripts/start.sh --host <this server's IP or name>
(or --domain <name> for HTTPS); after signing in, change the admin password.

CLI login (build the CLI with: scripts/go.sh go build -o bin/ ./cmd/...):
  bin/byrgi login --api http://localhost:$API_PORT --token "\$(grep ^BYRGI_ADMIN_TOKEN= deploy/.env | cut -d= -f2-)"
EOF
