#!/usr/bin/env bash
# Start the local Byrgi control plane (Postgres, API, LiteLLM, dashboard).
#   scripts/start.sh          build and start, then wait until healthy
#   scripts/start.sh down     stop (data is kept in Docker volumes)
#   scripts/start.sh logs     follow logs
#   scripts/start.sh status   show containers
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE=(docker compose -f "$ROOT/deploy/compose.yaml" --env-file "$ROOT/deploy/.env")

case "${1:-up}" in
  down) exec "${COMPOSE[@]}" down ;;
  logs) exec "${COMPOSE[@]}" logs -f --tail 100 ;;
  status) exec "${COMPOSE[@]}" ps ;;
  up) ;;
  *) echo "usage: scripts/start.sh [up|down|logs|status]" >&2; exit 2 ;;
esac

"$ROOT/scripts/setup-env.sh"
val() { grep -E "^$1=" "$ROOT/deploy/.env" | head -1 | cut -d= -f2- || true; } # optional keys may be absent
API_PORT=$(val BYRGI_API_PORT); API_PORT=${API_PORT:-8080}
WEB_PORT=$(val BYRGI_WEB_PORT); WEB_PORT=${WEB_PORT:-3000}
GW_PORT=$(val BYRGI_GATEWAY_PORT); GW_PORT=${GW_PORT:-4000}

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

cat <<EOF

Byrgi is running:
  dashboard  http://localhost:$WEB_PORT   (admin@byrgi.local / BYRGI_DASHBOARD_PASSWORD in deploy/.env)
  API        http://localhost:$API_PORT   (admin token: BYRGI_ADMIN_TOKEN in deploy/.env)
  gateway    http://localhost:$GW_PORT/v1 (OpenAI-compatible; keys are created per project)

CLI login (build the CLI with: scripts/go.sh go build -o bin/ ./cmd/...):
  bin/byrgi login --api http://localhost:$API_PORT --token "\$(grep ^BYRGI_ADMIN_TOKEN= deploy/.env | cut -d= -f2-)"
EOF
