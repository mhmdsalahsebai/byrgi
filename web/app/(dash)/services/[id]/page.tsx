import Link from "next/link";
import { api, type AgentSpec, type AuditEntry, type Deployment, type McpSpec, type Service } from "@/lib/api";
import { ArrowClockwise, ChatsCircle, Plus, Stop, Trash } from "@phosphor-icons/react/ssr";
import {
  ActionButton, ActionLink,
  Badge, Button, Card, CodeBlock, DataList, EmptyRow, Hidden, Notice, PageHeader, Progress, Table, Td, Th, THead, Tr, ago,
} from "@/components/ui";
import AutoRefresh from "@/components/AutoRefresh";
import { DomainForm } from "@/components/Forms";
import { modelSourceLabel } from "@/components/ServicesTable";
import { can } from "@/lib/authz";
import { removeMcpServer, serviceAction } from "../../actions";

export const dynamic = "force-dynamic";

const ACTIVE = ["queued", "pulling", "downloading", "verifying", "starting", "deleting"];

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 text-xs text-fg-muted">{children}</div>;
}

export default async function ServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [svc, canManage, canAllow, canChat] = await Promise.all([
    api<Service>(`/api/v1/services/${id}`), can({ service: ["manage"] }), can({ tools: ["allow"] }), can({ playground: ["chat"] }),
  ]);
  const latest = svc.deployments?.[0];
  const detail = latest ? await api<Deployment>(`/api/v1/deployments/${latest.id}`) : undefined;
  const hosted = svc.driver === "model.external";
  const busy = (svc.deployments?.some((d) => ACTIVE.includes(d.phase)) ?? false) || svc.status === "deleting" ||
    ((svc.status === "running" || hosted) && svc.gateway?.status === "pending");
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
    model: hosted ? `hosted model · ${modelSourceLabel(svc)}` : `vLLM · ${modelSourceLabel(svc)}`,
    mcp: `MCP gateway · ${(spec as McpSpec).servers?.length ?? 0} server(s) · ${spec.image}`,
    agent: `agent · model ${spec.model}${spec.mcp ? ` · tools from ${spec.mcp}` : ""} · ${spec.image}`,
  }[svc.kind as string] ?? String(spec.image);

  return (
    <>
      <AutoRefresh active={busy} />
      <PageHeader title={svc.name} badge={<Badge status={svc.status} />}
        description={<>
          <Link href={`/projects/${encodeURIComponent(svc.project)}${svc.environment !== "production" ? `?env=${encodeURIComponent(svc.environment)}` : ""}`}>{svc.project}/{svc.environment}</Link>
          {` · ${subtitle}${svc.server_name ? ` · on ${svc.server_name}` : ""}`}
        </>}
        actions={svc.status === "deleting" ? (
          <span className="text-fg-muted">{hosted ? "Deleting" : "Deleting: waiting for the server to stop it"}</span>
        ) : (
          <>
            {canChat && svc.kind === "model" && gw?.status === "registered" && (
              <ActionLink href={`/projects/${encodeURIComponent(svc.project)}/playground?model=${encodeURIComponent(gw.model)}${svc.environment !== "production" ? `&env=${encodeURIComponent(svc.environment)}` : ""}`}
                label="Chat in the playground" icon={<ChatsCircle aria-hidden />} />
            )}
            {canManage && (
              <>
                {!hosted && (
                  <>
                    <form action={serviceAction}>
                      <Hidden name="id" value={svc.id} />
                      <ActionButton name="action" value="redeploy" label="Redeploy" icon={<ArrowClockwise aria-hidden />} />
                    </form>
                    <form action={serviceAction}>
                      <Hidden name="id" value={svc.id} />
                      <ActionButton name="action" value="stop" label="Stop" icon={<Stop aria-hidden />} />
                    </form>
                  </>
                )}
                <form action={serviceAction}>
                  <Hidden name="id" value={svc.id} />
                  <Hidden name="back" value={`/projects/${encodeURIComponent(svc.project)}/services${svc.environment !== "production" ? `?env=${encodeURIComponent(svc.environment)}` : ""}`} />
                  <ActionButton name="action" value="delete" variant="danger" label="Delete" icon={<Trash aria-hidden />} />
                </form>
              </>
            )}
          </>
        )} />

      {gw && (
        <Card title="Gateway" actions={<Badge status={gw.status} />}>
          {gw.status === "disabled" ? (
            <p className="text-fg-muted">The gateway is not configured on the server.</p>
          ) : (
            <>
              <DataList items={[
                { label: "Model name", value: <code>{gw.model}</code> },
                { label: "Base URL", value: <code>{gw.base_url || "set BYRGI_GATEWAY_PUBLIC_URL"}</code> },
              ]} />
              {gw.status === "pending" && <p className="text-fg-muted">{hosted ? "The gateway registers it within a few seconds." : "Registered once a deployment is running."}</p>}
              {gw.error && <Notice tone="danger" className="mb-0">{gw.error}</Notice>}
              <div>
                <Label>Call it with a project API key (create one on the project&apos;s <Link href={`/projects/${encodeURIComponent(svc.project)}/keys`}>API keys</Link> page)</Label>
                <CodeBlock>{`curl ${gw.base_url || "https://<gateway>/v1"}/chat/completions \\
  -H "Authorization: Bearer $BYRGI_API_KEY" -H "Content-Type: application/json" \\
  -d '{"model":"${gw.model}","messages":[{"role":"user","content":"Hello"}]}'`}</CodeBlock>
              </div>
            </>
          )}
        </Card>
      )}

      {hosted && (
        <Card title="Provider">
          <DataList items={[
            { label: "Provider model", value: <code>{String(spec.model)}</code> },
            { label: "API key", value: spec.key_secret ? <>project secret <code>{String(spec.key_secret)}</code></> : <span className="text-fg-muted">none</span> },
            { label: "Base URL", value: spec.api_base ? <code>{String(spec.api_base)}</code> : <span className="text-fg-muted">provider default</span> },
          ]} />
        </Card>
      )}

      {!hosted && <Card title="Endpoints">
        <DataList items={[
          { label: "Public", value: svc.endpoint ? <code>{svc.endpoint}</code> : <span className="text-fg-muted">none (no domain set)</span> },
          { label: "Inside the project network", value: <code>{`http://${internalHost}${internalPath}`}</code> },
        ]} />
        {canManage && svc.kind !== "mcp" && svc.status !== "deleting" && (
          <DomainForm id={svc.id} domain={spec.domain as string | undefined}
            placeholder={{ model: "llm.example.com", agent: "agent.example.com" }[svc.kind as string] ?? "chat.example.com"} />
        )}
        {svc.kind === "model" && (
          <div>
            <Label>Direct to vLLM, bypassing the gateway (the key is the project secret <code>{String(spec.api_key_secret)}</code>)</Label>
            <CodeBlock>{`curl ${svc.endpoint ?? `http://${internalHost}/v1`}/chat/completions \\
  -H "Authorization: Bearer $API_KEY" -H "Content-Type: application/json" \\
  -d '{"model":"${spec.served_model_name}","messages":[{"role":"user","content":"Hello"}]}'`}</CodeBlock>
          </div>
        )}
      </Card>}

      {svc.kind === "mcp" && <McpCard svc={svc} spec={spec as McpSpec} calls={toolCalls} canAllow={canAllow} />}
      {svc.kind === "agent" && <AgentCard svc={svc} spec={spec as AgentSpec} />}

      {detail && (
        <Card title={`Latest deployment · release v${latest!.version}`} actions={<Badge status={detail.phase} />} flush>
          {(detail.phase === "downloading" || detail.failure_reason) && (
            <div className="flex flex-col gap-3 px-5 pb-4">
              {detail.phase === "downloading" && <Progress value={detail.progress} />}
              {detail.failure_reason && (
                <Notice tone="danger" title={detail.failure_reason.replaceAll("_", " ")} className="mb-0">
                  <CodeBlock className="mt-2">{detail.message}</CodeBlock>
                </Notice>
              )}
            </div>
          )}
          <Table>
            <THead><tr><Th>When</Th><Th>Phase</Th><Th>Message</Th></tr></THead>
            <tbody>
              {detail.events?.map((e, i) => (
                <Tr key={i}>
                  <Td muted nowrap>{new Date(e.created_at).toLocaleTimeString()}</Td>
                  <Td><Badge status={e.phase} /></Td>
                  <Td className="whitespace-pre-wrap break-words">{e.message}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <Card title="Deployments" flush>
        <Table>
          <THead><tr><Th>Deployment</Th><Th>Release</Th><Th>Phase</Th><Th>Created</Th></tr></THead>
          <tbody>
            {svc.deployments?.map((d) => (
              <Tr key={d.id}>
                <Td><code>{d.id.slice(0, 8)}</code></Td>
                <Td>v{d.version}</Td>
                <Td><Badge status={d.phase} /> {d.failure_reason && <span className="text-fg-muted">{d.failure_reason}</span>}</Td>
                <Td muted>{ago(d.created_at)}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card title="Current spec">
        <CodeBlock>{JSON.stringify(spec, null, 2)}</CodeBlock>
      </Card>
    </>
  );
}

function McpCard({ svc, spec, calls, canAllow }: { svc: Service; spec: McpSpec; calls: AuditEntry[]; canAllow: boolean }) {
  const catalog = `/mcp?project=${encodeURIComponent(svc.project)}`;
  return (
    <>
      <Card title="Allowed MCP servers"
        description={<>Agents in {svc.project}/{svc.environment} reach these tools through this gateway (token: project secret <code>{spec.api_key_secret}</code>).
          Changing the list deploys a new release; the old one keeps serving until the new one is ready.</>}
        actions={canAllow && <ActionLink size="sm" variant="primary" href={catalog} label="Add from the catalog" icon={<Plus weight="bold" aria-hidden />} />} flush>
        <Table>
          <THead><tr><Th>Server</Th><Th>Tools</Th><Th>Secrets</Th><Th /></tr></THead>
          <tbody>
            {spec.servers.map((s) => (
              <Tr key={s.name}>
                <Td><Link href={`/mcp/${encodeURIComponent(s.name)}?project=${encodeURIComponent(svc.project)}`}>{s.name}</Link></Td>
                <Td>{s.tools?.length ? <div className="flex flex-wrap gap-1">{s.tools.map((t) => <code key={t}>{t}</code>)}</div> : <span className="text-fg-muted">all</span>}</Td>
                <Td muted>{Object.entries(s.secrets ?? {}).map(([k, v]) => `${k} → ${v}`).join(", ")}</Td>
                <Td>
                  {canAllow && (
                    <form action={removeMcpServer}>
                      <Hidden name="gateway" value={svc.id} />
                      <Hidden name="server" value={s.name} />
                      <Button variant="danger" size="sm">Remove</Button>
                    </form>
                  )}
                </Td>
              </Tr>
            ))}
            {spec.servers.length === 0 && <EmptyRow cols={4}>No servers allowed yet.</EmptyRow>}
          </tbody>
        </Table>
      </Card>
      <Card title="Recent tool calls" flush>
        <Table>
          <THead><tr><Th>When</Th><Th>Server</Th><Th>Tool</Th><Th>Result</Th></tr></THead>
          <tbody>
            {calls.map((c) => (
              <Tr key={c.id}>
                <Td muted nowrap>{new Date(c.created_at).toLocaleString()}</Td>
                <Td>{String(c.details.mcp_server || "?")}</Td>
                <Td><code>{String(c.details.tool)}</code></Td>
                <Td>{c.details.completed ? <span>ok · {String(c.details.duration_ms)} ms</span> : <span className="text-fg-muted">no result (rejected or failed)</span>}</Td>
              </Tr>
            ))}
            {calls.length === 0 && <EmptyRow cols={4}>No tool calls recorded yet.</EmptyRow>}
          </tbody>
        </Table>
      </Card>
    </>
  );
}

function AgentCard({ svc, spec }: { svc: Service; spec: AgentSpec }) {
  const base = svc.endpoint ?? `http://${svc.name}:8080/api`;
  const approve = spec.tool_approval === "client";
  return (
    <Card title="Agent">
      <DataList items={[
        { label: "Model", value: <code>{spec.model}</code> },
        { label: "Tools", value: spec.mcp ? <><code>{spec.mcp}</code>{spec.tools?.length ? ` · only ${spec.tools.join(", ")}` : " · all allowed tools"}</> : <span className="text-fg-muted">none</span> },
        { label: "Tool approval", value: approve ? "API clients approve each call" : "automatic (the gateway allowlist is the policy)" },
        { label: "Max iterations", value: spec.max_iterations },
      ]} />
      <details>
        <summary className="text-sm text-fg-muted">Instruction</summary>
        <CodeBlock className="mt-2">{spec.instruction}</CodeBlock>
      </details>
      <div>
        <Label>Call it (token: project secret <code>{spec.api_key_secret}</code>; the agent id is <code>{svc.name}</code>)</Label>
        <CodeBlock>{`SESSION=$(curl -s -X POST ${base}/sessions -H "Authorization: Bearer $AGENT_TOKEN" \\
  -H "Content-Type: application/json" -d '{}' | jq -r .id)
curl -N -X POST ${base}/sessions/$SESSION/agent/${svc.name} -H "Authorization: Bearer $AGENT_TOKEN" \\
  -H "Content-Type: application/json" -d '{"messages":[{"role":"user","content":"Hello"}]}'`}</CodeBlock>
        <p className="mt-2 text-xs text-fg-muted">
          The reply is a Server-Sent Events stream (<code>agent_choice</code>, <code>tool_call</code>, <code>tool_call_response</code>, <code>stream_stopped</code>).
          {approve && <> Tool calls wait for approval: answer <code>tool_call_confirmation</code> events, or create the session with <code>{`{"tools_approved": true}`}</code>.</>}
        </p>
      </div>
    </Card>
  );
}
