import { redirect } from "next/navigation";
import { Chat } from "@/components/Chat";
import { ButtonLink, Notice, PageHeader, Pill } from "@/components/ui";
import { can } from "@/lib/authz";
import { chatModels, gatewayConfigured } from "@/lib/gateway";
import { loadProject } from "@/lib/project";

export const dynamic = "force-dynamic";
export const metadata = { title: "Playground · Byrgi" };

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ env?: string; model?: string }> };

export default async function ProjectPlayground({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadProject(slug, sp.env);
  if (!(await can({ playground: ["chat"] }))) redirect(ctx.base);
  const models = gatewayConfigured() ? (await chatModels()).filter((m) => m.project === slug && m.environment === ctx.env) : [];
  const offline = models.filter((m) => m.server_status !== "online");
  return (
    <>
      <PageHeader title="Playground" badge={<Pill tone="primary">{ctx.env}</Pill>}
        description={`Chat with ${ctx.project.name}'s running models in ${ctx.env} through the gateway, to check that they work and how fast they answer.`} />
      {!gatewayConfigured() ? (
        <Notice title="The gateway is not configured for the dashboard">
          Set BYRGI_GATEWAY_URL and BYRGI_GATEWAY_MASTER_KEY on the web container.
        </Notice>
      ) : models.length === 0 ? (
        <Notice title={`No model is ready in ${ctx.env}`}
          actions={<ButtonLink href={`${ctx.base}/models${ctx.envQuery}`} size="sm" variant="secondary">Go to models</ButtonLink>}>
          A model appears here once it is running and registered in the gateway.
        </Notice>
      ) : (
        <>
          {offline.length > 0 && (
            <Notice title="The node agent is offline">
              {offline.map((m) => m.server_name).filter((v, i, a) => a.indexOf(v) === i).join(", ")} stopped reporting, so Byrgi cannot tell whether
              {" "}{offline.length === 1 ? "its model is" : "their models are"} still up. Requests may fail; start the agent again on that server.
            </Notice>
          )}
          <Chat initialModel={sp.model} models={models.map((m) => ({
            id: m.gateway_model,
            label: `${m.gateway_model} · ${m.hf_repo}${m.server_status !== "online" ? " · server offline" : ""}`,
          }))} />
        </>
      )}
    </>
  );
}
