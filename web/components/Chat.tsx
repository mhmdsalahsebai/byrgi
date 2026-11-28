"use client";

import { ArrowCounterClockwise, ArrowUp, Robot, Square, User } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Button, Card, ErrorText, Field, Input, Pill, Select, Textarea, cn } from "@/components/ui";

type Msg = { role: "user" | "assistant"; content: string; reasoning?: string; stats?: Stats; error?: string };
type Stats = { ttftMs?: number; totalMs: number; promptTokens?: number; completionTokens?: number };
export type ChatModel = { id: string; label: string };

// Reads an OpenAI-style SSE stream and calls onDelta for each chunk.
async function readStream(res: Response, onDelta: (d: { content?: string; reasoning?: string; usage?: { prompt_tokens: number; completion_tokens: number } }) => void) {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const j = JSON.parse(data);
        if (j.error) throw new Error(j.error.message ?? String(j.error));
        const delta = j.choices?.[0]?.delta ?? {};
        onDelta({ content: delta.content ?? undefined, reasoning: delta.reasoning_content ?? delta.reasoning ?? undefined, usage: j.usage ?? undefined });
      } catch (e) {
        if (e instanceof SyntaxError) continue;
        throw e;
      }
    }
  }
}

export function Chat({ models, initialModel }: { models: ChatModel[]; initialModel?: string }) {
  const [model, setModel] = useState(initialModel && models.some((m) => m.id === initialModel) ? initialModel : models[0]?.id ?? "");
  const [system, setSystem] = useState("");
  const [temperature, setTemperature] = useState("0.7");
  const [maxTokens, setMaxTokens] = useState("1024");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [messages]);

  async function send() {
    const text = input.trim();
    if (!text || busy || !model) return;
    setError("");
    setInput("");
    const history: Msg[] = [...messages, { role: "user", content: text }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setBusy(true);
    const ctrl = new AbortController();
    abort.current = ctrl;
    const started = performance.now();
    let ttft: number | undefined;
    const update = (fn: (m: Msg) => Msg) => setMessages((ms) => [...ms.slice(0, -1), fn(ms[ms.length - 1])]);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: ctrl.signal,
        body: JSON.stringify({
          model,
          messages: [...(system.trim() ? [{ role: "system", content: system.trim() }] : []), ...history.map(({ role, content }) => ({ role, content }))],
          temperature: temperature === "" ? undefined : Number(temperature),
          max_tokens: maxTokens === "" ? undefined : Number(maxTokens),
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`);
      await readStream(res, (d) => {
        if ((d.content || d.reasoning) && ttft === undefined) ttft = performance.now() - started;
        update((m) => ({
          ...m,
          content: m.content + (d.content ?? ""),
          reasoning: d.reasoning ? (m.reasoning ?? "") + d.reasoning : m.reasoning,
          stats: d.usage ? { ...m.stats, totalMs: 0, promptTokens: d.usage.prompt_tokens, completionTokens: d.usage.completion_tokens } : m.stats,
        }));
      });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) update((m) => ({ ...m, error: e instanceof Error ? e.message : String(e) }));
    } finally {
      const totalMs = performance.now() - started;
      update((m) => ({ ...m, stats: { ...m.stats, ttftMs: ttft, totalMs } }));
      setBusy(false);
      abort.current = null;
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-4">
      <Card className="order-2 mb-0 self-start" title="Settings">
        <Field label="Model">
          <Select value={model} onChange={(e) => setModel(e.target.value)} disabled={busy}>
            {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </Select>
        </Field>
        <Field label="System prompt" hint="optional">
          <Textarea mono={false} value={system} onChange={(e) => setSystem(e.target.value)} placeholder="You are a helpful assistant." className="min-h-24" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Temperature">
            <Input type="number" min={0} max={2} step={0.1} value={temperature} onChange={(e) => setTemperature(e.target.value)} />
          </Field>
          <Field label="Max tokens">
            <Input type="number" min={1} max={32768} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} />
          </Field>
        </div>
        <Button type="button" variant="secondary" onClick={() => { setMessages([]); setError(""); }} disabled={busy || messages.length === 0}>
          <ArrowCounterClockwise className="size-3.5" aria-hidden /> New conversation
        </Button>
        <p className="text-xs text-fg-muted">Requests go through the gateway and count toward usage, tagged with your account.</p>
      </Card>

      <div className="flex min-h-140 flex-col rounded-lg border border-border bg-surface shadow-card xl:col-span-3">
        <div className="flex-1 overflow-y-auto p-5" aria-live="polite">
          {messages.length === 0 ? (
            <div className="grid h-full place-items-center py-16 text-center">
              <div>
                <span className="mx-auto mb-3 grid size-12 place-items-center rounded-full bg-accent-soft text-accent-text"><Robot className="size-6" aria-hidden /></span>
                <h2>Test a model</h2>
                <p className="mt-1 text-sm text-fg-muted">Send a prompt to <code>{model || "a model"}</code> and watch it stream back.</p>
              </div>
            </div>
          ) : (
            <ol className="flex flex-col gap-6">
              {messages.map((m, i) => <Message key={i} m={m} streaming={busy && i === messages.length - 1} />)}
            </ol>
          )}
          <div ref={bottom} />
        </div>
        <form className="border-t border-border p-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <ErrorText>{error}</ErrorText>
          <div className="flex items-end gap-2 rounded-md border border-border-strong bg-surface p-1.5 focus-within:border-primary focus-within:ring-3 focus-within:ring-ring">
            <Textarea mono={false} value={input} onChange={(e) => setInput(e.target.value)} rows={1} aria-label="Message"
              placeholder={model ? "Message… (Enter to send, Shift+Enter for a new line)" : "No model available"}
              disabled={!model}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
              className="max-h-48 min-h-9 resize-none border-0 focus:ring-0" />
            {busy ? (
              <Button type="button" variant="secondary" aria-label="Stop" onClick={() => abort.current?.abort()}><Square className="size-3.5" aria-hidden /></Button>
            ) : (
              <Button aria-label="Send" disabled={!input.trim() || !model}><ArrowUp className="size-4" aria-hidden /></Button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}

function Message({ m, streaming }: { m: Msg; streaming: boolean }) {
  const user = m.role === "user";
  const tps = m.stats?.completionTokens && m.stats.totalMs && m.stats.ttftMs !== undefined
    ? m.stats.completionTokens / Math.max(0.001, (m.stats.totalMs - m.stats.ttftMs) / 1000) : undefined;
  return (
    <li className="flex gap-3">
      <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", user ? "bg-subtle text-fg-muted" : "bg-accent-soft text-accent-text")}>
        {user ? <User className="size-4" aria-hidden /> : <Robot className="size-4" aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="mb-1 text-xs font-medium text-fg-muted">{user ? "You" : "Assistant"}</div>
        {m.reasoning && (
          <details className="mb-2 rounded-md border border-border bg-subtle px-3 py-2" open={streaming && !m.content}>
            <summary className="text-xs text-fg-muted">Reasoning</summary>
            <div className="mt-2 text-xs whitespace-pre-wrap text-fg-muted">{m.reasoning}</div>
          </details>
        )}
        {streaming && !m.content && !m.reasoning && <Waiting />}
        <div className="leading-relaxed break-words whitespace-pre-wrap">
          {m.content}
          {streaming && <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-accent align-text-bottom" />}
        </div>
        {m.error && <p className="mt-2 text-sm text-danger">{m.error}</p>}
        {!user && !streaming && m.stats && !m.error && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {m.stats.ttftMs !== undefined && <Pill>first token {Math.round(m.stats.ttftMs)} ms</Pill>}
            <Pill>total {(m.stats.totalMs / 1000).toFixed(1)} s</Pill>
            {m.stats.completionTokens !== undefined && <Pill>{m.stats.promptTokens} → {m.stats.completionTokens} tokens</Pill>}
            {tps !== undefined && Number.isFinite(tps) && <Pill tone="primary">{tps.toFixed(1)} tok/s</Pill>}
          </div>
        )}
      </div>
    </li>
  );
}

/** Shown until the first token arrives, so a slow or unreachable model is visible. */
function Waiting() {
  const [s, setS] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setS((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <p className="mb-1 text-sm text-fg-muted">
      Waiting for the model{s > 0 && ` · ${s}s`}
      {s >= 10 && " (the gateway retries an unreachable model before giving up; check the model and its server)"}
    </p>
  );
}
