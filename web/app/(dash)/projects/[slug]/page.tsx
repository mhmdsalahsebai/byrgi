import Link from "next/link";
import { ArrowRight, Key, RocketLaunch } from "@phosphor-icons/react/ssr";
import { api, num, type ApiKey, type Gateway, type Project, type Server, type Service, type Usage } from "@/lib/api";
import AutoRefresh from "@/components/AutoRefresh";
import ServicesTable from "@/components/ServicesTable";
import { TemplateCards } from "@/components/QuickStart";
import { quickStartProps, suggestedTemplates } from "@/lib/quickstart";
import { ActionLink, Badge, Card, CodeBlock, Notice, PageHeader, Pill, Stat, Stats } from "@/components/ui";
import { can } from "@/lib/authz";
import { loadProject } from "@/lib/project";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ env?: string }> };

export default async function ProjectOverview({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadProject(slug, sp.env);
  const p = encodeURIComponent(slug);
  const [services, keys, gateway, usage, canDeploy, servers, projects] = await Promise.all([
    api<Service[]>(`/api/v1/services?project=${p}&env=${encodeURIComponent(ctx.env)}`),
    api<ApiKey[]>(`/api/v1/projects/${p}/api-keys`),
    api<Gateway>("/api/v1/gateway"),
    api<Usage>(`/api/v1/usage?project=${p}&days=30`),
    can({ service: ["deploy"] }),
    api<Server[]>("/api/v1/servers"),
    api<Project[]>("/api/v1/projects"),
  ]);
  const activeKeys = keys.filter((k) => !k.revoked_at && (!k.expires_at || new Date(k.expires_at) > new Date()));
  const envKeys = activeKeys.filter((k) => !k.environment || k.environment === ctx.env);
  const models = services.filter((s) => s.kind === "model");
  const busy = services.some((s) => ["queued", "pulling", "downloading", "verifying", "starting", "deleting"].includes(s.status));
  const baseURL = gateway.public_url ? `${gateway.public_url.replace(/\/$/, "")}/v1` : "";
  const example = models.find((m) => m.gateway?.status === "registered")?.gateway?.model
    ?? `${slug}/${ctx.env === "production" ? "" : `${ctx.env}/`}<service>`;
  const deployHref = `/services/new?project=${p}&env=${encodeURIComponent(ctx.env)}`;
  // One-click templates that fit a connected server, deployed into this environment.
  const suggested = canDeploy ? suggestedTemplates(servers) : [];
  const oneClick = suggested.length > 0 && (
    <section aria-labelledby="one-click" className="mb-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="one-click">One-click deploy</h2>
          <p className="mt-0.5 text-sm text-fg-muted">Popular open models that fit your servers, with settings known to work. They deploy to {ctx.env}.</p>
        </div>
        <ActionLink href={deployHref} label="All templates" icon={<ArrowRight aria-hidden />} />
      </div>
      <TemplateCards {...quickStartProps(projects, servers, { project: slug, env: ctx.env }, suggested)} />
    </section>
  );

  return (
    <>
      <AutoRefresh active={busy} />
      <PageHeader title={ctx.project.name} badge={<Pill tone="primary">{ctx.env}</Pill>}
        description={<>{slug} · {ctx.envs.length} environment{ctx.envs.length === 1 ? "" : "s"} · <Link href={`${ctx.base}/settings${ctx.envQuery}`}>manage</Link></>}
        actions={<>
          <ActionLink href={`${ctx.base}/keys${ctx.envQuery}`} label="API keys" icon={<Key aria-hidden />} />
          {canDeploy && <ActionLink href={deployHref} variant="primary" label={`Deploy to ${ctx.env}`} icon={<RocketLaunch aria-hidden />} />}
        </>} />

      <Stats>
        <Stat label={`Services in ${ctx.env}`} value={`${services.filter((s) => s.status === "running").length}/${services.length}`} hint="running" />
        <Stat label="Models" value={models.length} />
        <Stat label="Active API keys" value={envKeys.length} hint={envKeys.length !== activeKeys.length ? `${activeKeys.length} in the project` : "can reach this environment"} />
        <Stat label="Requests · 30d" value={num(usage.totals.requests)} hint="all environments" />
        <Stat label="Tokens · 30d" value={num(usage.totals.total_tokens)} hint="all environments" />
      </Stats>

      {services.length === 0 && oneClick}
      <ServicesTable services={services} title={`Services in ${ctx.env}`} deployHref={deployHref} showProject={false} />
      {services.length > 0 && oneClick}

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
