import "server-only";

// Server-side client for the Byrgi API. The admin token never reaches the browser.
const API = process.env.BYRGI_API_URL ?? "http://localhost:8080";
const TOKEN = process.env.BYRGI_ADMIN_TOKEN ?? "";

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: Record<string, unknown>) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(API + path, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, data?.error ?? res.statusText, data?.details);
  return data as T;
}

export type Gpu = { index: number; name: string; memory_total_bytes: string | number; memory_used_bytes: string | number; compute_capability: string };
export type Server = {
  id: string;
  name: string;
  status: "pending" | "online" | "offline";
  agent_version: string;
  last_seen_at: string | null;
  capabilities: {
    hostname?: string;
    os?: string;
    docker_version?: string;
    cpu_count?: number;
    memory_bytes?: string | number;
    disk_free_bytes?: string | number;
    disk_total_bytes?: string | number;
    nvidia_driver_version?: string;
    cuda_version?: string;
    nvidia_container_toolkit?: boolean;
    gpus?: Gpu[];
    warnings?: string[];
    model_cache?: CachedModel[];
  };
};
export type CachedModel = { repo: string; commit: string; bytes: string | number; complete: boolean; in_use: boolean };
export type Project = { id: string; slug: string; name: string; environments: string[] };
export type Environment = { name: string; services: number; secrets: number; api_keys: number; created_at: string };
export type Deployment = {
  id: string;
  version: number;
  phase: string;
  message: string;
  failure_reason: string;
  progress: number;
  created_at: string;
  updated_at: string;
  events?: { phase: string; message: string; created_at: string }[];
};
export type Service = {
  id: string;
  project: string;
  environment: string;
  name: string;
  kind: "app" | "model" | "mcp" | "agent";
  driver: string;
  server_id: string;
  server_name: string;
  spec: Record<string, unknown>;
  status: string;
  endpoint?: string;
  gateway?: { model: string; status: GatewayStatus; error: string; base_url: string };
  created_at: string;
  deployments?: Deployment[];
};

/** A hosted model provider the gateway can call. */
export type Provider = { id: string; label: string; key_secret: string; needs_base: boolean; needs_key: boolean; example_model: string };

export type GatewayStatus = "registered" | "unreachable" | "error" | "pending" | "disabled";
export type Gateway = { configured: boolean; healthy?: boolean; error?: string; public_url: string; usage_tracking: boolean };

export type ApiKey = {
  id: string;
  project: string;
  /** "" = every environment of the project. */
  environment: string;
  /** Public model names; empty = every model in scope. */
  models: string[];
  name: string;
  prefix: string;
  rpm_limit: number | null;
  tpm_limit: number | null;
  max_parallel: number | null;
  max_budget: number | null;
  budget_duration: string;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
  requests: number;
  total_tokens: number;
  spend: number;
  last_used_at: string | null;
};

export type UsageRow = {
  key?: string;
  name?: string;
  project?: string;
  requests: number;
  errors: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  spend: number;
};
export type Usage = { days: number; project: string; tracking: boolean; totals: UsageRow; by_day: UsageRow[]; by_model: UsageRow[]; by_key: UsageRow[] };

export type ManagedModel = {
  service_id: string;
  project: string;
  environment: string;
  name: string;
  server_id: string;
  server_name: string;
  server_status: "pending" | "online" | "offline";
  hf_repo: string;
  revision: string;
  /** huggingface | modelscope | local | s3 | external */
  source: string;
  /** Human label: repo, s3://..., local:..., or "Provider · model". */
  weights: string;
  provider: string;
  status: string;
  commit: string;
  license: string;
  gated: boolean;
  license_acked_at: string | null;
  weights_bytes: number;
  est_vram_bytes: number;
  gateway_model: string;
  gateway_status: GatewayStatus;
  gateway_error: string;
  requests_30d: number;
  tokens_30d: number;
};

export type McpServerEntry = { name: string; tools?: string[]; secrets?: Record<string, string>; config?: Record<string, string> };
export type McpSpec = { image: string; servers: McpServerEntry[]; block_network?: boolean; api_key_secret: string };
export type AgentSpec = {
  image: string; description?: string; instruction: string; model: string; mcp?: string; tools?: string[];
  max_iterations: number; tool_approval: "auto" | "client"; domain?: string; api_key_secret: string;
};

export type CatalogServer = {
  name: string;
  title: string;
  description: string;
  type: string;
  image?: string;
  icon?: string;
  category?: string;
  tags?: string[];
  license?: string;
  owner?: string;
  upstream?: string;
  readme?: string;
  tools?: string[];
  tool_count: number;
  dynamic_tools?: boolean;
  secrets: { name: string; env: string; description?: string; example?: string }[];
  settings: { name: string; description?: string; required: boolean }[];
  allow_hosts?: string[];
  supported: boolean;
  unsupported_reason?: string;
};
export type Catalog = { servers: CatalogServer[]; categories: Record<string, number> };

export type AuditEntry = { id: number; actor: string; action: string; target: string; details: Record<string, unknown>; created_at: string };
export type Secret = { name: string; updated_at: string };

export function num(n: number | string | undefined): string {
  const v = Number(n ?? 0);
  if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
  if (v >= 1e4) return `${(v / 1e3).toFixed(1)}k`;
  return v.toLocaleString("en-US");
}

export function gib(v: string | number | undefined): string {
  const n = Number(v ?? 0);
  return `${(n / 2 ** 30).toFixed(n >= 10 * 2 ** 30 ? 0 : 1)} GiB`;
}
