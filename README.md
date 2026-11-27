# Byrgi

Self-hosted platform to deploy, manage and expose AI infrastructure on your own servers
("Coolify + Vercel AI Gateway for AI infra"). Done so far:
- register servers, deploy Docker apps, deploy Hugging Face models with vLLM.
- LiteLLM gateway with per-project API keys, rate limits, usage tracking and model management
  (list / stop / redeploy / delete, license, checksums, model cache cleanup).

## Architecture

```
Dashboard (Next.js, web/) ──▶ Go API (cmd/server) ──▶ PostgreSQL (state, jobs, encrypted secrets, keys, usage, audit)
                                │      ▲  agent endpoint :8443 (mTLS gRPC stream + join bootstrap)
              admin API: models,│      │  nodes dial OUT; no inbound SSH
              keys; spend logs  ▼      │
 clients ──▶ LiteLLM :4000 (/v1) ──HTTPS──▶ Traefik on the node ──▶ vLLM container (--api-key)
                                 byrgi-agent (cmd/agent) on each node ──▶ Docker: vLLM / app containers, Traefik
```

| Path | What it is |
|---|---|
| `proto/agent/v1/agent.proto` | Control plane ↔ agent contract (`scripts/gen-proto.sh` regenerates `gen/`) |
| `internal/api` | REST API: projects, secrets, servers/join tokens, services, releases, deployments, audit |
| `internal/controlplane` | Agent stream: pushes jobs, records status, resolves secrets at send time |
| `internal/jobs` | Postgres job queue (`FOR UPDATE SKIP LOCKED` + `LISTEN/NOTIFY`) |
| `internal/pki` | Internal CA; agents pin it by SHA-256 and get client certs at join |
| `internal/secrets` | AES-256-GCM with the master key, bound to environment + name |
| `internal/gateway` | LiteLLM client, reconciler (models + key model lists + service deletes), spend-log usage sync |
| `internal/hf` | Hugging Face metadata, license gate, VRAM estimate, resumable checksum-verified downloads |
| `internal/agent/drivers` | Replaceable drivers: `app`, `model.vllm` (next: cagent, MCP Gateway) |
| `deploy/` | `compose.yaml` for the control plane, `install.sh` node installer |

Behaviour worth knowing:
- **Placement is manual** (you pick the server). The agent assigns free GPUs and labels containers with them.
- **Blue/green**: the previous release is stopped only after the new one passes readiness (apps: port open and stable;
  models: a real `/v1/completions` call). On failure the new container is removed and the old one keeps serving.
  If a model's GPUs are all in use by its previous release, it is replaced in place.
- **Typed failures**: `image_pull`, `download`, `checksum`, `gpu_oom`, `no_gpu`, `disk_full`, `readiness_timeout`, `container_exited`.
- **Isolation**: one Docker network per project/environment; Traefik is attached to each, projects never share one.
- **Model gates**: non-permissive or gated licenses need `license_ack`; VRAM/disk fit is checked against the chosen server (`force` skips the fit check only).
- **Delete** is two-step: the service is marked, every deployment gets a stop job, and the service (plus a model's key
  secret) is removed once the node confirms. Deleting a model that an app lists in `models` is refused.
- **Model cache**: agents report cached revisions (size, verified, in use) with each heartbeat. Purging is refused while a
  container mounts the revision or any deploy is in progress on that node.

## Gateway

