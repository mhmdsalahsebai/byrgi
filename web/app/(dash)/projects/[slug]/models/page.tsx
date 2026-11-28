import { ChatsCircle, CloudArrowUp, RocketLaunch } from "@phosphor-icons/react/ssr";
import { api, type Gateway, type ManagedModel } from "@/lib/api";
import AutoRefresh from "@/components/AutoRefresh";
import { ModelsTable, modelsBusy } from "@/components/ModelsTable";
import { ActionLink, Notice, PageHeader, Pill } from "@/components/ui";
import { can } from "@/lib/authz";
import { loadProject } from "@/lib/project";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ env?: string }> };

export default async function ProjectModels({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadProject(slug, sp.env);
  const [all, gateway, canDeploy, canManage, canChat] = await Promise.all([
    api<ManagedModel[]>("/api/v1/models"), api<Gateway>("/api/v1/gateway"),
    can({ service: ["deploy"] }), can({ service: ["manage"] }), can({ playground: ["chat"] }),
  ]);
  const models = all.filter((m) => m.project === slug && m.environment === ctx.env);
  const prefix = ctx.env === "production" ? `${slug}/` : `${slug}/${ctx.env}/`;
  return (
    <>
      <AutoRefresh active={modelsBusy(models)} ms={4000} />
      <PageHeader title="Models" badge={<Pill tone="primary">{ctx.env}</Pill>}
        description={<>
          Running models are registered in the gateway as <code>{prefix}&lt;service&gt;</code>
          {gateway.public_url && <> at <code>{gateway.public_url.replace(/\/$/, "")}/v1</code></>}. Weights are pinned to a commit and checksum-verified.
        </>}
        actions={<>
          {canChat && <ActionLink href={`${ctx.base}/playground${ctx.envQuery}`} label="Open playground" icon={<ChatsCircle aria-hidden />} />}
          {canDeploy && <ActionLink href={`/services/new?kind=external&project=${encodeURIComponent(slug)}&env=${encodeURIComponent(ctx.env)}`} label="Add hosted model" icon={<CloudArrowUp aria-hidden />} />}
          {canDeploy && <ActionLink href={`/services/new?kind=model&project=${encodeURIComponent(slug)}&env=${encodeURIComponent(ctx.env)}`} variant="primary" label="Deploy a model" icon={<RocketLaunch aria-hidden />} />}
        </>} />
      {!gateway.configured && <Notice>The gateway is not configured, so models are only reachable on their own domains.</Notice>}
      <ModelsTable models={models} canChat={canChat} canManage={canManage} back={`${ctx.base}/models${ctx.envQuery}`}
        empty={`No models in ${ctx.env} yet.`} />
    </>
  );
}
