import { RocketLaunch } from "@phosphor-icons/react/ssr";
import { api, type Service } from "@/lib/api";
import ServicesTable from "@/components/ServicesTable";
import { ActionLink, PageHeader } from "@/components/ui";
import { can } from "@/lib/authz";

export const dynamic = "force-dynamic";

export default async function ServicesPage() {
  const [services, canDeploy] = await Promise.all([api<Service[]>("/api/v1/services"), can({ service: ["deploy"] })]);
  return (
    <>
      <PageHeader title="Services" description="Models, apps, agents and MCP gateways across all projects."
        actions={canDeploy && <ActionLink href="/services/new" variant="primary" label="Deploy" icon={<RocketLaunch aria-hidden />} />} />
      <ServicesTable services={services} title="All services" />
    </>
  );
}
