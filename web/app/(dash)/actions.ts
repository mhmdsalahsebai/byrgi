"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { auth } from "@/lib/auth";
import { ForbiddenError, requirePermission, requireSession } from "@/lib/authz";
import type { Permission } from "@/lib/permissions";

export type FormState = { error?: string; code?: string; result?: Record<string, string>; values?: Record<string, string> };

function fail(e: unknown): FormState {
  if (e instanceof ForbiddenError) return { error: e.message, code: "forbidden" };
  if (e instanceof ApiError) return { error: e.message, code: String(e.details?.code ?? "") };
  throw e;
}

export async function addServer(_: FormState, formData: FormData): Promise<FormState> {
  const denied = await guard({ server: ["add"] });
  if (denied) return denied;
  try {
    const out = await api<{ install_command: string; expires_at: string }>("/api/v1/servers/join-tokens", {
      method: "POST",
      body: { name: String(formData.get("name") ?? "").trim() },
    });
    revalidatePath("/servers");
    return { result: { command: out.install_command, expires_at: out.expires_at } };
  } catch (e) {
    return fail(e);
  }
}

export async function createProject(_: FormState, formData: FormData): Promise<FormState> {
  const denied = await guard({ project: ["create"] });
  if (denied) return denied;
  const slug = String(formData.get("slug") ?? "").trim();
  try {
    await api("/api/v1/projects", {
      method: "POST",
      body: { slug, name: String(formData.get("name") ?? "").trim() },
    });
  } catch (e) {
    const values: Record<string, string> = {};
    formData.forEach((v, k) => { if (typeof v === "string") values[k] = v; });
    return { ...fail(e), values };
  }
  if (formData.get("make_default") === "on") await savePrefs({ defaultProject: slug, onboarded: true });
  else if (formData.get("onboarding") === "1") await savePrefs({ onboarded: true });
  revalidatePath("/", "layout"); // the project switcher lists it
  return { result: { slug, then: formData.get("then") === "deploy" ? "deploy" : "open" } };
}

// ---------- dashboard preferences (stored on the user) ----------

async function savePrefs(body: { defaultProject?: string; onboarded?: boolean }) {
  await auth.api.updateUser({ headers: await headers(), body });
}

/** Sets (or, with an empty slug, clears) the project opened on sign-in. */
export async function setDefaultProject(formData: FormData) {
  await requireSession();
  const slug = String(formData.get("project") ?? "");
  if (slug) {
    const projects = await api<{ slug: string }[]>("/api/v1/projects");
    if (!projects.some((p) => p.slug === slug)) return;
  }
  await savePrefs({ defaultProject: slug, onboarded: true });
  revalidatePath("/", "layout");
  const next = String(formData.get("next") ?? "");
  if (next.startsWith("/") && !next.startsWith("//")) redirect(next);
}

/** Closes the welcome dialog for good without creating anything. */
export async function finishOnboarding() {
  await requireSession();
  await savePrefs({ onboarded: true });
  revalidatePath("/", "layout");
}

const projectPath = (slug: string) => `/projects/${encodeURIComponent(slug)}`;
const envQ = (env: string) => `?env=${encodeURIComponent(env || "production")}`;

export async function setSecret(_: FormState, formData: FormData): Promise<FormState> {
  const denied = await guard({ project: ["secrets"] });
  if (denied) return denied;
  const slug = String(formData.get("project"));
  const env = String(formData.get("env") ?? "");
  try {
    await api(`/api/v1/projects/${encodeURIComponent(slug)}/secrets/${encodeURIComponent(String(formData.get("name")))}${envQ(env)}`, {
      method: "PUT",
      body: { value: String(formData.get("value") ?? "") },
    });
  } catch (e) {
    return fail(e);
  }
  revalidatePath(projectPath(slug), "layout");
  return { result: { name: String(formData.get("name")) } };
}

export async function deleteSecret(formData: FormData) {
  await requirePermission({ project: ["secrets"] });
  const slug = String(formData.get("project"));
  await api(`/api/v1/projects/${encodeURIComponent(slug)}/secrets/${encodeURIComponent(String(formData.get("name")))}${envQ(String(formData.get("env") ?? ""))}`,
    { method: "DELETE" });
  revalidatePath(projectPath(slug), "layout");
}

// ---------- environments ----------

