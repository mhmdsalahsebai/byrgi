import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { chatModels, gatewayChat, gatewayConfigured } from "@/lib/gateway";
import { roleCan } from "@/lib/permissions";

// Playground chat: streams a model's reply from the gateway as OpenAI-style SSE.
// Authenticated by the dashboard session cookie, or by a personal API key
// (x-api-key) that carries the playground:chat permission.
export const dynamic = "force-dynamic";

const Body = z.object({
  model: z.string().min(1).max(200),
  messages: z.array(z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string().max(200_000) })).min(1).max(200),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().min(1).max(32_768).optional(),
});

const err = (status: number, error: string) => Response.json({ error }, { status });

async function caller(req: Request): Promise<{ userId: string } | Response> {
  const key = req.headers.get("x-api-key");
  if (key) {
    const out = await auth.api.verifyApiKey({ body: { key, permissions: { playground: ["chat"] } } });
    if (!out.valid || !out.key) return err(out.error?.code === "RATE_LIMITED" ? 429 : 401, typeof out.error?.message === "string" ? out.error.message : "invalid API key");
    const userId = out.key.referenceId;
    // The key's owner must still hold the permission (role changed, banned).
    const ctx = await auth.$context;
    const user = (await ctx.internalAdapter.findUserById(userId)) as { role?: string; banned?: boolean } | null;
    if (!user || user.banned || !roleCan(user.role, { playground: ["chat"] })) return err(403, "forbidden");
    return { userId };
  }
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return err(401, "unauthorized");
  if (!roleCan(session.user.role, { playground: ["chat"] })) return err(403, "Your role cannot use the playground.");
  return { userId: session.user.id };
}

export async function POST(req: Request) {
  const who = await caller(req);
  if (who instanceof Response) return who;
  if (!gatewayConfigured()) return err(503, "The gateway is not configured for the dashboard (BYRGI_GATEWAY_URL, BYRGI_GATEWAY_MASTER_KEY).");

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return err(400, parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const body = parsed.data;

  // Only Byrgi-managed models; the master key could otherwise reach anything in LiteLLM.
  const models = await chatModels();
  if (!models.some((m) => m.gateway_model === body.model)) return err(404, `Model ${body.model} is not running or not registered in the gateway.`);

  const upstream = await gatewayChat({ ...body, stream: true, userId: who.userId, signal: req.signal });
  if (!upstream.ok || !upstream.body) {
    const text = await upstream.text();
    let message = text;
    try { message = JSON.parse(text)?.error?.message ?? text; } catch {}
    return err(upstream.status === 401 ? 502 : upstream.status, message || `gateway error ${upstream.status}`);
  }
  return new Response(upstream.body, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}
