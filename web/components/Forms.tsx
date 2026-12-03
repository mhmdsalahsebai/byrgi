"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, type ComponentProps } from "react";
import {
  addServer, allowMcpServer, createApiKey, createEnvironment, createProject, deleteEnvironment, deploy, setDomain, setSecret, type FormState,
} from "@/app/(dash)/actions";
import type { CatalogServer, Provider } from "@/lib/api";
import {
  Button, ButtonLink, Card, Checkbox, ChoiceCards, CodeBlock, ErrorText, Field, Grid, Hidden, Inline, Input, Notice, Select, Textarea,
} from "@/components/ui";
import { ModalActions, useModal } from "@/components/ui/Modal";

const empty: FormState = {};

/** Closes the surrounding modal once the action succeeds. */
function useCloseOnSuccess(state: FormState) {
  const { close } = useModal();
  useEffect(() => { if (state.result) close(); }, [state, close]);
}

/** Create-a-server form, shown in a modal (see CreateButton). */
export function AddServerForm() {
  const [state, action, pending] = useActionState(addServer, empty);
  const { close } = useModal();
  if (state.result) {
    return (
      <div className="flex flex-col gap-4">
        <p>
          Run this as root on the new server. The token works once and expires in 24 hours. The installer checks Docker, the NVIDIA
          driver, CUDA and the Container Toolkit, then installs the agent and Traefik.
        </p>
        <CodeBlock>{state.result.command}</CodeBlock>
        <p className="text-xs text-fg-muted">Add <code>--acme-email you@example.com</code> to get Let&apos;s Encrypt certificates for public domains.</p>
        <div className="flex justify-end"><Button type="button" onClick={close}>Done</Button></div>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <Field label="Server name" hint="lowercase letters, digits and dashes">
        <Input name="name" placeholder="gpu-1" pattern="[a-z0-9][a-z0-9\-]{0,38}" required autoFocus />
      </Field>
      <ErrorText>{state.error}</ErrorText>
      <ModalActions><Button disabled={pending}>{pending ? "Creating…" : "Create install command"}</Button></ModalActions>
    </form>
  );
}

export function DomainForm({ id, domain, placeholder }: { id: string; domain?: string; placeholder: string }) {
  const [state, action, pending] = useActionState(setDomain, empty);
  return (
    <form action={action} className="flex flex-col gap-2">
      <Hidden name="id" value={id} />
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Public domain" hint="saving deploys a new release; leave empty to remove" className="w-full sm:w-96">
          <Input name="domain" defaultValue={domain ?? ""} placeholder={placeholder} autoCapitalize="none" spellCheck={false}
            pattern="([a-z0-9]([a-z0-9\-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}" />
        </Field>
        <Button variant="secondary" disabled={pending}>{pending ? "Saving…" : "Save domain"}</Button>
      </div>
      <ErrorText>{state.error}</ErrorText>
      {state.result && (
        <p className="text-xs text-fg-muted">
          {state.result.domain
            ? <>New release queued. Point a DNS A record for <code>{state.result.domain}</code> at the server&apos;s public IP.</>
            : "New release queued without a public domain."}
        </p>
      )}
    </form>
  );
}

/** New-project form, in a modal or the welcome dialog. Opens the new project when it is created. */
export function CreateProjectForm({ onboarding, defaultChecked = false, submitLabel = "Create project", deployNext }: {
  onboarding?: boolean; defaultChecked?: boolean; submitLabel?: string;
  /** Also offer "Create and deploy a model", which opens the one-click deploy templates for the new project. */
  deployNext?: boolean;
}) {
  const [state, action, pending] = useActionState(createProject, empty);
  const router = useRouter();
  const { close } = useModal();
  const v = state.values ?? {};
  const [slug, setSlug] = useState(v.slug ?? "");
  const [name, setName] = useState(v.name ?? "");
  useEffect(() => {
    if (!state.result?.slug) return;
    close();
    const slug = state.result.slug;
    router.push(state.result.then === "deploy"
      ? `/services/new?${new URLSearchParams({ kind: "quick", project: slug })}`
      : `/projects/${encodeURIComponent(slug)}`);
  }, [state, close, router]);
  // Suggest a slug from the name until the user edits the slug themself.
  const [slugEdited, setSlugEdited] = useState(!!v.slug);
  const suggested = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 39);
  return (
    <form action={action} className="flex flex-col gap-4">
      {onboarding && <Hidden name="onboarding" value="1" />}
      <Field label="Name"><Input name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="My project" autoFocus /></Field>
      <Field label="Slug" hint="used in URLs and model names; lowercase, digits, dashes">
        <Input name="slug" value={slugEdited ? slug : suggested} onChange={(e) => { setSlugEdited(true); setSlug(e.target.value); }}
          placeholder="my-project" pattern="[a-z0-9][a-z0-9\-]{0,38}" required autoCapitalize="none" spellCheck={false} />
      </Field>
      <Checkbox name="make_default" defaultChecked={defaultChecked} label="Make it my default project" hint="Opened automatically when you sign in. You can change it later on the Projects page." />
      <ErrorText>{state.error}</ErrorText>
      {onboarding ? (
        <div className="flex flex-wrap justify-end gap-2">
          {deployNext && <Button variant="secondary" name="then" value="deploy" disabled={pending}>Create and deploy a model</Button>}
          <Button disabled={pending}>{pending ? "Creating…" : submitLabel}</Button>
        </div>
      ) : (
        <ModalActions><Button disabled={pending}>{pending ? "Creating…" : submitLabel}</Button></ModalActions>
      )}
    </form>
  );
}

