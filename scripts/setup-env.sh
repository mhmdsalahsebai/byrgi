#!/usr/bin/env bash
# Create deploy/.env (git-ignored) with random credentials for a local control
# plane. Safe to re-run: existing values are kept, only empty or placeholder
# ("change-me") values are filled in.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/deploy/.env"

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

set_if_empty POSTGRES_PASSWORD "$(rand_hex 24)"
set_if_empty BYRGI_MASTER_KEY "$(rand_b64 32)"
set_if_empty BYRGI_ADMIN_TOKEN "$(rand_hex 32)"
set_if_empty BYRGI_DASHBOARD_PASSWORD "$(rand_hex 12)"
set_if_empty BETTER_AUTH_SECRET "$(rand_b64 32)"
set_if_empty LITELLM_MASTER_KEY "sk-$(rand_hex 32)"
set_if_empty LITELLM_SALT_KEY "$(rand_hex 32)"

if $new; then echo "created $ENV_FILE (git-ignored, mode 600)"; else echo "$ENV_FILE is up to date"; fi
echo "Dashboard: sign in as BYRGI_ADMIN_EMAIL (default admin@byrgi.local) with BYRGI_DASHBOARD_PASSWORD, CLI/API admin token: BYRGI_ADMIN_TOKEN (both in deploy/.env)."
echo "Never change BYRGI_MASTER_KEY or LITELLM_SALT_KEY after first start: they encrypt stored secrets."
