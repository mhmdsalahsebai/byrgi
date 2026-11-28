import Link from "next/link";
import { api, ApiError, type Catalog, type McpSpec, type Project, type Service } from "@/lib/api";
import { Badge, Button, Card, Checkbox, EmptyRow, Field, Hidden, Input, Notice, PageHeader, Pill, Select, Sub, Table, Td, Th, THead, Tr } from "@/components/ui";

export const dynamic = "force-dynamic";

type Search = { project?: string; env?: string; q?: string; category?: string; all?: string };

export default async function McpCatalog({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const [projects, services] = await Promise.all([api<Project[]>("/api/v1/projects"), api<Service[]>("/api/v1/services")]);
  const project = sp.project ?? projects[0]?.slug ?? "";
  const env = sp.env || "production";
  const envQ = env === "production" ? "" : `&env=${encodeURIComponent(env)}`;
  const gateway = services.find((s) => s.kind === "mcp" && s.project === project && s.environment === env && s.status !== "deleting");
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
  const link = (name: string) => `/mcp/${encodeURIComponent(name)}?project=${encodeURIComponent(project)}${envQ}`;

  return (
    <>
      <PageHeader title="Tools" description="MCP servers from Docker's catalog. Each project allows the servers and tools its agents may use; the project's MCP gateway enforces that list and every call is recorded in the audit log." />

      <Card>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <Hidden name="project" value={project} />
          {env !== "production" && <Hidden name="env" value={env} />}
          <Field label="Search" className="min-w-48 flex-1"><Input name="q" defaultValue={sp.q} placeholder="github, postgres, search…" /></Field>
          <Field label="Category" className="w-48">
            <Select name="category" defaultValue={sp.category ?? ""}>
              <option value="">All</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Checkbox name="all" defaultChecked={!!sp.all} label="Include unsupported" className="h-9 items-center" />
          <Button>Filter</Button>
        </form>
      </Card>

      {project && (gateway ? (
        <Card title={`Allowed in ${project} / ${env}`}
          actions={<><Badge status={gateway.status} /><Link href={`/services/${gateway.id}`} className="text-sm">Gateway {gateway.name} on {gateway.server_name}</Link></>}>
          {allowed.size === 0 ? (
            <p className="text-fg-muted">Nothing yet. Pick a server below and allow it.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {[...allowed.values()].map((s) => (
                <Link key={s.name} href={link(s.name)} className="hover:no-underline">
                  <Pill tone="success">{s.name} · {s.tools?.length ? `${s.tools.length} tool(s)` : "all tools"}</Pill>
                </Link>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <Notice>
          {project} / {env} has no MCP gateway yet. <Link href={`/services/new?kind=mcp&project=${encodeURIComponent(project)}${envQ}`}>Deploy one</Link> to
          allow tools for its agents.
        </Notice>
      ))}

      {catalogError ? (
        <Notice tone="danger">The catalog could not be loaded: {catalogError}</Notice>
      ) : (
        <Card title="Catalog" flush>
          <Table>
            <THead><tr><Th>Server</Th><Th>Category</Th><Th num>Tools</Th><Th num>Secrets</Th><Th>Status</Th></tr></THead>
            <tbody>
              {catalog!.servers.map((s) => (
                <Tr key={s.name}>
                  <Td className="max-w-xl">
                    <div className="flex gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {s.icon ? <img src={s.icon} alt="" className="mt-0.5 size-5 shrink-0 rounded-sm" /> : <span className="size-5 shrink-0" />}
                      <div className="min-w-0">
                        <Link href={link(s.name)} className="font-medium">{s.title}</Link> <code className="text-fg-subtle">{s.name}</code>
                        <Sub>{s.description.length > 160 ? s.description.slice(0, 157) + "…" : s.description}</Sub>
                      </div>
                    </div>
                  </Td>
                  <Td muted>{s.category}</Td>
                  <Td num>{s.tool_count}{s.dynamic_tools ? "+" : ""}</Td>
                  <Td num muted>{s.secrets.length || ""}</Td>
                  <Td>
                    {allowed.has(s.name) ? <Badge status="active" /> : s.supported ? <span className="text-fg-muted">available</span>
                      : <span className="text-fg-subtle" title={s.unsupported_reason}>unsupported</span>}
                  </Td>
                </Tr>
              ))}
              {catalog!.servers.length === 0 && <EmptyRow cols={5}>No servers match.</EmptyRow>}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