export function SecretForm({ project, env }: { project: string; env: string }) {
  const [state, action, pending] = useActionState(setSecret, empty);
  useCloseOnSuccess(state);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Hidden name="project" value={project} />
      <Hidden name="env" value={env} />
      <Field label="Name" hint="UPPER_SNAKE_CASE"><Input name="name" placeholder="HF_TOKEN" pattern="[A-Z_][A-Z0-9_]*" required autoFocus /></Field>
      <Field label="Value"><Input name="value" type="password" required autoComplete="off" /></Field>
      <p className="text-xs text-fg-muted">Saved in <strong>{env}</strong> only. Values are encrypted (AES-256-GCM) and can never be read back through the API. Saving an existing name replaces its value.</p>
      <ErrorText>{state.error}</ErrorText>
      <ModalActions><Button disabled={pending}>{pending ? "Saving…" : "Save secret"}</Button></ModalActions>
    </form>
  );
}

type Opt = { value: string; label: string };

export type DeployKind = "app" | "model" | "external" | "mcp" | "agent";

const SOURCES = [
  { value: "huggingface", label: "Hugging Face", hint: "or an HF-compatible mirror" },
  { value: "modelscope", label: "ModelScope", hint: "modelscope.cn" },
  { value: "local", label: "Folder on the server", hint: "fine-tunes, private weights" },
  { value: "s3", label: "S3 / MinIO", hint: "a bucket prefix" },
];

const secretPattern = "[A-Z_][A-Z0-9_]*";

const keyText: Record<string, { title: string; body: string }> = {
  model: { title: "Model deployment started", body: "This is the model's API key. It is shown only once; it is also stored encrypted as the project secret below and injected into apps and agents that use this model." },
  agent: { title: "Agent deployment started", body: "This is the agent's API token (Authorization: Bearer). It is shown only once; it is also stored encrypted as the project secret below." },
  mcp: { title: "MCP gateway deployment started", body: "This is the gateway's token. Agents in this environment get it automatically; it is stored encrypted as the project secret below. Next, allow MCP servers from the catalog." },
};

const options = (xs: Opt[]) => xs.map((o) => <option key={o.value} value={o.value}>{o.label}</option>);

