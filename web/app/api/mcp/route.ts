import { requireMcpAuth } from "@better-auth/mcp";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import type { JWTPayload } from "jose";
import { z } from "zod";
import { api, type ManagedModel, type Project, type Server, type Service } from "@/lib/api";
import { auth, MCP_RESOURCE } from "@/lib/auth";
import { chatModels, gatewayChat, gatewayConfigured } from "@/lib/gateway";
import { roleCan } from "@/lib/permissions";

// Byrgi as an MCP server. Clients sign in with OAuth (better-auth MCP plugin);
// tools run as the signed-in user, limited by the token's scopes and the
// user's current role.
export const dynamic = "force-dynamic";

const text = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });
const deny = (why: string) => ({ ...text(why), isError: true });

async function currentUser(claims: JWTPayload) {
  if (!claims.sub) return null;
  const ctx = await auth.$context;
  const user = (await ctx.internalAdapter.findUserById(claims.sub)) as { id: string; role?: string; banned?: boolean } | null;
  return user && !user.banned ? user : null;
}

function server(claims: JWTPayload) {
  const scopes = new Set(String(claims.scope ?? "").split(" "));
  const s = new McpServer({ name: "byrgi", version: "0.1.0" });
  const read = () => scopes.has("byrgi:read") ? null : deny("This connection was not granted the byrgi:read scope.");

  s.registerTool("list_projects", { title: "List projects", description: "Projects and their environments.", annotations: { readOnlyHint: true } },
    async () => read() ?? text((await api<Project[]>("/api/v1/projects")).map((p) => ({ slug: p.slug, name: p.name, environments: p.environments }))));

  s.registerTool("list_services", {
    title: "List services", description: "Deployed models, apps, agents and MCP gateways with their status.",
    inputSchema: z.object({ project: z.string().optional().describe("project slug") }), annotations: { readOnlyHint: true },
  }, async ({ project }) => read() ?? text((await api<Service[]>(`/api/v1/services${project ? `?project=${encodeURIComponent(project)}` : ""}`))
    .map((x) => ({ id: x.id, name: x.name, project: x.project, environment: x.environment, kind: x.kind, status: x.status, server: x.server_name, endpoint: x.endpoint ?? null }))));

  s.registerTool("list_models", { title: "List models", description: "Models with gateway names, status and 30-day usage.", annotations: { readOnlyHint: true } },
    async () => read() ?? text((await api<ManagedModel[]>("/api/v1/models")).map((m) => ({
      gateway_model: m.gateway_model, hf_repo: m.hf_repo, status: m.status, gateway_status: m.gateway_status, server: m.server_name,
      requests_30d: m.requests_30d, tokens_30d: m.tokens_30d,
    }))));

  s.registerTool("list_servers", { title: "List servers", description: "Servers with status and GPUs.", annotations: { readOnlyHint: true } },
    async () => read() ?? text((await api<Server[]>("/api/v1/servers")).map((x) => ({
      name: x.name, status: x.status, gpus: (x.capabilities.gpus ?? []).map((g) => g.name), last_seen_at: x.last_seen_at,
    }))));

  s.registerTool("chat", {
    title: "Chat with a model",
    description: "Send a prompt to a running Byrgi model through the gateway and return its reply.",
    inputSchema: z.object({
      model: z.string().describe("gateway model name, e.g. my-project/llm (see list_models)"),
      prompt: z.string().min(1).max(100_000),
      system: z.string().max(20_000).optional(),
      max_tokens: z.number().int().min(1).max(8192).optional(),
    }),
  }, async ({ model, prompt, system, max_tokens }) => {
    if (!scopes.has("byrgi:chat")) return deny("This connection was not granted the byrgi:chat scope.");
    const user = await currentUser(claims);
    if (!user || !roleCan(user.role, { playground: ["chat"] })) return deny("Your role cannot chat with models.");
    if (!gatewayConfigured()) return deny("The gateway is not configured for the dashboard.");
    if (!(await chatModels()).some((m) => m.gateway_model === model)) return deny(`Model ${model} is not running or not registered.`);
    const res = await gatewayChat({
      model, stream: false, userId: user.id, max_tokens,
      messages: [...(system ? [{ role: "system" as const, content: system }] : []), { role: "user" as const, content: prompt }],
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) return deny(body?.error?.message ?? `gateway error ${res.status}`);
    return text(body?.choices?.[0]?.message?.content ?? "");
  });

  return s;
}

const handle = requireMcpAuth(auth, async (req, claims) => {
  if (!(await currentUser(claims))) return Response.json({ error: "user not found or banned" }, { status: 403 });
  return createMcpHandler(() => server(claims)).fetch(req);
}, { resource: MCP_RESOURCE });

export { handle as GET, handle as POST, handle as DELETE };
