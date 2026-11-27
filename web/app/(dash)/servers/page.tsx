import { api, gib, type Server } from "@/lib/api";
import { purgeCache } from "../actions";
import { AddServerForm } from "@/components/Forms";
import { Badge, ago } from "@/components/ui";
import AutoRefresh from "@/components/AutoRefresh";

export const dynamic = "force-dynamic";

export default async function ServersPage() {
  const servers = await api<Server[]>("/api/v1/servers");
  return (
    <>
      <AutoRefresh ms={5000} active={servers.length === 0 || servers.some((s) => s.status !== "online")} />
      <div className="header">
        <div>
          <h1>Servers</h1>
          <p className="muted">GPU and CPU machines running the Byrgi agent. You pick the server for each deployment.</p>
        </div>
      </div>

      <AddServerForm />

      {servers.map((s) => (
        <div className="card stack" key={s.id}>
          <div className="row" style={{ justifyContent: "space-between" }}>
            <div className="row">
              <h2 style={{ margin: 0 }}>{s.name}</h2>
              <Badge status={s.status} />
            </div>
            <span className="muted">last seen {ago(s.last_seen_at)} · agent {s.agent_version || "-"}</span>
          </div>
          {s.status === "pending" ? (
            <p className="muted">Joined, waiting for the agent to connect.</p>
          ) : (
            <>
              <div className="grid2">
                <div><div className="muted">Host</div>{s.capabilities.hostname} · {s.capabilities.os}</div>
                <div><div className="muted">CPU / RAM</div>{s.capabilities.cpu_count} cores · {gib(s.capabilities.memory_bytes)}</div>
                <div><div className="muted">Docker</div>{s.capabilities.docker_version || "-"}</div>
                <div><div className="muted">Model cache disk</div>{gib(s.capabilities.disk_free_bytes)} free of {gib(s.capabilities.disk_total_bytes)}</div>
                <div><div className="muted">NVIDIA driver / CUDA</div>{s.capabilities.nvidia_driver_version || "-"} / {s.capabilities.cuda_version || "-"}</div>
                <div><div className="muted">Container Toolkit</div>{s.capabilities.nvidia_container_toolkit ? "yes" : "no"}</div>
              </div>
              {(s.capabilities.gpus?.length ?? 0) > 0 && (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>GPU</th><th>Name</th><th>VRAM used / total</th><th>Compute</th></tr></thead>
                    <tbody>
                      {s.capabilities.gpus!.map((g) => (
                        <tr key={g.index}>
                          <td>{g.index}</td><td>{g.name}</td>
                          <td>{gib(g.memory_used_bytes)} / {gib(g.memory_total_bytes)}</td>
                          <td>{g.compute_capability}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {(s.capabilities.model_cache?.length ?? 0) > 0 && (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Cached model</th><th>Commit</th><th className="num">Size</th><th>State</th><th /></tr></thead>
                    <tbody>
                      {s.capabilities.model_cache!.map((c) => (
                        <tr key={c.repo + c.commit}>
                          <td>{c.repo}</td>
                          <td><code>{c.commit.slice(0, 12)}</code></td>
                          <td className="num">{gib(c.bytes)}</td>
                          <td>
                            <span className={`badge s-${c.complete ? "verified" : "partial"}`}>{c.complete ? "verified" : "partial"}</span>
                            {c.in_use && <span className="hint"> · in use</span>}
                          </td>
                          <td>
                            {!c.in_use && (
                              <form action={purgeCache}>
                                <input type="hidden" name="server_id" value={s.id} />
                                <input type="hidden" name="repo" value={c.repo} />
                                <input type="hidden" name="commit" value={c.commit} />
                                <button className="danger small" title="Delete these weights from the server">Delete</button>
                              </form>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="hint">Weights in use by a container cannot be deleted. Partial downloads resume on the next deploy.</p>
                </div>
              )}
              {s.capabilities.warnings?.map((w) => <div key={w} className="notice">{w}</div>)}
            </>
          )}
          <code className="muted">{s.id}</code>
        </div>
      ))}
    </>
  );
}
