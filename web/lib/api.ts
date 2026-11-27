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
  };
};
export type Project = { id: string; slug: string; name: string; environments: string[] };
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
  kind: "app" | "model";
  driver: string;
  server_id: string;
  server_name: string;
  spec: Record<string, unknown>;
  status: string;
  endpoint?: string;
  created_at: string;
  deployments?: Deployment[];
};

export function gib(v: string | number | undefined): string {
  const n = Number(v ?? 0);
  return `${(n / 2 ** 30).toFixed(n >= 10 * 2 ** 30 ? 0 : 1)} GiB`;
}
