import { api, type Service } from "@/lib/api";
import ServicesTable from "@/components/ServicesTable";
import { ButtonLink, PageHeader } from "@/components/ui";
import { can } from "@/lib/authz";

export const dynamic = "force-dynamic";

export default async function ServicesPage() {
  const [services, canDeploy] = await Promise.all([api<Service[]>("/api/v1/services"), can({ service: ["deploy"] })]);
  return (
    <>
      <PageHeader title="Services" description="Models, apps, agents and MCP gateways across all projects."
        actions={canDeploy && <ButtonLink href="/services/new">Deploy</ButtonLink>} />
      <ServicesTable services={services} title="All services" />
    </>
  );
}
