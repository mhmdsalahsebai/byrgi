import { api, type Gateway, type ManagedModel } from "@/lib/api";
import { ButtonLink, Notice, PageHeader } from "@/components/ui";
import AutoRefresh from "@/components/AutoRefresh";
import { ModelsTable, modelsBusy } from "@/components/ModelsTable";
import { can } from "@/lib/authz";

export const dynamic = "force-dynamic";

export default async function ModelsPage() {
  const [models, gateway, canDeploy, canManage, canChat] = await Promise.all([
    api<ManagedModel[]>("/api/v1/models"), api<Gateway>("/api/v1/gateway"),
    can({ service: ["deploy"] }), can({ service: ["manage"] }), can({ playground: ["chat"] }),
  ]);
  return (
    <>
      <AutoRefresh active={modelsBusy(models)} ms={4000} />
      <PageHeader title="All models"
        description={<>
          Every running model across projects, registered in the gateway as <code>&lt;project&gt;/&lt;service&gt;</code>
          {gateway.public_url && <> at <code>{gateway.public_url.replace(/\/$/, "")}/v1</code></>}.
        </>}
        actions={canDeploy && <><ButtonLink href="/services/new?kind=external" variant="secondary">Add hosted model</ButtonLink><ButtonLink href="/services/new?kind=model">Deploy a model</ButtonLink></>} />
      {!gateway.configured && <Notice>The gateway is not configured, so models are only reachable on their own domains.</Notice>}
      <ModelsTable models={models} canChat={canChat} canManage={canManage} back="/models" />
    </>
  );
}
