import Link from "next/link";
import { api, type CatalogServer, type McpSpec, type Secret, type Service } from "@/lib/api";
import { AllowMcpForm } from "@/components/Forms";
import { removeMcpServer } from "../../actions";

export const dynamic = "force-dynamic";

export default async function McpServerPage({ params, searchParams }: {
  params: Promise<{ name: string }>; searchParams: Promise<{ project?: string }>;
}) {
  const { name } = await params;
  const project = (await searchParams).project ?? "";
  const [server, services, secrets] = await Promise.all([
    api<CatalogServer>(`/api/v1/mcp/catalog/${encodeURIComponent(name)}`),
    api<Service[]>(`/api/v1/services?project=${encodeURIComponent(project)}`),
    project ? api<Secret[]>(`/api/v1/projects/${encodeURIComponent(project)}/secrets`) : Promise.resolve([] as Secret[]),
  ]);
  const gateway = services.find((s) => s.kind === "mcp" && s.environment === "production" && s.status !== "deleting");
  const current = (gateway?.spec as McpSpec | undefined)?.servers?.find((s) => s.name === name);

  return (
    <>
      <div className="header">
        <div>
          <div className="row">
            {server.icon && <img src={server.icon} alt="" width={32} height={32} style={{ borderRadius: 6 }} />}
            <h1>{server.title}</h1>
          </div>
          <p className="muted">{server.description}</p>
        </div>
        <Link href={`/mcp?project=${encodeURIComponent(project)}`}>Back to the catalog</Link>
      </div>

      <div className="card grid2">
        <div><div className="muted">Name</div><code>{server.name}</code></div>
        <div><div className="muted">Image</div><code style={{ wordBreak: "break-all" }}>{server.image || "none"}</code></div>
        <div><div className="muted">Source</div>{server.upstream ? <a href={server.upstream}>{server.upstream}</a> : "unknown"}</div>
        <div><div className="muted">License</div>{server.license || "unknown"}</div>
        {server.allow_hosts && <div><div className="muted">Network</div>{server.allow_hosts.join(", ")}</div>}
      </div>

      {!server.supported ? (
        <div className="notice bad">Byrgi cannot run this server yet: {server.unsupported_reason}</div>
      ) : !project ? (
        <div className="notice">Choose a project on the <Link href="/mcp">catalog page</Link> to allow this server.</div>
      ) : !gateway ? (
        <div className="notice">{project} has no MCP gateway yet. <Link href={`/services/new?kind=mcp&project=${encodeURIComponent(project)}`}>Deploy one first.</Link></div>
      ) : (
        <>
          {current && (
            <div className="notice row" style={{ justifyContent: "space-between" }}>
              <span>Allowed in {project}: {current.tools?.length ? current.tools.join(", ") : "all tools"}.</span>
              <form action={removeMcpServer}>
                <input type="hidden" name="gateway" value={gateway.id} />
                <input type="hidden" name="server" value={name} />
                <button className="danger small">Remove from {project}</button>
              </form>
            </div>
          )}
          <AllowMcpForm gateway={gateway.id} server={server} secrets={secrets.map((s) => s.name)} current={current} />
        </>
      )}

      {(server.tools?.length ?? 0) > 0 && (
        <div className="card">
          <h2>Tools ({server.tools!.length}{server.dynamic_tools ? ", more at runtime" : ""})</h2>
          <div className="row" style={{ gap: 6 }}>{server.tools!.map((t) => <code key={t}>{t}</code>)}</div>
        </div>
      )}
    </>
  );
}