LiteLLM runs next to the API (`deploy/compose.yaml`) and is the only public way to call models:
- **Registration**: a reconciler (every 30 s, and right after deployments change state) registers each *running* model
  service as `<project>/<service>` (`<project>/<env>/<service>` outside production) and removes anything Byrgi
  registered that no longer runs. LiteLLM calls the model at `https://<model domain>/v1` with the model's vLLM key, so a
  model needs a public domain with a valid certificate (Traefik + Let's Encrypt) to be in the gateway.
- **API keys** belong to a project and may call only that project's models; the reconciler updates every key's model list
  as models come and go. Keys always include the placeholder model `byrgi-no-models`, because LiteLLM treats an empty
  list as "all models". Raw keys are shown once; Byrgi and LiteLLM store the same SHA-256 hash.
- **Limits** per key: requests/min, tokens/min, parallel requests, budget (+ reset period), expiry. Enforced by LiteLLM
  (429 when exceeded). Budgets only bite for models with a configured cost; self-hosted models cost 0 by default.
- **Usage**: the server copies LiteLLM's `LiteLLM_SpendLogs` (separate `litellm` database) into `usage_events` every
  minute, deduplicated by request id. Successful requests and rejected/failed ones (auth, rate limit, upstream) are
  counted separately. Views: by day, model and key (`/usage`, `byrgi usage`).

## Run the control plane

```bash
cp deploy/.env.example deploy/.env   # fill in the values
docker compose -f deploy/compose.yaml --env-file deploy/.env up -d --build
```

API on :8080, dashboard on :3000, gateway on :4000, agent endpoint on :8443 (`BYRGI_AGENT_PUBLIC_URL` must be reachable
from nodes). On a fresh volume Postgres creates the `litellm` database from `deploy/initdb/`; on older installs the server
creates it at startup.

## Add a node and deploy

```bash
byrgi login --api http://localhost:8080 --token $BYRGI_ADMIN_TOKEN
byrgi projects create demo
byrgi servers add gpu-1            # prints the install command to run as root on the node
byrgi deploy model --project demo --server gpu-1 --name llm --repo Qwen/Qwen2.5-7B-Instruct --domain llm.example.com
byrgi deploy app --project demo --server gpu-1 --name chat --image ghcr.io/open-webui/open-webui:main \
  --port 8080 --domain chat.example.com \
  --env OPENAI_API_BASE_URL=http://llm:8000/v1 --secret OPENAI_API_KEY=MODEL_LLM_API_KEY
byrgi status <service-id>

byrgi keys demo create backend --rpm 60 --tpm 100000   # prints the key once
curl http://localhost:4000/v1/chat/completions -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"model":"demo/llm","messages":[{"role":"user","content":"Hello"}]}'
byrgi usage --project demo
byrgi models                       # license, weights, gateway state, requests
byrgi cache gpu-1                  # cached weights; byrgi cache gpu-1 purge OWNER/MODEL COMMIT
byrgi delete <service-id>
```

Model services are reachable inside their project network as `http://<name>:8000/v1`; the API key is stored as the
secret `MODEL_<NAME>_API_KEY`. Apps that list `--model llm` also get `LLM_BASE_URL`, `LLM_API_KEY` and `LLM_MODEL` injected.

## Development

Go is not required locally: `scripts/go.sh` runs the toolchain in `golang:1.26`.

```bash
scripts/go.sh go test ./...
scripts/go.sh go build -o bin/ ./cmd/...
cd web && npm install && npm run build
```

## Verified so far / not done yet

The gateway was run end to end against a real `litellm:v1.83.10-stable` + Postgres with a fake TLS vLLM upstream: model
registration and removal, chat through the gateway, project key isolation (other project's key gets 401), rpm limit (429),
limit changes, revoke (401), usage sync, the delete guard and reaping. Not verified yet:
- vLLM on a real GPU (`vllm/vllm-openai:v0.11.0`, `vllm serve` entrypoint), `install.sh`, Traefik domain routing/TLS.
- Cache purge through a real agent (the job, API and UI path were exercised; the agent side has no test).
- `byrgi.yaml` (Compose with `x-byrgi`) parsing; deploys use CLI flags / JSON API for now.
- Dashboard login is a single shared password (users, OIDC and RBAC come later).
- Per-model token prices (so budgets and spend mean something) and max request/token size limits per key.
- Next: cagent agents, MCP Gateway with a catalog UI and per-project tool allowlist.
