import Link from "next/link";
import { redirect } from "next/navigation";
import { api, gib, type Project, type Provider, type Server, type Service } from "@/lib/api";
import { DeployForm, type DeployKind } from "@/components/Forms";
import { Card, PageHeader, Tabs } from "@/components/ui";
import { can } from "@/lib/authz";

export const dynamic = "force-dynamic";

const KINDS: { kind: DeployKind; label: string; about: string }[] = [
  { kind: "model", label: "Model (vLLM)", about: "Serve an open model with vLLM behind an OpenAI-compatible API. Weights come from Hugging Face (or a mirror), ModelScope, S3 / MinIO or a folder on the server, and are cached and verified." },
  { kind: "external", label: "Hosted model (API)", about: "Add OpenAI, Anthropic, Gemini, Groq and other hosted models to the gateway, next to your own models, with the same API keys, limits and usage tracking." },
  { kind: "app", label: "App (container)", about: "Run an existing container image, optionally on a public domain with HTTPS." },
  { kind: "agent", label: "Agent (cagent)", about: "Run a Docker Agent (cagent) with an HTTP API, wired to one of your models and the project's allowed MCP tools." },
  { kind: "mcp", label: "MCP gateway", about: "The project's tool gateway: runs the MCP servers you allow from the catalog and exposes only their allowed tools to agents." },
];

export default async function NewService({ searchParams }: { searchParams: Promise<{ kind?: string; project?: string; env?: string }> }) {
  if (!(await can({ service: ["deploy"] }))) redirect("/services");
  const sp = await searchParams;
  const k = KINDS.find((x) => x.kind === sp.kind) ?? KINDS[0];
  const kind = k.kind;
  const [projects, servers, services, providers] = await Promise.all([
    api<Project[]>("/api/v1/projects"), api<Server[]>("/api/v1/servers"), api<Service[]>("/api/v1/services"),
    kind === "external" ? api<Provider[]>("/api/v1/models/providers") : Promise.resolve([]),
  ]);
  const usable = servers.filter((s) => s.status !== "pending");
  // With a project/environment chosen, offer only its models and gateways.
  const needsServer = kind !== "external";
  const live = services.filter((s) => s.status !== "deleting" && s.driver !== "model.external" &&
    (!sp.project || (s.project === sp.project && s.environment === (sp.env || "production"))));
  const opt = (s: Service) => ({ value: s.name, label: `${s.name} · ${s.project}/${s.environment} on ${s.server_name}` });

  return (
    <>
      <PageHeader title="Deploy" description={k.about} />
      <div className="mb-5">
        <Tabs items={KINDS.map((x) => ({ href: `/services/new?${new URLSearchParams({ kind: x.kind, ...(sp.project ? { project: sp.project } : {}), ...(sp.env ? { env: sp.env } : {}) })}`, label: x.label, active: kind === x.kind }))} />
      </div>
      {projects.length === 0 || (needsServer && usable.length === 0) ? (
        <Card>
          <p>You need {projects.length === 0 && <Link href="/projects">a project</Link>}
            {projects.length === 0 && needsServer && usable.length === 0 && " and "}
            {needsServer && usable.length === 0 && <Link href="/servers">a connected server</Link>} first.</p>
        </Card>
      ) : (
        <DeployForm
          key={kind}
          kind={kind}
          projects={projects.flatMap((p) => p.environments.map((e) => ({ value: `${p.slug}/${e}`, label: `${p.name} / ${e}` })))}
          selected={sp.project ? `${sp.project}/${sp.env || "production"}` : undefined}
          models={live.filter((s) => s.kind === "model").map(opt)}
          gateways={live.filter((s) => s.kind === "mcp").map(opt)}
          providers={providers}
          servers={usable.map((s) => {
            const gpus = s.capabilities.gpus ?? [];
            const desc = gpus.length ? `${gpus.length}× ${gpus[0].name} (${gib(gpus[0].memory_total_bytes)})` : "no GPU";
            return { value: s.id, label: `${s.name} · ${desc}${s.status === "offline" ? " · offline" : ""}` };
          })}
        />
      )}
    </>
  );
}
