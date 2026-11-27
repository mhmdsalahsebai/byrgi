import Link from "next/link";
import { api, gib, num, type Gateway, type ManagedModel } from "@/lib/api";
import { Badge } from "@/components/ui";
import AutoRefresh from "@/components/AutoRefresh";
import { serviceAction } from "../actions";

export const dynamic = "force-dynamic";

const ACTIVE = ["queued", "pulling", "downloading", "verifying", "starting", "deleting"];

export default async function ModelsPage() {
  const [models, gateway] = await Promise.all([api<ManagedModel[]>("/api/v1/models"), api<Gateway>("/api/v1/gateway")]);
  const busy = models.some((m) => ACTIVE.includes(m.status) || (m.status === "running" && m.gateway_status === "pending"));
  return (
    <>
      <AutoRefresh active={busy} ms={4000} />
      <div className="header">
        <div>
          <h1>Models</h1>
          <p className="muted">
            Every running model is registered in the gateway as <code>&lt;project&gt;/&lt;service&gt;</code>
            {gateway.public_url && <> at <code>{gateway.public_url.replace(/\/$/, "")}/v1</code></>}. Weights are pinned to a commit and
            checksum-verified on download; cached weights are listed per server.
          </p>
        </div>
        <Link href="/services/new?kind=model" className="button">Deploy a model</Link>
      </div>
      {!gateway.configured && <div className="notice" style={{ marginBottom: 16 }}>The gateway is not configured, so models are only reachable on their own domains.</div>}
      <div className="card table-wrap">
        <table>
          <thead>
            <tr><th>Gateway model</th><th>Hugging Face</th><th>License</th><th className="num">Weights</th><th>Server</th><th>Status</th><th>Gateway</th><th className="num">Req · 30d</th><th /></tr>
          </thead>
          <tbody>
            {models.map((m) => (
              <tr key={m.service_id}>
                <td><Link href={`/services/${m.service_id}`}><code>{m.gateway_model}</code></Link></td>
                <td>
                  {m.hf_repo}
                  <div className="hint">{m.revision}{m.commit && m.commit !== m.revision ? ` · ${m.commit.slice(0, 12)}` : ""}</div>
                </td>
                <td>
                  {m.license || "unknown"}
                  {m.gated && <div className="hint">gated</div>}
                  {m.license_acked_at && <div className="hint">acknowledged {new Date(m.license_acked_at).toLocaleDateString()}</div>}
                </td>
                <td className="num">{gib(m.weights_bytes)}<div className="hint">~{gib(m.est_vram_bytes)} VRAM</div></td>
                <td>{m.server_name}</td>
                <td><Badge status={m.status} /></td>
                <td>
                  <Badge status={m.gateway_status} />
                  {m.gateway_error && <div className="hint" style={{ maxWidth: 260 }}>{m.gateway_error}</div>}
                </td>
                <td className="num">{num(m.requests_30d)}<div className="hint">{num(m.tokens_30d)} tok</div></td>
                <td>
                  {m.status !== "deleting" && (
                    <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                      <form action={serviceAction}>
                        <input type="hidden" name="id" value={m.service_id} />
                        <button name="action" value="redeploy" className="secondary small">Redeploy</button>
                      </form>
                      {m.status === "running" && (
                        <form action={serviceAction}>
                          <input type="hidden" name="id" value={m.service_id} />
                          <button name="action" value="stop" className="secondary small">Stop</button>
                        </form>
                      )}
                      <form action={serviceAction}>
                        <input type="hidden" name="id" value={m.service_id} />
                        <input type="hidden" name="back" value="/models" />
                        <button name="action" value="delete" className="danger small">Delete</button>
                      </form>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {models.length === 0 && <tr><td colSpan={9} className="muted">No models deployed yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
