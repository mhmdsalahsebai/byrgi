import Link from "next/link";
import { api, num, type ApiKey, type Gateway, type Service, type Usage } from "@/lib/api";
import AutoRefresh from "@/components/AutoRefresh";
import ServicesTable from "@/components/ServicesTable";
import { Badge, ButtonLink, Card, CodeBlock, Notice, PageHeader, Pill, Stat, Stats } from "@/components/ui";
import { can } from "@/lib/authz";
import { loadProject } from "@/lib/project";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ env?: string }> };

export default async function ProjectOverview({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadProject(slug, sp.env);
  const p = encodeURIComponent(slug);
  const [services, keys, gateway, usage, canDeploy] = await Promise.all([
    api<Service[]>(`/api/v1/services?project=${p}&env=${encodeURIComponent(ctx.env)}`),
    api<ApiKey[]>(`/api/v1/projects/${p}/api-keys`),
    api<Gateway>("/api/v1/gateway"),
    api<Usage>(`/api/v1/usage?project=${p}&days=30`),
    can({ service: ["deploy"] }),
  ]);
  const activeKeys = keys.filter((k) => !k.revoked_at && (!k.expires_at || new Date(k.expires_at) > new Date()));
  const envKeys = activeKeys.filter((k) => !k.environment || k.environment === ctx.env);
  const models = services.filter((s) => s.kind === "model");
  const busy = services.some((s) => ["queued", "pulling", "downloading", "verifying", "starting", "deleting"].includes(s.status));
  const baseURL = gateway.public_url ? `${gateway.public_url.replace(/\/$/, "")}/v1` : "";
  const example = models.find((m) => m.gateway?.status === "registered")?.gateway?.model
    ?? `${slug}/${ctx.env === "production" ? "" : `${ctx.env}/`}<service>`;
  const deployHref = `/services/new?project=${p}&env=${encodeURIComponent(ctx.env)}`;

  return (
    <>
      <AutoRefresh active={busy} />
      <PageHeader title={ctx.project.name} badge={<Pill tone="primary">{ctx.env}</Pill>}
        description={<>{slug} · {ctx.envs.length} environment{ctx.envs.length === 1 ? "" : "s"} · <Link href={`${ctx.base}/settings${ctx.envQuery}`}>manage</Link></>}
        actions={<>
          <ButtonLink href={`${ctx.base}/keys${ctx.envQuery}`} variant="secondary">API keys</ButtonLink>
          {canDeploy && <ButtonLink href={deployHref}>Deploy to {ctx.env}</ButtonLink>}
        </>} />

      <Stats>
        <Stat label={`Services in ${ctx.env}`} value={`${services.filter((s) => s.status === "running").length}/${services.length}`} hint="running" />
        <Stat label="Models" value={models.length} />
        <Stat label="Active API keys" value={envKeys.length} hint={envKeys.length !== activeKeys.length ? `${activeKeys.length} in the project` : "can reach this environment"} />
        <Stat label="Requests · 30d" value={num(usage.totals.requests)} hint="all environments" />
        <Stat label="Tokens · 30d" value={num(usage.totals.total_tokens)} hint="all environments" />
      </Stats>

      <ServicesTable services={services} title={`Services in ${ctx.env}`} deployHref={deployHref} showProject={false} />

      <Card title="Call the models" actions={gateway.configured && <Badge status={gateway.healthy ? "online" : "unreachable"} />}>
        {gateway.configured ? (
          <>
            <p className="text-sm text-fg-muted">
              The gateway is OpenAI-compatible. Create a key on the <Link href={`${ctx.base}/keys${ctx.envQuery}`}>API keys</Link> page;
              keys only reach this project&apos;s models (optionally one environment or some models).
            </p>
            {!gateway.healthy && <Notice tone="danger" className="mb-0">Gateway unreachable: {gateway.error}</Notice>}
            <CodeBlock>{`curl ${baseURL || "<BYRGI_GATEWAY_PUBLIC_URL>/v1"}/chat/completions \\
  -H "Authorization: Bearer $BYRGI_API_KEY" -H "Content-Type: application/json" \\
  -d '{"model":"${example}","messages":[{"role":"user","content":"Hello"}]}'`}</CodeBlock>
          </>
        ) : (
          <Notice className="mb-0">The gateway is not configured on the server, so API keys cannot be created.</Notice>
        )}
      </Card>
    </>
  );
}
