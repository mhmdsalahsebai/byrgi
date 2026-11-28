import "server-only";

import { api, type ManagedModel } from "@/lib/api";

// Server-side access to the LiteLLM gateway for the playground and the MCP
// chat tool. The master key stays on the server; requests are tagged with
// the Byrgi user so they show up in LiteLLM's spend logs.
const GATEWAY = (process.env.BYRGI_GATEWAY_URL ?? "").replace(/\/$/, "");
const MASTER_KEY = process.env.BYRGI_GATEWAY_MASTER_KEY ?? "";

export const gatewayConfigured = () => !!GATEWAY && !!MASTER_KEY;

/** Models that can take a chat request right now: running and registered in the gateway. */
export async function chatModels(): Promise<ManagedModel[]> {
  const models = await api<ManagedModel[]>("/api/v1/models");
  return models.filter((m) => m.status === "running" && m.gateway_status === "registered" && m.gateway_model);
}

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
export type ChatParams = { model: string; messages: ChatMessage[]; temperature?: number; max_tokens?: number; stream: boolean; userId: string; signal?: AbortSignal };

export async function gatewayChat(p: ChatParams): Promise<Response> {
  return fetch(`${GATEWAY}/v1/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${MASTER_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: p.model,
      messages: p.messages,
      temperature: p.temperature,
      max_tokens: p.max_tokens,
      stream: p.stream,
      ...(p.stream ? { stream_options: { include_usage: true } } : {}),
      user: `byrgi-dashboard:${p.userId}`,
      metadata: { tags: ["byrgi-playground"] },
    }),
    signal: p.signal,
    cache: "no-store",
  });
}
