# Byrgi

Self-hosted platform to deploy, manage and expose AI infrastructure on your own servers
("Coolify + Vercel AI Gateway for AI infra"). This is the first scaffold: register servers,
deploy Docker apps, deploy Hugging Face models with vLLM.

## Architecture

```
Dashboard (Next.js, web/) ──▶ Go API (cmd/server) ──▶ PostgreSQL (state, jobs, encrypted secrets, audit)
                                     ▲  agent endpoint :8443 (mTLS gRPC stream + join bootstrap)
                                     │  nodes dial OUT; no inbound SSH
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

## Run the control plane

```bash
cp deploy/.env.example deploy/.env   # fill in the values
docker compose -f deploy/compose.yaml --env-file deploy/.env up -d --build
```

API on :8080, dashboard on :3000, agent endpoint on :8443 (`BYRGI_AGENT_PUBLIC_URL` must be reachable from nodes).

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

## Not done yet

- `byrgi.yaml` (Compose with `x-byrgi`) parsing; deploys use CLI flags / JSON API for now.
- vLLM has not been run on a real GPU from this code yet; `vllm/vllm-openai:v0.11.0` and the `vllm serve` entrypoint need a check on a GPU box.
- `install.sh`, Traefik domain routing/TLS and the compose stack have not been run end to end.
- Dashboard login is a single shared password (users, OIDC and RBAC come later).
- Next: LiteLLM gateway, per-key API keys, rate limits, usage tracking.