export function DeployForm({ kind, projects, selected, servers, models = [], gateways = [], providers = [], initial }: {
  /** Values are "<project>/<environment>". */
  kind: DeployKind; projects: Opt[]; selected?: string; servers: Opt[]; models?: Opt[]; gateways?: Opt[]; providers?: Provider[];
  /** Prefilled field values, e.g. from a quick-start template. */
  initial?: Record<string, string>;
}) {
  const [state, action, pending] = useActionState(deploy, empty);
  const v = state.values ?? initial ?? {};
  const [source, setSource] = useState(v.source ?? "huggingface");
  const [providerId, setProviderId] = useState(v.provider ?? providers[0]?.id ?? "");
  const provider = providers.find((p) => p.id === providerId);
  const hub = source === "huggingface" || source === "modelscope";

  if (state.result?.api_key) {
    const t = keyText[state.result.kind] ?? keyText.model;
    return (
      <Card title={t.title}>
        <p>{t.body} Secret: <code>{state.result.api_key_secret}</code></p>
        <CodeBlock>{state.result.api_key}</CodeBlock>
        <Inline>
          <ButtonLink href={`/services/${state.result.service_id}`}>Follow the deployment</ButtonLink>
          {state.result.kind === "mcp" && <ButtonLink variant="secondary" href="/mcp">Browse the MCP catalog</ButtonLink>}
        </Inline>
      </Card>
    );
  }

  return (
    <Card>
      <form action={action} className="flex flex-col gap-5">
        <Hidden name="kind" value={kind} />
        <Grid>
          <Field label="Project / environment"><Select name="project" defaultValue={v.project ?? selected} required>{options(projects)}</Select></Field>
          {kind !== "external" && <Field label="Server"><Select name="server_id" defaultValue={v.server_id} required>{options(servers)}</Select></Field>}
          <Field label="Service name" hint={kind === "external" ? "becomes the gateway model name" : undefined}>
            <Input name="name" defaultValue={v.name ?? (kind === "mcp" ? "mcp" : undefined)}
              placeholder={{ model: "llm", external: "gpt", app: "chat", mcp: "mcp", agent: "assistant" }[kind]} pattern="[a-z0-9][a-z0-9\-]{0,38}" required />
          </Field>
          {kind !== "mcp" && kind !== "external" && (
            <Field label="Public domain" hint={kind === "model" ? "the gateway reaches the model here" : "optional"}>
              <Input name="domain" defaultValue={v.domain} placeholder={{ model: "llm.example.com", app: "chat.example.com", agent: "agent.example.com", mcp: "", external: "" }[kind]} />
            </Field>
          )}
        </Grid>

        {kind === "mcp" && (
          <>
            <p className="text-sm text-fg-muted">
              One gateway per project environment. It runs the MCP servers you allow from the catalog, each in its own container, and
              exposes only the allowed tools to agents in this environment. It needs the Docker socket on the server.
            </p>
            <Checkbox name="block_network" defaultChecked={v.block_network === "on"} label="Restrict MCP servers to the hosts their catalog entry allows" />
          </>
        )}

        {kind === "agent" && (
          <>
            <Grid>
              <Field label="Model" hint="same project and server">
                {models.length > 0 ? (
                  <Select name="model" defaultValue={v.model} required>{options(models)}</Select>
                ) : (
                  <Input name="model" defaultValue={v.model} placeholder="llm" pattern="[a-z0-9][a-z0-9\-]{0,38}" required />
                )}
              </Field>
              <Field label="Tools" hint="the environment's MCP gateway">
                <Select name="mcp" defaultValue={v.mcp ?? gateways[0]?.value ?? ""}>
                  <option value="">No tools</option>
                  {options(gateways)}
                </Select>
              </Field>
              <Field label="Tool approval">
                <Select name="tool_approval" defaultValue={v.tool_approval ?? "auto"}>
                  <option value="auto">Automatic: allowlisted tools run without asking</option>
                  <option value="client">API clients approve each call</option>
                </Select>
              </Field>
              <Field label="Max iterations" hint="tool-calling rounds per request">
                <Input name="max_iterations" type="number" min={1} max={500} defaultValue={v.max_iterations} placeholder="30" />
              </Field>
            </Grid>
            <Field label="Description" hint="optional">
              <Input name="description" defaultValue={v.description} placeholder="Triages new GitHub issues" maxLength={1000} />
            </Field>
            <Field label="Instruction" hint="the agent's system prompt">
              <Textarea name="instruction" defaultValue={v.instruction} required className="min-h-32"
                placeholder={"You triage GitHub issues in acme/api. Label each new issue and summarize it."} />
            </Field>
            <Field label="Limit to tools" hint="optional; one tool name per line">
              <Textarea name="tools" defaultValue={v.tools} placeholder={"list_issues\nissue_read"} className="min-h-14" />
            </Field>
          </>
        )}

        {kind === "external" && (
          <>
            <Hidden name="provider" value={providerId} />
            <Field label="Provider">
              <ChoiceCards name="provider_choice" value={providerId} onChange={setProviderId}
                options={providers.map((p) => ({ value: p.id, label: p.label }))} />
            </Field>
            <Grid>
              <Field label="Model" hint={`the provider's model id${provider ? `, e.g. ${provider.example_model}` : ""}`}>
                <Input name="external_model" defaultValue={v.external_model} placeholder={provider?.example_model} required />
              </Field>
              <Field label="API key secret" hint={provider?.needs_key === false ? "optional" : "project secret with your provider key"}>
                <Input key={providerId} name="key_secret" defaultValue={v.key_secret ?? provider?.key_secret} placeholder={provider?.key_secret}
                  pattern={secretPattern} required={provider?.needs_key !== false} />
              </Field>
              <Field label="Base URL" hint={provider?.needs_base ? "required" : "optional; leave empty for the provider's default"}>
                <Input name="api_base" defaultValue={v.api_base} placeholder={provider?.needs_base ? "http://my-llm:8000/v1" : "provider default"}
                  required={provider?.needs_base} />
              </Field>
              <Field label="Request timeout" hint="seconds before the gateway gives up on a request">
                <Input name="request_timeout" defaultValue={v.request_timeout} type="number" min={1} max={3600} placeholder="600" />
              </Field>
            </Grid>
            <p className="text-sm text-fg-muted">
              Nothing runs on your servers. The gateway calls the provider with the key from the project secret, so project API keys,
              limits, budgets and usage work exactly like your own models. Add the key under Environments &amp; secrets first.
            </p>
          </>
        )}

        {kind === "model" ? (
          <>
            <Hidden name="source" value={source} />
            <Field label="Weights from">
              <ChoiceCards name="source_choice" value={source} onChange={setSource} options={SOURCES} />
            </Field>
            <Grid>
              {hub && (
                <>
                  <Field label={source === "modelscope" ? "ModelScope model" : "Hugging Face model"}>
                    <Input name="hf_repo" defaultValue={v.hf_repo} placeholder="Qwen/Qwen2.5-7B-Instruct" required />
                  </Field>
                  <Field label="Revision" hint="branch, tag or commit">
                    <Input name="revision" defaultValue={v.revision} placeholder={source === "modelscope" ? "master" : "main"} />
                  </Field>
                  {source === "huggingface" && (
                    <Field label="Mirror" hint="optional HF-compatible endpoint">
                      <Input name="hf_endpoint" defaultValue={v.hf_endpoint} type="url" placeholder="https://hf-mirror.com" />
                    </Field>
                  )}
                  <Field label="Access token secret" hint={source === "modelscope" ? "for private models" : "for gated or private models"}>
                    <Input name="hf_token_secret" defaultValue={v.hf_token_secret} placeholder={source === "modelscope" ? "MODELSCOPE_TOKEN" : "HF_TOKEN"} pattern={secretPattern} />
                  </Field>
                </>
              )}
              {source === "local" && (
                <Field label="Folder" hint="inside the server's local models directory" className="sm:col-span-2">
                  <Input name="local_path" defaultValue={v.local_path} placeholder="llama-3.1-8b-finetune" required
                    pattern="[A-Za-z0-9_][A-Za-z0-9_.\-]*(/[A-Za-z0-9_][A-Za-z0-9_.\-]*)*" />
                </Field>
              )}
              {source === "s3" && (
                <>
                  <Field label="S3 URL"><Input name="s3_url" defaultValue={v.s3_url} placeholder="s3://models/llama-3.1-8b" pattern="s3://.+" required /></Field>
                  <Field label="Endpoint" hint="MinIO or other S3-compatible; empty = AWS">
                    <Input name="s3_endpoint" defaultValue={v.s3_endpoint} type="url" placeholder="https://minio.internal:9000" />
                  </Field>
                  <Field label="Region" hint="optional"><Input name="s3_region" defaultValue={v.s3_region} placeholder="us-east-1" /></Field>
                  <div />
                  <Field label="Access key secret" hint="empty for a public bucket">
                    <Input name="s3_access_key_secret" defaultValue={v.s3_access_key_secret} placeholder="S3_ACCESS_KEY" pattern={secretPattern} />
                  </Field>
                  <Field label="Secret key secret">
                    <Input name="s3_secret_key_secret" defaultValue={v.s3_secret_key_secret} placeholder="S3_SECRET_KEY" pattern={secretPattern} />
                  </Field>
                </>
              )}
            </Grid>
            {source === "local" && (
              <p className="-mt-2 text-sm text-fg-muted">
                The folder must be in Hugging Face layout (<code>config.json</code>, weights, tokenizer) under the agent&apos;s
                local models directory, <code>/var/lib/byrgi/local-models</code> by default (<code>--local-models-dir</code>). It is mounted read-only.
              </p>
            )}
            {source === "s3" && (
              <p className="-mt-2 text-sm text-fg-muted">
                The prefix must hold a model folder in Hugging Face layout. The server downloads it into its model cache, checks sizes and
                MD5s, and downloads again only when objects change.
              </p>
            )}
            <Grid>
              <Field label="GPUs" hint="tensor parallel size"><Input name="gpu_count" type="number" min={1} max={16} defaultValue={v.gpu_count ?? 1} /></Field>
              <Field label="Max context length" hint="optional">
                <Input name="max_model_len" defaultValue={v.max_model_len} type="number" min={0} placeholder="model default" />
              </Field>
              <Field label="GPU memory utilization">
                <Input name="gpu_memory_utilization" defaultValue={v.gpu_memory_utilization} type="number" step="0.01" min={0.1} max={0.98} placeholder="0.90" />
              </Field>
              <Field label="Request timeout" hint="seconds before the gateway gives up on a request">
                <Input name="request_timeout" defaultValue={v.request_timeout} type="number" min={1} max={3600} placeholder="600" />
              </Field>
            </Grid>
            <Checkbox name="cpu" defaultChecked={v.cpu === "on"} label="Run on CPU"
              hint="No GPU needed; slow, for tiny models such as HuggingFaceTB/SmolLM2-135M-Instruct (GPU fields are ignored)." />
            <Field label="Extra vLLM arguments" hint="one per line">
              <Textarea name="extra_args" defaultValue={v.extra_args} placeholder={"--enable-prefix-caching"} />
            </Field>
            {hub && <Checkbox name="license_ack" label="I have reviewed and accept this model's license" />}
          </>
        ) : kind !== "app" ? null : (
          <>
            <Grid>
              <Field label="Image"><Input name="image" defaultValue={v.image} placeholder="ghcr.io/open-webui/open-webui:main" required /></Field>
              <Field label="Container port" hint="required with a domain">
                <Input name="port" defaultValue={v.port} type="number" min={0} max={65535} placeholder="8080" />
              </Field>
              <Field label="Environment" hint="KEY=value, one per line"><Textarea name="env" defaultValue={v.env} placeholder={"WEBUI_AUTH=true"} /></Field>
              <Field label="Secrets" hint="ENV_VAR=SECRET_NAME">
                <Textarea name="secrets" defaultValue={v.secrets} placeholder={"OPENAI_API_KEY=MODEL_LLM_API_KEY"} />
              </Field>
            </Grid>
            <Field label="Use models" hint="model service names, one per line; injects NAME_BASE_URL, NAME_API_KEY, NAME_MODEL">
              <Textarea name="models" defaultValue={v.models} placeholder="llm" className="min-h-14" />
            </Field>
            <Field label="Volumes" hint="name:/path, one per line; kept across redeploys, scoped to the environment">
              <Textarea name="volumes" defaultValue={v.volumes} placeholder="data:/app/data" className="min-h-14" />
            </Field>
          </>
        )}

        {state.error && (
          <Notice tone={state.code === "license_ack_required" ? "warning" : "danger"} className="mb-0">
            {state.error}
            {(state.code === "vram_insufficient" || state.code === "disk_insufficient") && (
              <Checkbox name="force" label="Deploy anyway" className="mt-2" />
            )}
          </Notice>
        )}
        <div><Button disabled={pending}>{pending ? "Checking…" : "Deploy"}</Button></div>
      </form>
    </Card>
  );
}

