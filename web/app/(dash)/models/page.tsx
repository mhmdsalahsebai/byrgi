import { CloudArrowUp, RocketLaunch } from "@phosphor-icons/react/ssr";
import { api, type Gateway, type ManagedModel } from "@/lib/api";
import { ActionLink, Notice, PageHeader } from "@/components/ui";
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
        actions={canDeploy && <>
          <ActionLink href="/services/new?kind=external" label="Add hosted model" icon={<CloudArrowUp aria-hidden />} />
          <ActionLink href="/services/new?kind=model" variant="primary" label="Deploy a model" icon={<RocketLaunch aria-hidden />} />
        </>} />
      {!gateway.configured && <Notice>The gateway is not configured, so models are only reachable on their own domains.</Notice>}
      <ModelsTable models={models} canChat={canChat} canManage={canManage} back="/models" />
    </>
  );
}
