import Link from "next/link";
import { api, type AgentSpec, type AuditEntry, type Deployment, type McpSpec, type Service } from "@/lib/api";
import { Badge, Progress, ago } from "@/components/ui";
import AutoRefresh from "@/components/AutoRefresh";
import { removeMcpServer, serviceAction } from "../../actions";

export const dynamic = "force-dynamic";

const ACTIVE = ["queued", "pulling", "downloading", "verifying", "starting", "deleting"];

export default async function ServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const svc = await api<Service>(`/api/v1/services/${id}`);
  const latest = svc.deployments?.[0];
  const detail = latest ? await api<Deployment>(`/api/v1/deployments/${latest.id}`) : undefined;
  const busy = (svc.deployments?.some((d) => ACTIVE.includes(d.phase)) ?? false) || svc.status === "deleting" ||
    (svc.status === "running" && svc.gateway?.status === "pending");
  const gw = svc.gateway;
  const spec = svc.spec as Record<string, unknown>;
  const port = { model: 8000, mcp: 8811, agent: 8080 }[svc.kind as string] ?? (spec.port || "?");
  const internalHost = `${svc.name}:${port}`;
  const internalPath = { model: "/v1", mcp: "/mcp", agent: "/api" }[svc.kind as string] ?? "";
  const toolCalls = svc.kind === "mcp"
    ? (await api<AuditEntry[]>(`/api/v1/audit?action=mcp.tool_call&project=${encodeURIComponent(svc.project)}&limit=200`))
        .filter((e) => e.details.gateway === svc.name && e.details.environment === svc.environment).slice(0, 50)
    : [];
  const subtitle = {
    model: `vLLM · ${spec.hf_repo}`,
    mcp: `MCP gateway · ${(spec as McpSpec).servers?.length ?? 0} server(s) · ${spec.image}`,
    agent: `agent · model ${spec.model}${spec.mcp ? ` · tools from ${spec.mcp}` : ""} · ${spec.image}`,
  }[svc.kind as string] ?? String(spec.image);

  return (
    <>
      <AutoRefresh active={busy} />
      <div className="header">
        <div>
          <div className="row">
            <h1>{svc.name}</h1>
            <Badge status={svc.status} />
          </div>
          <p className="muted">
            {svc.project}/{svc.environment} · {subtitle} · on {svc.server_name}
          </p>
        </div>
        {svc.status === "deleting" ? (
          <span className="muted">Deleting: waiting for the server to stop it</span>
        ) : (
          <div className="row">
            <form action={serviceAction}>
              <input type="hidden" name="id" value={svc.id} />
              <button name="action" value="redeploy" className="secondary">Redeploy</button>
            </form>
            <form action={serviceAction}>
              <input type="hidden" name="id" value={svc.id} />
              <button name="action" value="stop" className="secondary">Stop</button>
            </form>
            <form action={serviceAction}>
              <input type="hidden" name="id" value={svc.id} />
              <button name="action" value="delete" className="danger">Delete</button>
            </form>
          </div>
        )}
      </div>

      {gw && (
        <div className="card stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>Gateway</h2>
            <Badge status={gw.status} />
          </div>
          {gw.status === "disabled" ? (
            <p className="muted">The gateway is not configured on the server.</p>
          ) : (
            <>
              <div className="grid2">
                <div><div className="muted">Model name</div><code>{gw.model}</code></div>
                <div><div className="muted">Base URL</div><code>{gw.base_url || "set BYRGI_GATEWAY_PUBLIC_URL"}</code></div>
              </div>
              {gw.status === "pending" && <p className="muted">Registered once a deployment is running.</p>}
              {gw.error && <div className="notice bad">{gw.error}</div>}
              <div>
                <div className="muted">Call it with a project API key (create one on the <Link href={`/projects/${encodeURIComponent(svc.project)}`}>project page</Link>)</div>
                <pre>{`curl ${gw.base_url || "https://<gateway>/v1"}/chat/completions \\
  -H "Authorization: Bearer $BYRGI_API_KEY" -H "Content-Type: application/json" \\
  -d '{"model":"${gw.model}","messages":[{"role":"user","content":"Hello"}]}'`}</pre>
              </div>
            </>
          )}
        </div>
      )}

      <div className="card stack">
        <h2>Endpoints</h2>
        <div className="grid2">
          <div>
            <div className="muted">Public</div>
            {svc.endpoint ? <code>{svc.endpoint}</code> : <span className="muted">none (no domain set)</span>}
          </div>
          <div>
            <div className="muted">Inside the project network</div>
            <code>{`http://${internalHost}${internalPath}`}</code>
          </div>
        </div>
        {svc.kind === "model" && (
          <div>
            <div className="muted">Direct to vLLM, bypassing the gateway (the key is the project secret <code>{String(spec.api_key_secret)}</code>)</div>
            <pre>{`curl ${svc.endpoint ?? `http://${internalHost}/v1`}/chat/completions \\
  -H "Authorization: Bearer $API_KEY" -H "Content-Type: application/json" \\
  -d '{"model":"${spec.served_model_name}","messages":[{"role":"user","content":"Hello"}]}'`}</pre>
          </div>
        )}
      </div>

      {svc.kind === "mcp" && <McpCard svc={svc} spec={spec as McpSpec} calls={toolCalls} />}
      {svc.kind === "agent" && <AgentCard svc={svc} spec={spec as AgentSpec} />}

      {detail && (
        <div className="card stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>Latest deployment · release v{latest!.version}</h2>
            <Badge status={detail.phase} />
          </div>
          {detail.phase === "downloading" && <Progress value={detail.progress} />}
          {detail.failure_reason && (
            <div className="notice bad"><b>{detail.failure_reason.replaceAll("_", " ")}</b><pre style={{ marginTop: 6 }}>{detail.message}</pre></div>
          )}
          <div className="table-wrap">
            <table>
              <thead><tr><th>When</th><th>Phase</th><th>Message</th></tr></thead>
              <tbody>
                {detail.events?.map((e, i) => (
                  <tr key={i}>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{new Date(e.created_at).toLocaleTimeString()}</td>
                    <td><Badge status={e.phase} /></td>
                    <td style={{ whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{e.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card table-wrap">
        <h2>Deployments</h2>
        <table>
          <thead><tr><th>Deployment</th><th>Release</th><th>Phase</th><th>Created</th></tr></thead>
          <tbody>
            {svc.deployments?.map((d) => (
              <tr key={d.id}>
                <td><code>{d.id.slice(0, 8)}</code></td>
                <td>v{d.version}</td>
                <td><Badge status={d.phase} /> {d.failure_reason && <span className="muted">{d.failure_reason}</span>}</td>
                <td className="muted">{ago(d.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h2>Current spec</h2>
        <pre>{JSON.stringify(spec, null, 2)}</pre>
      </div>
    </>
  );
}

function McpCard({ svc, spec, calls }: { svc: Service; spec: McpSpec; calls: AuditEntry[] }) {
  const catalog = `/mcp?project=${encodeURIComponent(svc.project)}`;
  return (
    <>
      <div className="card stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Allowed MCP servers</h2>
          <Link className="button small" href={catalog}>Add from the catalog</Link>
        </div>
        <p className="hint">
          Agents in {svc.project}/{svc.environment} reach these tools through this gateway (token: project secret <code>{spec.api_key_secret}</code>).
          Changing the list deploys a new release; the old one keeps serving until the new one is ready.
        </p>
        {spec.servers.length === 0 ? (
          <p className="muted">No servers allowed yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Server</th><th>Tools</th><th>Secrets</th><th /></tr></thead>
              <tbody>
                {spec.servers.map((s) => (
                  <tr key={s.name}>
                    <td><Link href={`/mcp/${encodeURIComponent(s.name)}?project=${encodeURIComponent(svc.project)}`}>{s.name}</Link></td>
                    <td>{s.tools?.length ? s.tools.map((t) => <code key={t} style={{ marginRight: 4 }}>{t}</code>) : <span className="muted">all</span>}</td>
                    <td className="muted">{Object.entries(s.secrets ?? {}).map(([k, v]) => `${k} → ${v}`).join(", ")}</td>
                    <td>
                      <form action={removeMcpServer}>
                        <input type="hidden" name="gateway" value={svc.id} />
                        <input type="hidden" name="server" value={s.name} />
                        <button className="danger small">Remove</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="card table-wrap">
        <h2>Recent tool calls</h2>
        {calls.length === 0 ? (
          <p className="muted">No tool calls recorded yet.</p>
        ) : (
          <table>
            <thead><tr><th>When</th><th>Server</th><th>Tool</th><th>Result</th></tr></thead>
            <tbody>
              {calls.map((c) => (
                <tr key={c.id}>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>{new Date(c.created_at).toLocaleString()}</td>
                  <td>{String(c.details.mcp_server || "?")}</td>
                  <td><code>{String(c.details.tool)}</code></td>
                  <td>{c.details.completed ? <span>ok · {String(c.details.duration_ms)} ms</span> : <span className="muted">no result (rejected or failed)</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function AgentCard({ svc, spec }: { svc: Service; spec: AgentSpec }) {
  const base = svc.endpoint ?? `http://${svc.name}:8080/api`;
  const approve = spec.tool_approval === "client";
  return (
    <div className="card stack">
      <h2>Agent</h2>
      <div className="grid2">
        <div><div className="muted">Model</div><code>{spec.model}</code></div>
        <div><div className="muted">Tools</div>{spec.mcp ? <><code>{spec.mcp}</code>{spec.tools?.length ? ` · only ${spec.tools.join(", ")}` : " · all allowed tools"}</> : <span className="muted">none</span>}</div>
        <div><div className="muted">Tool approval</div>{approve ? "API clients approve each call" : "automatic (the gateway allowlist is the policy)"}</div>
        <div><div className="muted">Max iterations</div>{spec.max_iterations}</div>
      </div>
      <details>
        <summary className="muted">Instruction</summary>
        <pre style={{ whiteSpace: "pre-wrap" }}>{spec.instruction}</pre>
      </details>
      <div>
        <div className="muted">Call it (token: project secret <code>{spec.api_key_secret}</code>; the agent id is <code>{svc.name}</code>)</div>
        <pre>{`SESSION=$(curl -s -X POST ${base}/sessions -H "Authorization: Bearer $AGENT_TOKEN" \
  -H "Content-Type: application/json" -d '{}' | jq -r .id)
curl -N -X POST ${base}/sessions/$SESSION/agent/${svc.name} -H "Authorization: Bearer $AGENT_TOKEN" \
  -H "Content-Type: application/json" -d '{"messages":[{"role":"user","content":"Hello"}]}'`}</pre>
        <p className="hint">
          The reply is a Server-Sent Events stream (<code>agent_choice</code>, <code>tool_call</code>, <code>tool_call_response</code>, <code>stream_stopped</code>).
          {approve && <> Tool calls wait for approval: answer <code>tool_call_confirmation</code> events, or create the session with <code>{`{"tools_approved": true}`}</code>.</>}
        </p>
      </div>
    </div>
  );
}