export function ApiKeyForm({ project, envs, env, models, disabled }: {
  project: string; envs: string[]; env: string;
  /** Model services of the project: public gateway name and environment. */
  models: { name: string; environment: string; running: boolean }[];
  disabled?: string;
}) {
  const [state, action, pending] = useActionState(createApiKey, empty);
  const v = state.values ?? {};
  const [scopeEnv, setScopeEnv] = useState(v.environment ?? env);
  const { close } = useModal();
  if (disabled) return <Notice tone="warning" title="API keys are unavailable" className="mb-0">{disabled}</Notice>;
  const choices = models.filter((m) => !scopeEnv || m.environment === scopeEnv);
  if (state.result?.key) {
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="success" title="Copy this key now. It is shown only once." className="mb-0" />
        <CodeBlock>{state.result.key}</CodeBlock>
        {state.result.base_url && (
          <CodeBlock>{`curl ${state.result.base_url}/chat/completions \\
  -H "Authorization: Bearer ${state.result.key}" -H "Content-Type: application/json" \\
  -d '{"model":"${state.result.models.split(", ")[0] || `${project}/<model>`}","messages":[{"role":"user","content":"Hello"}]}'`}</CodeBlock>
        )}
        <span className="text-xs text-fg-muted">Can call now: {state.result.models || "nothing running yet; matching models are added automatically once they run"}</span>
        <div className="flex justify-end"><Button type="button" onClick={close}>Done</Button></div>
      </div>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-4">
      <Hidden name="project" value={project} />
      <Grid>
        <Field label="Name"><Input name="name" defaultValue={v.name} placeholder={`backend-${env}`} maxLength={64} required autoFocus /></Field>
        <Field label="Environment" hint="which models the key reaches">
          <Select name="environment" value={scopeEnv} onChange={(e) => setScopeEnv(e.target.value)}>
            <option value="">All environments</option>
            {envs.map((e) => <option key={e} value={e}>{e} only</option>)}
          </Select>
        </Field>
        <Field label="Expires after" hint="days; empty = never">
          <Input name="expires_in_days" type="number" min={0} max={3650} defaultValue={v.expires_in_days} placeholder="never" />
        </Field>
        <Field label="Requests per minute"><Input name="rpm_limit" type="number" min={0} defaultValue={v.rpm_limit} placeholder="no limit" /></Field>
        <Field label="Tokens per minute"><Input name="tpm_limit" type="number" min={0} defaultValue={v.tpm_limit} placeholder="no limit" /></Field>
        <Field label="Parallel requests"><Input name="max_parallel" type="number" min={0} defaultValue={v.max_parallel} placeholder="no limit" /></Field>
        <Field label="Budget" hint="USD, models with a cost">
          <Input name="max_budget" type="number" min={0} step="0.01" defaultValue={v.max_budget} placeholder="no limit" />
        </Field>
        <Field label="Budget resets every" hint="e.g. 30d, 1mo">
          <Input name="budget_duration" defaultValue={v.budget_duration} placeholder="lifetime" pattern="[0-9]{1,4}(s|m|h|d|mo)" />
        </Field>
      </Grid>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-fg">
          Models <span className="ml-1.5 font-normal text-fg-subtle">leave all unticked for every model{scopeEnv ? ` in ${scopeEnv}` : ""}, including ones deployed later</span>
        </legend>
        {choices.length === 0 ? (
          <p className="text-sm text-fg-muted">No model services {scopeEnv ? `in ${scopeEnv}` : "in this project"} yet.</p>
        ) : (
          <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            {choices.map((m) => (
              <Checkbox key={m.name} name="model" value={m.name} label={<code>{m.name}</code>} hint={m.running ? undefined : "not running"} />
            ))}
          </div>
        )}
      </fieldset>
      <ErrorText>{state.error}</ErrorText>
      <ModalActions><Button disabled={pending}>{pending ? "Creating…" : "Create key"}</Button></ModalActions>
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
    <Card title={current ? "Change what this project may use" : "Allow in this project"}>
      <form action={action} className="flex flex-col gap-6">
        <Hidden name="gateway" value={gateway} />
        <Hidden name="server" value={server.name} />

        {server.secrets.length > 0 && (
          <div className="flex flex-col gap-3">
            <div>
              <h3>Secrets</h3>
              <p className="text-xs text-fg-muted">Map each secret to a project secret. The value goes only to this server&apos;s container. Missing one? Add it under Environments &amp; secrets first.</p>
            </div>
            {server.secrets.map((s) => (
              <Field key={s.name} label={s.name} hint={`${s.env}${s.description ? ` · ${s.description}` : ""}`}>
                <Select name={`secret:${s.name}`} defaultValue={current?.secrets?.[s.name] ?? ""} required>
                  <option value="">Choose a project secret</option>
                  {secrets.map((n) => <option key={n} value={n}>{n}</option>)}
                </Select>
              </Field>
            ))}
          </div>
        )}

        {server.settings.length > 0 && (
          <div className="flex flex-col gap-3">
            <h3>Settings</h3>
            <Grid>
              {server.settings.map((s) => (
                <Field key={s.name} label={`${s.name}${s.required ? " *" : ""}`} hint={s.description}>
                  <Input name={`set:${s.name}`} defaultValue={current?.config?.[s.name]} required={s.required} />
                </Field>
              ))}
            </Grid>
          </div>
        )}

        <div className="flex flex-col gap-3">
          <h3>Tools</h3>
          <Checkbox name="all_tools" defaultChecked={all} label={`All tools${server.dynamic_tools ? " (including ones discovered at runtime)" : ""}`} />
          {tools.length > 0 && (
            <>
              <p className="text-xs text-fg-muted">Or untick “All tools” and pick the ones agents may call. Anything else is rejected by the gateway.</p>
              <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                {tools.map((t) => <Checkbox key={t} name="tool" value={t} defaultChecked={chosen.has(t)} label={<code>{t}</code>} />)}
              </div>
            </>
          )}
        </div>
        {state.error && <Notice tone="danger" className="mb-0">{state.error}</Notice>}
        <div><Button disabled={pending}>{pending ? "Saving…" : current ? "Save and redeploy the gateway" : "Allow and redeploy the gateway"}</Button></div>
      </form>
    </Card>
  );
}

