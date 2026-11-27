import Link from "next/link";
import { api, type Deployment, type Service } from "@/lib/api";
import { Badge, Progress, ago } from "@/components/ui";
import AutoRefresh from "@/components/AutoRefresh";
import { serviceAction } from "../../actions";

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
  const internalHost = `${svc.name}:${svc.kind === "model" ? 8000 : spec.port || "?"}`;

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
            {svc.project}/{svc.environment} · {svc.kind === "model" ? `vLLM · ${spec.hf_repo}` : String(spec.image)} · on {svc.server_name}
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
            <code>{svc.kind === "model" ? `http://${internalHost}/v1` : `http://${internalHost}`}</code>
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
