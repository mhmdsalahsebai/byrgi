import { redirect } from "next/navigation";
import { Chat } from "@/components/Chat";
import { ButtonLink, Notice, PageHeader } from "@/components/ui";
import { can } from "@/lib/authz";
import { chatModels, gatewayConfigured } from "@/lib/gateway";

export const dynamic = "force-dynamic";
export const metadata = { title: "Playground · Byrgi" };

export default async function PlaygroundPage({ searchParams }: { searchParams: Promise<{ model?: string }> }) {
  if (!(await can({ playground: ["chat"] }))) redirect("/");
  const { model } = await searchParams;
  const models = gatewayConfigured() ? await chatModels() : [];
  return (
    <>
      <PageHeader title="Playground" description="Chat with any running model through the gateway to check that it works and how fast it answers." />
      {!gatewayConfigured() ? (
        <Notice title="The gateway is not configured for the dashboard">
          Set BYRGI_GATEWAY_URL and BYRGI_GATEWAY_MASTER_KEY on the web container.
        </Notice>
      ) : models.length === 0 ? (
        <Notice title="No model is ready" actions={<ButtonLink href="/models" size="sm" variant="secondary">Go to models</ButtonLink>}>
          A model appears here once it is running and registered in the gateway.
        </Notice>
      ) : (
        <Chat initialModel={model} models={models.map((m) => ({ id: m.gateway_model, label: `${m.gateway_model} · ${m.hf_repo}` }))} />
      )}
    </>
  );
}