export function EnvironmentForm({ project, envs }: { project: string; envs: string[] }) {
  const [state, action, pending] = useActionState(createEnvironment, empty);
  useCloseOnSuccess(state);
  return (
    <form action={action} className="flex flex-col gap-4">
      <Hidden name="project" value={project} />
      <Field label="Name" hint="lowercase, up to 21 characters"><Input name="name" placeholder="staging" pattern="[a-z0-9][a-z0-9\-]{0,20}" required autoFocus /></Field>
      <Field label="Copy secrets from" hint="optional">
        <Select name="copy_secrets_from" defaultValue="">
          <option value="">Start empty</option>
          {envs.map((e) => <option key={e} value={e}>{e}</option>)}
        </Select>
      </Field>
      <p className="text-xs text-fg-muted">Each environment has its own Docker network, secrets and services; model names get the environment in them (<code>{project}/&lt;env&gt;/&lt;service&gt;</code>).</p>
      <ErrorText>{state.error}</ErrorText>
      <ModalActions><Button disabled={pending}>{pending ? "Creating…" : "Create environment"}</Button></ModalActions>
    </form>
  );
}

export function DeleteEnvironmentButton({ project, env }: { project: string; env: string }) {
  const [state, action, pending] = useActionState(deleteEnvironment, empty);
  return (
    <form action={action} className="flex flex-col items-end gap-1"
      onSubmit={(e) => { if (!confirm(`Delete the ${env} environment and its secrets? This cannot be undone.`)) e.preventDefault(); }}>
      <Hidden name="project" value={project} />
      <Hidden name="env" value={env} />
      <Button variant="danger" size="sm" disabled={pending}>Delete</Button>
      {state.error && <span className="max-w-64 text-right text-xs text-danger">{state.error}</span>}
    </form>
  );
}

/** Submit button that asks before an irreversible action. */
export function ConfirmButton({ message, children, ...props }: ComponentProps<typeof Button> & { message: string }) {
  return <Button {...props} onClick={(e) => { if (!confirm(message)) e.preventDefault(); }}>{children}</Button>;
}
