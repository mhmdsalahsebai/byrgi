import Link from "next/link";
import { redirect } from "next/navigation";
import { api, type Project, type Provider, type Server, type Service } from "@/lib/api";
import { DeployForm, type DeployKind } from "@/components/Forms";
import { QuickStart } from "@/components/QuickStart";
import { quickStartProps, serverLabel } from "@/lib/quickstart";
import { templateById } from "@/lib/templates";
import { Card, PageHeader, Tabs } from "@/components/ui";
import { can } from "@/lib/authz";

export const dynamic = "force-dynamic";

const KINDS: { kind: DeployKind | "quick"; label: string; about: string }[] = [
  { kind: "quick", label: "Quick start", about: "Deploy a popular open model in one step, with settings that are known to work. Templates are shortcuts: anything else deploys from the other tabs." },
  { kind: "model", label: "Model (vLLM)", about: "Serve an open model with vLLM behind an OpenAI-compatible API. Weights come from Hugging Face (or a mirror), ModelScope, S3 / MinIO or a folder on the server, and are cached and verified." },
  { kind: "external", label: "Hosted model (API)", about: "Add OpenAI, Anthropic, Gemini, Groq and other hosted models to the gateway, next to your own models, with the same API keys, limits and usage tracking." },
  { kind: "app", label: "App (container)", about: "Run an existing container image, optionally on a public domain with HTTPS." },
  { kind: "agent", label: "Agent (cagent)", about: "Run a Docker Agent (cagent) with an HTTP API, wired to one of your models and the project's allowed MCP tools." },
  { kind: "mcp", label: "MCP gateway", about: "The project's tool gateway: runs the MCP servers you allow from the catalog and exposes only their allowed tools to agents." },
];

export default async function NewService({ searchParams }: { searchParams: Promise<{ kind?: string; project?: string; env?: string; template?: string }> }) {
  if (!(await can({ service: ["deploy"] }))) redirect("/services");
  const sp = await searchParams;
  const k = KINDS.find((x) => x.kind === sp.kind) ?? KINDS[0];
  const kind = k.kind;
  const template = templateById(sp.template);
  const [projects, servers, services, providers] = await Promise.all([
    api<Project[]>("/api/v1/projects"), api<Server[]>("/api/v1/servers"), api<Service[]>("/api/v1/services"),
    kind === "external" ? api<Provider[]>("/api/v1/models/providers") : Promise.resolve([]),
  ]);
  const usable = servers.filter((s) => s.status !== "pending");
  // With a project/environment chosen, offer only its models and gateways.
  const needsServer = kind !== "external";
  const ctx = { ...(sp.project ? { project: sp.project } : {}), ...(sp.env ? { env: sp.env } : {}) };
  const qs = quickStartProps(projects, usable, sp);
  const live = services.filter((s) => s.status !== "deleting" && s.driver !== "model.external" &&
    (!sp.project || (s.project === sp.project && s.environment === (sp.env || "production"))));
  const opt = (s: Service) => ({ value: s.name, label: `${s.name} · ${s.project}/${s.environment} on ${s.server_name}` });

  return (
    <>
      <PageHeader title="Deploy" description={k.about} />
      <div className="mb-5">
        <Tabs items={KINDS.map((x) => ({ href: `/services/new?${new URLSearchParams({ kind: x.kind, ...ctx })}`, label: x.label, active: kind === x.kind }))} />
      </div>
      {projects.length === 0 || (needsServer && usable.length === 0) ? (
        <Card>
          <p>You need {projects.length === 0 && <Link href="/projects">a project</Link>}
            {projects.length === 0 && needsServer && usable.length === 0 && " and "}
            {needsServer && usable.length === 0 && <Link href="/servers">a connected server</Link>} first.</p>
        </Card>
      ) : kind === "quick" ? (
        <QuickStart
          {...qs}
          custom={Object.fromEntries((["model", "app", "external"] as const).map((k) => [k, `/services/new?${new URLSearchParams({ kind: k, ...ctx })}`])) as { model: string; app: string; external: string }}
        />
      ) : (
        <DeployForm
          key={`${kind}-${template?.id ?? ""}`}
          kind={kind}
          initial={template && template.kind === kind ? { ...template.values, name: template.service } : undefined}
          projects={qs.projects}
          selected={qs.selected}
          models={live.filter((s) => s.kind === "model").map(opt)}
          gateways={live.filter((s) => s.kind === "mcp").map(opt)}
          providers={providers}
          servers={usable.map((s) => ({ value: s.id, label: serverLabel(s) }))}
        />
      )}
    </>
  );
}
