import { ArrowLeft } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { api, type CatalogServer, type McpSpec, type Secret, type Service } from "@/lib/api";
import { AllowMcpForm } from "@/components/Forms";
import { ActionLink, Button, Card, DataList, Hidden, Notice, PageHeader } from "@/components/ui";
import { can } from "@/lib/authz";
import { removeMcpServer } from "../../actions";

export const dynamic = "force-dynamic";

export default async function McpServerPage({ params, searchParams }: {
  params: Promise<{ name: string }>; searchParams: Promise<{ project?: string; env?: string }>;
}) {
  const { name } = await params;
  const sp = await searchParams;
  const project = sp.project ?? "";
  const env = sp.env || "production";
  const envQ = env === "production" ? "" : `&env=${encodeURIComponent(env)}`;
  const [server, services, secrets, canAllow] = await Promise.all([
    api<CatalogServer>(`/api/v1/mcp/catalog/${encodeURIComponent(name)}`),
    api<Service[]>(`/api/v1/services?project=${encodeURIComponent(project)}`),
    project ? api<Secret[]>(`/api/v1/projects/${encodeURIComponent(project)}/secrets?env=${encodeURIComponent(env)}`) : Promise.resolve([] as Secret[]),
    can({ tools: ["allow"] }),
  ]);
  const gateway = services.find((s) => s.kind === "mcp" && s.environment === env && s.status !== "deleting");
  const current = (gateway?.spec as McpSpec | undefined)?.servers?.find((s) => s.name === name);

  return (
    <>
      <PageHeader
        title={<span className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {server.icon && <img src={server.icon} alt="" className="size-8 rounded-md" />}
          {server.title}
        </span>}
        description={server.description}
        actions={<ActionLink href={`/mcp?project=${encodeURIComponent(project)}${envQ}`} label="Back to the catalog" icon={<ArrowLeft aria-hidden />} />} />

      <Card>
        <DataList items={[
          { label: "Name", value: <code>{server.name}</code> },
          { label: "Image", value: <code className="break-all">{server.image || "none"}</code> },
          { label: "Source", value: server.upstream ? <a href={server.upstream}>{server.upstream}</a> : "unknown" },
          { label: "License", value: server.license || "unknown" },
          ...(server.allow_hosts ? [{ label: "Network", value: server.allow_hosts.join(", ") }] : []),
        ]} />
      </Card>

      {!server.supported ? (
        <Notice tone="danger">Byrgi cannot run this server yet: {server.unsupported_reason}</Notice>
      ) : !project ? (
        <Notice>Choose a project on the <Link href="/mcp">catalog page</Link> to allow this server.</Notice>
      ) : !gateway ? (
        <Notice>{project} has no MCP gateway yet. <Link href={`/services/new?kind=mcp&project=${encodeURIComponent(project)}${envQ}`}>Deploy one first.</Link></Notice>
      ) : (
        <>
          {current && (
            <Notice tone="success" actions={canAllow && (
              <form action={removeMcpServer}>
                <Hidden name="gateway" value={gateway.id} />
                <Hidden name="server" value={name} />
                <Button variant="danger" size="sm">Remove from {project}</Button>
              </form>
            )}>
              Allowed in {project}: {current.tools?.length ? current.tools.join(", ") : "all tools"}.
            </Notice>
          )}
          {canAllow && <AllowMcpForm gateway={gateway.id} server={server} secrets={secrets.map((s) => s.name)} current={current} />}
        </>
      )}

      {(server.tools?.length ?? 0) > 0 && (
        <Card title={`Tools (${server.tools!.length}${server.dynamic_tools ? ", more at runtime" : ""})`}>
          <div className="flex flex-wrap gap-1.5">{server.tools!.map((t) => <code key={t}>{t}</code>)}</div>
        </Card>
      )}
    </>
  );
}
