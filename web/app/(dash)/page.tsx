import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api, type Project, type Server, type Service } from "@/lib/api";
import ServicesTable from "@/components/ServicesTable";
import AutoRefresh from "@/components/AutoRefresh";
import { ButtonLink, Card, EmptyRow, Inline, PageHeader, Stat, Stats, Table, Td, Th, THead, Tr } from "@/components/ui";
import { requireSession } from "@/lib/authz";
import { selectedProject } from "@/lib/project";

export const dynamic = "force-dynamic";

// "/" is not a page of its own: with a project, it opens that project's
// overview (the user's default project, else the last one used), so the
// sidebar never shows two "Overview"s.
// Without one, it shows the getting-started view below.
export default async function Home() {
  const { user } = await requireSession();
  const [services, servers, projects, jar] = await Promise.all([
    api<Service[]>("/api/v1/services"), api<Server[]>("/api/v1/servers"), api<Project[]>("/api/v1/projects"), cookies(),
  ]);
  if (projects.length) {
    const p = selectedProject(projects, { last: jar.get("byrgi_project")?.value, preferred: user.defaultProject, landing: true })!;
    redirect(`/projects/${encodeURIComponent(p.slug)}`);
  }
  const gpus = servers.reduce((n, s) => n + (s.capabilities.gpus?.length ?? 0), 0);
  const busy = services.some((s) => ["queued", "pulling", "downloading", "verifying", "starting"].includes(s.status));
  const running = services.filter((s) => s.status === "running");
  return (
    <>
      <AutoRefresh active={busy} />
      <PageHeader title={`Welcome back${user.name ? `, ${user.name.split(" ")[0]}` : ""}`} description="Your servers, models and services at a glance." />
      <Stats>
        <Stat label="Servers online" value={`${servers.filter((s) => s.status === "online").length}/${servers.length}`} />
        <Stat label="GPUs" value={gpus} />
        <Stat label="Services running" value={`${running.length}/${services.length}`} />
        <Stat label="Models" value={services.filter((s) => s.kind === "model").length} />
        <Stat label="Agents" value={services.filter((s) => s.kind === "agent").length} />
      </Stats>
      {servers.length === 0 ? (
        <Card title="Get started" description="1. Create a project, 2. add a server (GPU or CPU), 3. deploy a model or an app.">
          <Inline>
            <ButtonLink href="/projects">Create a project</ButtonLink>
            <ButtonLink href="/servers" variant="secondary">Add a server</ButtonLink>
          </Inline>
        </Card>
      ) : (
        <>
          <Card title="Projects" flush actions={<ButtonLink href="/projects" size="sm" variant="secondary">All projects</ButtonLink>}>
            <Table>
              <THead><tr><Th>Project</Th><Th>Environments</Th><Th num>Services</Th><Th num>Running</Th><Th num>Models</Th></tr></THead>
              <tbody>
                {projects.map((p) => {
                  const mine = services.filter((s) => s.project === p.slug);
                  return (
                    <Tr key={p.id}>
                      <Td><Link href={`/projects/${encodeURIComponent(p.slug)}`} className="font-medium">{p.name}</Link></Td>
                      <Td muted>{p.environments.join(", ")}</Td>
                      <Td num>{mine.length}</Td>
                      <Td num>{mine.filter((s) => s.status === "running").length}</Td>
                      <Td num>{mine.filter((s) => s.kind === "model").length}</Td>
                    </Tr>
                  );
                })}
                {projects.length === 0 && <EmptyRow cols={5}>No projects yet. <Link href="/projects">Create one.</Link></EmptyRow>}
              </tbody>
            </Table>
          </Card>
          <ServicesTable services={services} title="All services" />
        </>
      )}
    </>
  );
}
