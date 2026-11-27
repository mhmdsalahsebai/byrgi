import Link from "next/link";
import { api, ApiError, type Catalog, type McpSpec, type Project, type Service } from "@/lib/api";
import { Badge } from "@/components/ui";

export const dynamic = "force-dynamic";

type Search = { project?: string; q?: string; category?: string; all?: string };

export default async function McpCatalog({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const [projects, services] = await Promise.all([api<Project[]>("/api/v1/projects"), api<Service[]>("/api/v1/services")]);
  const project = sp.project ?? projects[0]?.slug ?? "";
  const gateway = services.find((s) => s.kind === "mcp" && s.project === project && s.environment === "production" && s.status !== "deleting");
  const allowed = new Map(((gateway?.spec as McpSpec | undefined)?.servers ?? []).map((s) => [s.name, s]));

  const qs = new URLSearchParams({ q: sp.q ?? "", category: sp.category ?? "" });
  if (!sp.all) qs.set("supported", "true");
  let catalog: Catalog | undefined;
  let catalogError = "";
  try {
    catalog = await api<Catalog>(`/api/v1/mcp/catalog?${qs}`);
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    catalogError = e.message;
  }
  const categories = Object.keys(catalog?.categories ?? {}).filter(Boolean).sort();
  const link = (name: string) => `/mcp/${encodeURIComponent(name)}?project=${encodeURIComponent(project)}`;

  return (
    <>
      <div className="header">
        <div>
          <h1>Tools</h1>
          <p className="muted">
            MCP servers from Docker&apos;s catalog. Each project allows the servers and tools its agents may use; the project&apos;s MCP
            gateway enforces that list and every call is recorded in the audit log.
          </p>
        </div>
      </div>

      <form className="card row" method="get">
        <label>Project
          <select name="project" defaultValue={project}>{projects.map((p) => <option key={p.slug} value={p.slug}>{p.name}</option>)}</select>
        </label>
        <label style={{ flex: 1 }}>Search
          <input name="q" defaultValue={sp.q} placeholder="github, postgres, search…" />
        </label>
        <label>Category
          <select name="category" defaultValue={sp.category ?? ""}>
            <option value="">All</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" name="all" defaultChecked={!!sp.all} /> Include unsupported</label>
        <button type="submit">Filter</button>
      </form>

      {project && (gateway ? (
        <div className="card stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <h2 style={{ margin: 0 }}>Allowed in {project}</h2>
            <div className="row"><Badge status={gateway.status} /><Link href={`/services/${gateway.id}`}>Gateway {gateway.name} on {gateway.server_name}</Link></div>
          </div>
          {allowed.size === 0 ? (
            <p className="muted">Nothing yet. Pick a server below and allow it.</p>
          ) : (
            <div className="row">
              {[...allowed.values()].map((s) => (
                <Link key={s.name} href={link(s.name)} className="badge s-running">
                  {s.name} · {s.tools?.length ? `${s.tools.length} tool(s)` : "all tools"}
                </Link>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="notice">
          {project} has no MCP gateway yet. <Link href={`/services/new?kind=mcp&project=${encodeURIComponent(project)}`}>Deploy one</Link> to
          allow tools for its agents.
        </div>
      ))}

      {catalogError ? (
        <div className="notice bad">The catalog could not be loaded: {catalogError}</div>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead><tr><th>Server</th><th>Category</th><th className="num">Tools</th><th>Secrets</th><th>Status</th></tr></thead>
            <tbody>
              {catalog!.servers.map((s) => (
                <tr key={s.name}>
                  <td>
                    <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
                      {s.icon && <img src={s.icon} alt="" width={20} height={20} style={{ borderRadius: 4 }} />}
                      <div>
                        <Link href={link(s.name)}>{s.title}</Link> <code className="muted">{s.name}</code>
                        <div className="hint" style={{ maxWidth: 560 }}>{s.description.length > 160 ? s.description.slice(0, 157) + "…" : s.description}</div>
                      </div>
                    </div>
                  </td>
                  <td className="muted">{s.category}</td>
                  <td className="num">{s.tool_count}{s.dynamic_tools ? "+" : ""}</td>
                  <td className="muted">{s.secrets.length || ""}</td>
                  <td>{allowed.has(s.name) ? <Badge status="active" /> : s.supported ? <span className="muted">available</span> : <span className="muted" title={s.unsupported_reason}>unsupported</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {catalog!.servers.length === 0 && <p className="muted">No servers match.</p>}
        </div>
      )}
    </>
  );
}
