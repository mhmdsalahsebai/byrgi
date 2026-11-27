"use client";

import Link from "next/link";
import { useActionState } from "react";
import { addServer, allowMcpServer, createApiKey, createProject, deploy, setSecret, type FormState } from "@/app/(dash)/actions";
import type { CatalogServer } from "@/lib/api";

const empty: FormState = {};

export function AddServerForm() {
  const [state, action, pending] = useActionState(addServer, empty);
  return (
    <form action={action} className="card stack">
      <h2>Add a server</h2>
      <div className="row">
        <input name="name" placeholder="gpu-1" pattern="[a-z0-9][a-z0-9\-]{0,38}" required aria-label="Server name" />
        <button type="submit" disabled={pending}>{pending ? "Creating…" : "Create install command"}</button>
      </div>
      {state.error && <p className="error">{state.error}</p>}
      {state.result && (
        <div className="stack">
          <p>
            Run this as root on the new server. The token works once and expires in 24 hours. The installer checks Docker, the NVIDIA
            driver, CUDA and the Container Toolkit, then installs the agent and Traefik.
          </p>
          <pre>{state.result.command}</pre>
          <p className="hint">Add <code>--acme-email you@example.com</code> to get Let&apos;s Encrypt certificates for public domains.</p>
        </div>
      )}
    </form>
  );
}

export function CreateProjectForm() {
  const [state, action, pending] = useActionState(createProject, empty);
  return (
    <form action={action} className="card stack">
      <h2>New project</h2>
      <div className="row">
        <input name="slug" placeholder="my-project" pattern="[a-z0-9][a-z0-9\-]{0,38}" required aria-label="Slug" />
        <input name="name" placeholder="Display name (optional)" aria-label="Name" />
        <button type="submit" disabled={pending}>Create</button>
      </div>
      {state.error && <p className="error">{state.error}</p>}
    </form>
  );
}

export function SecretForm({ project }: { project: string }) {
  const [state, action, pending] = useActionState(setSecret, empty);
  return (
    <form action={action} className="card stack">
      <h2>Set a secret</h2>
      <input type="hidden" name="project" value={project} />
      <div className="row">
        <input name="name" placeholder="HF_TOKEN" pattern="[A-Z_][A-Z0-9_]*" required aria-label="Name" />
        <input name="value" type="password" placeholder="value" required aria-label="Value" style={{ flex: 1 }} />
        <button type="submit" disabled={pending}>Save</button>
      </div>
      <p className="hint">Values are encrypted (AES-256-GCM) and can never be read back through the API.</p>
      {state.error && <p className="error">{state.error}</p>}
    </form>
  );
}

type Opt = { value: string; label: string };

export type DeployKind = "app" | "model" | "mcp" | "agent";

const keyText: Record<string, { title: string; body: string }> = {
  model: { title: "Model deployment started", body: "This is the model's API key. It is shown only once; it is also stored encrypted as the project secret below and injected into apps and agents that use this model." },
  agent: { title: "Agent deployment started", body: "This is the agent's API token (Authorization: Bearer). It is shown only once; it is also stored encrypted as the project secret below." },
  mcp: { title: "MCP gateway deployment started", body: "This is the gateway's token. Agents in this environment get it automatically; it is stored encrypted as the project secret below. Next, allow MCP servers from the catalog." },
};