export async function createEnvironment(_: FormState, formData: FormData): Promise<FormState> {
  const denied = await guard({ project: ["create"] });
  if (denied) return denied;
  const slug = String(formData.get("project"));
  const name = String(formData.get("name") ?? "").trim();
  let out: { secrets_copied: number };
  try {
    out = await api(`/api/v1/projects/${encodeURIComponent(slug)}/environments`, {
      method: "POST",
      body: { name, copy_secrets_from: String(formData.get("copy_secrets_from") ?? "") || undefined },
    });
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/", "layout");
  return { result: { name, secrets_copied: String(out.secrets_copied) } };
}

export async function deleteEnvironment(_: FormState, formData: FormData): Promise<FormState> {
  const denied = await guard({ project: ["create"] });
  if (denied) return denied;
  const slug = String(formData.get("project"));
  try {
    await api(`/api/v1/projects/${encodeURIComponent(slug)}/environments/${encodeURIComponent(String(formData.get("env")))}`, { method: "DELETE" });
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/", "layout");
  redirect(`${projectPath(slug)}/settings`);
}

// Every action checks the caller's role first; hidden buttons are not the check.
async function guard(permission: Permission): Promise<FormState | null> {
  try {
    await requirePermission(permission);
    return null;
  } catch (e) {
    return fail(e);
  }
}

function lines(v: FormDataEntryValue | null): string[] {
  return String(v ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
}

function pairs(v: FormDataEntryValue | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of lines(v)) {
    const i = l.indexOf("=");
    if (i > 0) out[l.slice(0, i).trim()] = l.slice(i + 1).trim();
  }
  return out;
}

export async function deploy(_: FormState, formData: FormData): Promise<FormState> {
  const denied = await guard({ service: ["deploy"] });
  if (denied) return denied;
  const kind = formData.get("kind");
  const num = (k: string) => Number(formData.get(k) || 0);
  // The project field is "<slug>/<environment>".
  const [project, environment] = String(formData.get("project") ?? "").split("/");
  const body: Record<string, unknown> = {
    project,
    environment: environment || undefined,
    name: String(formData.get("name") ?? "").trim(),
    server_id: formData.get("server_id"),
    force: formData.get("force") === "on",
  };
  const str = (k: string) => String(formData.get(k) ?? "").trim();
  if (kind === "model") {
    const source = str("source") || "huggingface";
    body.vllm = {
      source,
      hf_repo: source === "huggingface" || source === "modelscope" ? str("hf_repo") : undefined,
      revision: str("revision"),
      hf_endpoint: source === "huggingface" ? str("hf_endpoint") : undefined,
      local_path: source === "local" ? str("local_path") : undefined,
      s3: source === "s3" ? {
        url: str("s3_url"), endpoint: str("s3_endpoint"), region: str("s3_region"),
        access_key_secret: str("s3_access_key_secret"), secret_key_secret: str("s3_secret_key_secret"),
      } : undefined,
      cpu: formData.get("cpu") === "on",
      gpu_count: formData.get("cpu") === "on" ? 0 : num("gpu_count") || 1,
      domain: str("domain"),
      max_model_len: num("max_model_len"),
      request_timeout: num("request_timeout"),
      gpu_memory_utilization: num("gpu_memory_utilization"),
      hf_token_secret: str("hf_token_secret"),
      license_ack: formData.get("license_ack") === "on",
      extra_args: lines(formData.get("extra_args")),
    };
  } else if (kind === "external") {
    delete body.server_id;
    body.external = { provider: str("provider"), model: str("external_model"), key_secret: str("key_secret"), api_base: str("api_base"),
      request_timeout: num("request_timeout") };
  } else if (kind === "mcp") {
    body.mcp = { block_network: formData.get("block_network") === "on" };
  } else if (kind === "agent") {
    body.agent = {
      model: String(formData.get("model") ?? "").trim(),
      mcp: String(formData.get("mcp") ?? "").trim(),
      instruction: String(formData.get("instruction") ?? ""),
      description: String(formData.get("description") ?? "").trim(),
      tools: lines(formData.get("tools")),
      max_iterations: num("max_iterations"),
      tool_approval: String(formData.get("tool_approval") ?? "auto"),
      domain: String(formData.get("domain") ?? "").trim(),
    };
  } else {
    body.app = {
      image: String(formData.get("image") ?? "").trim(),
      port: num("port"),
      domain: String(formData.get("domain") ?? "").trim(),
      env: pairs(formData.get("env")),
      secrets: pairs(formData.get("secrets")),
      models: lines(formData.get("models")),
      // "name:/target", one per line: a Docker volume scoped to the project environment.
      volumes: lines(formData.get("volumes")).map((l) => {
        const i = l.indexOf(":");
        return i > 0 ? { name: l.slice(0, i).trim(), target: l.slice(i + 1).trim() } : { name: l, target: "" };
      }),
    };
  }
  let out: { service_id: string; api_key?: string; api_key_secret?: string };
  try {
    out = await api("/api/v1/services", { method: "POST", body });
  } catch (e) {
    // React resets the form after an action; send the input back so the
    // user only has to tick the license / force box and resubmit.
    const values: Record<string, string> = {};
    formData.forEach((v, k) => { if (typeof v === "string") values[k] = v; });
    return { ...fail(e), values };
  }
  if (out.api_key) {
    // Show the generated key once, on the result screen.
    return { result: { kind: String(kind), service_id: out.service_id, api_key: out.api_key, api_key_secret: out.api_key_secret ?? "" } };
  }
  redirect(`/services/${out.service_id}`);
}

export async function serviceAction(formData: FormData) {
  await requirePermission({ service: ["manage"] });
  const id = String(formData.get("id"));
  const action = String(formData.get("action"));
  if (action === "delete") {
    await api(`/api/v1/services/${encodeURIComponent(id)}`, { method: "DELETE" });
    revalidatePath("/", "layout");
    redirect(String(formData.get("back") || "/services"));
  }
  if (action !== "redeploy" && action !== "stop") return;
  await api(`/api/v1/services/${encodeURIComponent(id)}/${action}`, { method: "POST", body: {} });
  revalidatePath("/", "layout");
}

// Spec key in a release body for each driver that can have a public domain.
const domainSpecKey: Record<string, string> = { app: "app", "model.vllm": "vllm", "agent.cagent": "agent" };

// setDomain deploys a new release of the service with its latest spec and a
// new public domain (empty removes it).
export async function setDomain(_: FormState, formData: FormData): Promise<FormState> {
  const denied = await guard({ service: ["manage"] });
  if (denied) return denied;
  const id = String(formData.get("id"));
  const domain = String(formData.get("domain") ?? "").trim().toLowerCase();
  try {
    const svc = await api<{ driver: string; spec: Record<string, unknown> }>(`/api/v1/services/${encodeURIComponent(id)}`);
    const key = domainSpecKey[svc.driver];
    if (!key) return { error: "This kind of service has no public domain." };
    if ((svc.spec.domain ?? "") === domain) return { error: "The domain is unchanged." };
    await api(`/api/v1/services/${encodeURIComponent(id)}/releases`, { method: "POST", body: { [key]: { ...svc.spec, domain } } });
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/services/${id}`);
  return { result: { domain } };
}

const optNum = (v: FormDataEntryValue | null) => Number(String(v ?? "").trim() || 0);

export async function createApiKey(_: FormState, formData: FormData): Promise<FormState> {
  const denied = await guard({ project: ["keys"] });
  if (denied) return denied;
  const slug = String(formData.get("project"));
  try {
    const out = await api<{ id: string; key: string; base_url: string; models: string[] }>(
      `/api/v1/projects/${encodeURIComponent(slug)}/api-keys`,
      {
        method: "POST",
        body: {
          name: String(formData.get("name") ?? "").trim(),
          rpm_limit: optNum(formData.get("rpm_limit")),
          tpm_limit: optNum(formData.get("tpm_limit")),
          max_parallel: optNum(formData.get("max_parallel")),
          max_budget: optNum(formData.get("max_budget")),
          budget_duration: String(formData.get("budget_duration") ?? "").trim(),
          expires_in_days: optNum(formData.get("expires_in_days")),
          environment: String(formData.get("environment") ?? "") || undefined,
          models: formData.getAll("model").map(String),
        },
      },
    );
    revalidatePath(projectPath(slug), "layout");
    return { result: { key: out.key, base_url: out.base_url, models: out.models.join(", ") } };
  } catch (e) {
    const values: Record<string, string> = {};
    formData.forEach((v, k) => { if (typeof v === "string") values[k] = v; });
    return { ...fail(e), values };
  }
}

export async function revokeApiKey(formData: FormData) {
  await requirePermission({ project: ["keys"] });
  const slug = String(formData.get("project"));
  await api(`/api/v1/projects/${encodeURIComponent(slug)}/api-keys/${encodeURIComponent(String(formData.get("id")))}`, { method: "DELETE" });
  revalidatePath(projectPath(slug), "layout");
}

export async function purgeCache(formData: FormData) {
  await requirePermission({ server: ["purge"] });
  await api(`/api/v1/servers/${encodeURIComponent(String(formData.get("server_id")))}/cache/purge`, {
    method: "POST",
    body: { repo: String(formData.get("repo")), commit: String(formData.get("commit")) },
  });
  revalidatePath("/servers");
}

// ---------- MCP tool allowlist ----------

export async function allowMcpServer(_: FormState, formData: FormData): Promise<FormState> {
  const denied = await guard({ tools: ["allow"] });
  if (denied) return denied;
  const gateway = String(formData.get("gateway"));
  const server = String(formData.get("server"));
  const all = formData.get("all_tools") === "on";
  const secrets: Record<string, string> = {};
  const config: Record<string, string> = {};
  formData.forEach((v, k) => {
    if (typeof v !== "string" || !v.trim()) return;
    if (k.startsWith("secret:")) secrets[k.slice(7)] = v.trim();
    if (k.startsWith("set:")) config[k.slice(4)] = v.trim();
  });
  try {
    await api(`/api/v1/services/${encodeURIComponent(gateway)}/mcp/servers/${encodeURIComponent(server)}`, {
      method: "PUT",
      body: { tools: all ? [] : formData.getAll("tool").map(String), secrets, config },
    });
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/mcp");
  redirect(`/services/${gateway}`);
}

export async function removeMcpServer(formData: FormData) {
  await requirePermission({ tools: ["allow"] });
  const gateway = String(formData.get("gateway"));
  await api(`/api/v1/services/${encodeURIComponent(gateway)}/mcp/servers/${encodeURIComponent(String(formData.get("server")))}`, { method: "DELETE" });
  revalidatePath(`/services/${gateway}`);
  revalidatePath("/mcp");
}
