#!/usr/bin/env bash
# Create deploy/.env (git-ignored) with random credentials for the control
# plane. Safe to re-run: existing secrets are kept, only empty or placeholder
# ("change-me") values are filled in.
#   scripts/setup-env.sh                       local install (http://localhost)
#   scripts/setup-env.sh --host 203.0.113.5    server over plain HTTP: public URLs
#       become http://<host>:3000 (dashboard) and :4000 (gateway)
#   scripts/setup-env.sh --domain cp.example.com  optional HTTPS on that domain
#       through Caddy + Let's Encrypt (sets BYRGI_DOMAIN and COMPOSE_PROFILES=proxy)
# Re-run with another --host or --domain to change the address.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/deploy/.env"

DOMAIN="" HOST=""
while [ $# -gt 0 ]; do
  case "$1" in
    --domain) [ $# -ge 2 ] || { echo "--domain needs a value" >&2; exit 2; }; DOMAIN="$2"; shift 2 ;;
    --domain=*) DOMAIN="${1#*=}"; shift ;;
    --host) [ $# -ge 2 ] || { echo "--host needs a value" >&2; exit 2; }; HOST="$2"; shift 2 ;;
    --host=*) HOST="${1#*=}"; shift ;;
    -h|--help) sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown argument: $1 (see --help)" >&2; exit 2 ;;
  esac
done
DOMAIN=$(printf '%s' "$DOMAIN" | tr 'A-Z' 'a-z')
if [ -n "$DOMAIN" ] && [ -n "$HOST" ]; then
  echo "error: use either --host (plain HTTP) or --domain (HTTPS), not both" >&2
  exit 2
fi
if [ -n "$HOST" ] && ! printf '%s' "$HOST" | grep -qE '^[A-Za-z0-9.-]+$'; then
  echo "error: --host must be an IPv4 address or DNS name (no scheme, port or path)" >&2
  exit 2
fi
if [ -n "$DOMAIN" ] && ! printf '%s' "$DOMAIN" | grep -qE '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'; then
  echo "error: --domain must be a DNS name such as cp.example.com (no scheme, port or path)" >&2
  exit 2
fi

rand_hex() { # bytes
  if command -v openssl >/dev/null; then openssl rand -hex "$1"; else head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; fi
}
rand_b64() { # bytes
  if command -v openssl >/dev/null; then openssl rand -base64 "$1"; else head -c "$1" /dev/urandom | base64; fi
}

new=false
if [ ! -f "$ENV_FILE" ]; then
  if docker volume inspect byrgi_pgdata >/dev/null 2>&1; then
    echo "warning: the byrgi_pgdata volume already exists but deploy/.env does not." >&2
    echo "         New passwords will not match the existing database; remove it with" >&2
    echo "         'docker compose -f deploy/compose.yaml down -v' (deletes all data) or restore the old .env." >&2
  fi
  cp "$ROOT/deploy/.env.example" "$ENV_FILE"
  new=true
fi
chmod 600 "$ENV_FILE"

# set KEY VALUE: fill KEY only when it is empty or a placeholder.
set_if_empty() {
  local key=$1 value=$2 current
  current=$(grep -E "^$key=" "$ENV_FILE" | head -1 | cut -d= -f2- || true)
  if [ -z "$current" ] || [ "$current" = "change-me" ]; then
    if grep -qE "^$key=" "$ENV_FILE"; then
      # | as sed delimiter; base64 never contains it.
      sed -i.bak "s|^$key=.*|$key=$value|" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
    else
      echo "$key=$value" >>"$ENV_FILE"
    fi
    echo "  generated $key"
  fi
}

# set_value KEY VALUE: always set KEY.
set_value() {
  local key=$1 value=$2
  if grep -qE "^$key=" "$ENV_FILE"; then
    sed -i.bak "s|^$key=.*|$key=$value|" "$ENV_FILE" && rm -f "$ENV_FILE.bak"
  else
    echo "$key=$value" >>"$ENV_FILE"
  fi
}

set_if_empty POSTGRES_PASSWORD "$(rand_hex 24)"
set_if_empty BYRGI_MASTER_KEY "$(rand_b64 32)"
set_if_empty BYRGI_ADMIN_TOKEN "$(rand_hex 32)"
set_if_empty BYRGI_DASHBOARD_PASSWORD "$(rand_hex 12)"
set_if_empty BETTER_AUTH_SECRET "$(rand_b64 32)"
set_if_empty LITELLM_MASTER_KEY "sk-$(rand_hex 32)"
set_if_empty LITELLM_SALT_KEY "$(rand_hex 32)"

if [ -n "$DOMAIN" ]; then
  set_value BYRGI_DOMAIN "$DOMAIN"
  set_value COMPOSE_PROFILES proxy
  set_value BYRGI_WEB_PUBLIC_URL "https://$DOMAIN"
  set_value BYRGI_GATEWAY_PUBLIC_URL "https://$DOMAIN"
  set_value BYRGI_AGENT_PUBLIC_URL "https://$DOMAIN:8443"
  echo "  configured HTTPS on $DOMAIN"
elif [ -n "$HOST" ]; then
  val() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2- || true; }
  set_value BYRGI_DOMAIN ""
  set_value COMPOSE_PROFILES ""
  set_value BYRGI_WEB_PUBLIC_URL "http://$HOST:$(p=$(val BYRGI_WEB_PORT); echo "${p:-3000}")"
  set_value BYRGI_GATEWAY_PUBLIC_URL "http://$HOST:$(p=$(val BYRGI_GATEWAY_PORT); echo "${p:-4000}")"
  set_value BYRGI_AGENT_PUBLIC_URL "https://$HOST:8443"
  set_value BYRGI_BIND_ADDRESS 0.0.0.0
  echo "  configured plain HTTP on $HOST (dashboard http://$HOST:3000)"
fi

if $new; then echo "created $ENV_FILE (git-ignored, mode 600)"; else echo "$ENV_FILE is up to date"; fi
echo "Dashboard: sign in as BYRGI_ADMIN_EMAIL (default admin@byrgi.local) with BYRGI_DASHBOARD_PASSWORD, CLI/API admin token: BYRGI_ADMIN_TOKEN (both in deploy/.env)."
echo "Never change BYRGI_MASTER_KEY or LITELLM_SALT_KEY after first start: they encrypt stored secrets."