export function DeployForm({ kind, projects, servers, models = [], gateways = [] }: {
  kind: DeployKind; projects: Opt[]; servers: Opt[]; models?: Opt[]; gateways?: Opt[];
}) {
  const [state, action, pending] = useActionState(deploy, empty);
  const v = state.values ?? {};

  if (state.result?.api_key) {
    const t = keyText[state.result.kind] ?? keyText.model;
    return (
      <div className="card stack">
        <h2>{t.title}</h2>
        <p>{t.body} Secret: <code>{state.result.api_key_secret}</code></p>
        <pre>{state.result.api_key}</pre>
        <div className="row">
          <Link className="button" href={`/services/${state.result.service_id}`}>Follow the deployment</Link>
          {state.result.kind === "mcp" && <Link className="button secondary" href="/mcp">Browse the MCP catalog</Link>}
        </div>
      </div>
    );
  }

  return (
    <form action={action} className="card stack">
      <input type="hidden" name="kind" value={kind} />
      <div className="grid2">
        <label>Project
          <select name="project" defaultValue={v.project} required>{projects.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select>
        </label>
        <label>Server
          <select name="server_id" defaultValue={v.server_id} required>{servers.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
        </label>
        <label>Service name
          <input name="name" defaultValue={v.name ?? (kind === "mcp" ? "mcp" : undefined)}
            placeholder={{ model: "llm", app: "chat", mcp: "mcp", agent: "assistant" }[kind]} pattern="[a-z0-9][a-z0-9\-]{0,38}" required />
        </label>
        {kind !== "mcp" && (
          <label>Public domain <span className="hint">{kind === "model" ? "the gateway reaches the model here; point its DNS at the server" : "optional; point its DNS at the server"}</span>
            <input name="domain" defaultValue={v.domain} placeholder={{ model: "llm.example.com", app: "chat.example.com", agent: "agent.example.com", mcp: "" }[kind]} />
          </label>
        )}
      </div>

      {kind === "mcp" && (
        <>
          <p className="hint">
            One gateway per project environment. It runs the MCP servers you allow from the catalog, each in its own container, and
            exposes only the allowed tools to agents in this environment. It needs the Docker socket on the server.
          </p>
          <label className="check"><input type="checkbox" name="block_network" defaultChecked={v.block_network === "on"} /> Restrict MCP servers to the hosts their catalog entry allows</label>
        </>
      )}

      {kind === "agent" && (
        <>
          <div className="grid2">
            <label>Model <span className="hint">a model service in the same project and server</span>
              {models.length > 0 ? (
                <select name="model" defaultValue={v.model} required>{models.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select>
              ) : (
                <input name="model" defaultValue={v.model} placeholder="llm" pattern="[a-z0-9][a-z0-9\-]{0,38}" required />
              )}
            </label>
            <label>Tools <span className="hint">the environment&apos;s MCP gateway; empty = no tools</span>
              <select name="mcp" defaultValue={v.mcp ?? gateways[0]?.value ?? ""}>
                <option value="">No tools</option>
                {gateways.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
              </select>
            </label>
            <label>Tool approval
              <select name="tool_approval" defaultValue={v.tool_approval ?? "auto"}>
                <option value="auto">Automatic: allowlisted tools run without asking</option>
                <option value="client">API clients approve each call</option>
              </select>
            </label>
            <label>Max iterations <span className="hint">tool-calling rounds per request</span>
              <input name="max_iterations" type="number" min={1} max={500} defaultValue={v.max_iterations} placeholder="30" />
            </label>
          </div>
          <label>Description <span className="hint">optional</span>
            <input name="description" defaultValue={v.description} placeholder="Triages new GitHub issues" maxLength={1000} />
          </label>
          <label>Instruction <span className="hint">the agent&apos;s system prompt</span>
            <textarea name="instruction" defaultValue={v.instruction} required style={{ minHeight: 120 }}
              placeholder={"You triage GitHub issues in acme/api. Label each new issue and summarize it."} />
          </label>
          <label>Limit to tools <span className="hint">optional; one tool name per line, from the gateway&apos;s allowed tools</span>
            <textarea name="tools" defaultValue={v.tools} placeholder={"list_issues\nissue_read"} style={{ minHeight: 50 }} />
          </label>
        </>
      )}

      {kind === "model" ? (
        <>
          <div className="grid2">
            <label>Hugging Face model
              <input name="hf_repo" defaultValue={v.hf_repo} placeholder="Qwen/Qwen2.5-7B-Instruct" required />
            </label>
            <label>Revision <span className="hint">branch, tag or commit</span>
              <input name="revision" defaultValue={v.revision} placeholder="main" />
            </label>
            <label>GPUs <span className="hint">tensor parallel size</span>
              <input name="gpu_count" type="number" min={1} max={16} defaultValue={v.gpu_count ?? 1} />
            </label>
            <label>Max context length <span className="hint">optional</span>
              <input name="max_model_len" defaultValue={v.max_model_len} type="number" min={0} placeholder="model default" />
            </label>
            <label>GPU memory utilization
              <input name="gpu_memory_utilization" defaultValue={v.gpu_memory_utilization} type="number" step="0.01" min={0.1} max={0.98} placeholder="0.90" />
            </label>
            <label>HF token secret <span className="hint">for gated models</span>
              <input name="hf_token_secret" defaultValue={v.hf_token_secret} placeholder="HF_TOKEN" pattern="[A-Z_][A-Z0-9_]*" />
            </label>
          </div>
          <label>Extra vLLM arguments <span className="hint">one per line</span>
            <textarea name="extra_args" defaultValue={v.extra_args} placeholder={"--enable-prefix-caching"} />
          </label>
          <label className="check"><input type="checkbox" name="license_ack" /> I have reviewed and accept this model&apos;s license</label>
        </>
      ) : kind !== "app" ? null : (
        <>
          <div className="grid2">
            <label>Image
              <input name="image" defaultValue={v.image} placeholder="ghcr.io/open-webui/open-webui:main" required />
            </label>
            <label>Container port <span className="hint">required with a domain</span>
              <input name="port" defaultValue={v.port} type="number" min={0} max={65535} placeholder="8080" />
            </label>
          </div>
          <div className="grid2">
            <label>Environment <span className="hint">KEY=value, one per line</span>
              <textarea name="env" defaultValue={v.env} placeholder={"WEBUI_AUTH=true"} />
            </label>
            <label>Secrets <span className="hint">ENV_VAR=SECRET_NAME</span>
              <textarea name="secrets" defaultValue={v.secrets} placeholder={"OPENAI_API_KEY=MODEL_LLM_API_KEY"} />
            </label>
          </div>
          <label>Use models <span className="hint">model service names, one per line; injects NAME_BASE_URL, NAME_API_KEY, NAME_MODEL</span>
            <textarea name="models" defaultValue={v.models} placeholder="llm" style={{ minHeight: 50 }} />
          </label>
        </>
      )}

      {state.error && (
        <div className={`notice ${state.code === "license_ack_required" ? "" : "bad"}`}>
          {state.error}
          {(state.code === "vram_insufficient" || state.code === "disk_insufficient") && (
            <label className="check" style={{ marginTop: 8 }}><input type="checkbox" name="force" /> Deploy anyway</label>
          )}
        </div>
      )}
      <div><button type="submit" disabled={pending}>{pending ? "Checking…" : "Deploy"}</button></div>
    </form>
  );
}

export function ApiKeyForm({ project, disabled }: { project: string; disabled?: string }) {
  const [state, action, pending] = useActionState(createApiKey, empty);
  const v = state.values ?? {};
  if (disabled) {
    return (
      <div className="card stack">
        <h2>Create an API key</h2>
        <div className="notice">{disabled}</div>
      </div>
    );
  }
  return (
    <form action={action} className="card stack">
      <h2>Create an API key</h2>
      <input type="hidden" name="project" value={project} />
      <p className="hint">A key can call every model in this project through the gateway, and nothing in other projects. Leave a limit empty for no limit.</p>
      <div className="grid2">
        <label>Name<input name="name" defaultValue={v.name} placeholder="backend-prod" maxLength={64} required /></label>
        <label>Expires after <span className="hint">days; empty = never</span>
          <input name="expires_in_days" type="number" min={0} max={3650} defaultValue={v.expires_in_days} placeholder="never" />
        </label>
        <label>Requests per minute<input name="rpm_limit" type="number" min={0} defaultValue={v.rpm_limit} placeholder="no limit" /></label>
        <label>Tokens per minute<input name="tpm_limit" type="number" min={0} defaultValue={v.tpm_limit} placeholder="no limit" /></label>
        <label>Parallel requests<input name="max_parallel" type="number" min={0} defaultValue={v.max_parallel} placeholder="no limit" /></label>
        <label>Budget <span className="hint">USD, only for models with a configured cost</span>
          <input name="max_budget" type="number" min={0} step="0.01" defaultValue={v.max_budget} placeholder="no limit" />
        </label>
        <label>Budget resets every <span className="hint">e.g. 30d, 1mo; empty = lifetime</span>
          <input name="budget_duration" defaultValue={v.budget_duration} placeholder="lifetime" pattern="[0-9]{1,4}(s|m|h|d|mo)" />
        </label>
      </div>
      {state.error && <p className="error">{state.error}</p>}
      {state.result?.key && (
        <div className="notice stack">
          <b>Copy this key now. It is shown only once.</b>
          <pre>{state.result.key}</pre>
          {state.result.base_url && (
            <pre>{`curl ${state.result.base_url}/chat/completions \\
  -H "Authorization: Bearer ${state.result.key}" -H "Content-Type: application/json" \\
  -d '{"model":"${state.result.models.split(", ")[0] || `${project}/<model>`}","messages":[{"role":"user","content":"Hello"}]}'`}</pre>
          )}
          <span className="hint">Models: {state.result.models || "none yet; models deployed in this project are added automatically"}</span>
        </div>
      )}
      <div><button type="submit" disabled={pending}>{pending ? "Creating…" : "Create key"}</button></div>
    </form>
  );
}

export function AllowMcpForm({ gateway, server, secrets, current }: {
  gateway: string;
  server: CatalogServer;
  secrets: string[];
  current?: { tools?: string[]; secrets?: Record<string, string>; config?: Record<string, string> };
}) {
  const [state, action, pending] = useActionState(allowMcpServer, empty);
  const tools = server.tools ?? [];
  const chosen = new Set(current?.tools ?? []);
  const all = !current || chosen.size === 0;
  return (
    <form action={action} className="card stack">
      <h2>{current ? "Change what this project may use" : "Allow in this project"}</h2>
      <input type="hidden" name="gateway" value={gateway} />
      <input type="hidden" name="server" value={server.name} />

      {server.secrets.length > 0 && (
        <div className="stack">
          <b>Secrets</b>
          <p className="hint">Map each secret to a project secret. The value goes only to this server&apos;s container. Missing one? Set it on the project page first.</p>
          {server.secrets.map((s) => (
            <label key={s.name}>{s.name} <span className="hint">{s.env}{s.description ? ` · ${s.description}` : ""}</span>
              <select name={`secret:${s.name}`} defaultValue={current?.secrets?.[s.name] ?? ""} required>
                <option value="">Choose a project secret</option>
                {secrets.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}

      {server.settings.length > 0 && (
        <div className="stack">
          <b>Settings</b>
          <div className="grid2">
            {server.settings.map((s) => (
              <label key={s.name}>{s.name}{s.required && " *"} <span className="hint">{s.description}</span>
                <input name={`set:${s.name}`} defaultValue={current?.config?.[s.name]} required={s.required} />
              </label>
            ))}
          </div>
        </div>
      )}

      <div className="stack">
        <b>Tools</b>
        <label className="check"><input type="checkbox" name="all_tools" defaultChecked={all} /> All tools{server.dynamic_tools ? " (including ones discovered at runtime)" : ""}</label>
        {tools.length > 0 && (
          <>
            <p className="hint">Or untick “All tools” and pick the ones agents may call. Anything else is rejected by the gateway.</p>
            <div className="grid2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 4 }}>
              {tools.map((t) => (
                <label key={t} className="check"><input type="checkbox" name="tool" value={t} defaultChecked={chosen.has(t)} /> <code>{t}</code></label>
              ))}
            </div>
          </>
        )}
      </div>
      {state.error && <div className="notice bad" style={{ whiteSpace: "pre-wrap" }}>{state.error}</div>}
      <div><button type="submit" disabled={pending}>{pending ? "Saving…" : current ? "Save and redeploy the gateway" : "Allow and redeploy the gateway"}</button></div>
    </form>
  );
}
