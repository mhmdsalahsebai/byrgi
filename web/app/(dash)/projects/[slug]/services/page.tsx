import { RocketLaunch } from "@phosphor-icons/react/ssr";
import { api, type Service } from "@/lib/api";
import AutoRefresh from "@/components/AutoRefresh";
import ServicesTable from "@/components/ServicesTable";
import { ActionLink, PageHeader, Pill } from "@/components/ui";
import { can } from "@/lib/authz";
import { loadProject } from "@/lib/project";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ env?: string }> };

export default async function ProjectServices({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadProject(slug, sp.env);
  const [services, canDeploy] = await Promise.all([
    api<Service[]>(`/api/v1/services?project=${encodeURIComponent(slug)}&env=${encodeURIComponent(ctx.env)}`),
    can({ service: ["deploy"] }),
  ]);
  const busy = services.some((s) => ["queued", "pulling", "downloading", "verifying", "starting", "deleting"].includes(s.status));
  const deployHref = `/services/new?project=${encodeURIComponent(slug)}&env=${encodeURIComponent(ctx.env)}`;
  return (
    <>
      <AutoRefresh active={busy} />
      <PageHeader title="Services" badge={<Pill tone="primary">{ctx.env}</Pill>}
        description={`Models, apps, agents and the MCP gateway in ${ctx.project.name} / ${ctx.env}. Services in one environment share a private network.`}
        actions={canDeploy && <ActionLink href={deployHref} variant="primary" label={`Deploy to ${ctx.env}`} icon={<RocketLaunch aria-hidden />} />} />
      <ServicesTable services={services} title={`${services.length} service${services.length === 1 ? "" : "s"}`} deployHref={deployHref} showProject={false} />
    </>
  );
}
