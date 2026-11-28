import { api, type Server, type Service } from "@/lib/api";
import ServicesTable from "@/components/ServicesTable";
import AutoRefresh from "@/components/AutoRefresh";
import { ButtonLink, Card, Inline, PageHeader, Stat, Stats } from "@/components/ui";
import { requireSession } from "@/lib/authz";

export const dynamic = "force-dynamic";

export default async function Overview() {
  const { user } = await requireSession();
  const [services, servers] = await Promise.all([api<Service[]>("/api/v1/services"), api<Server[]>("/api/v1/servers")]);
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
        <ServicesTable services={services} />
      )}
    </>
  );
}
