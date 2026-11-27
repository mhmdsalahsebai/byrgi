import Link from "next/link";
import { api, gib, type Project, type Server } from "@/lib/api";
import { DeployForm } from "@/components/Forms";

export const dynamic = "force-dynamic";

export default async function NewService({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const kind = (await searchParams).kind === "app" ? "app" : "model";
  const [projects, servers] = await Promise.all([api<Project[]>("/api/v1/projects"), api<Server[]>("/api/v1/servers")]);
  const usable = servers.filter((s) => s.status !== "pending");

  return (
    <>
      <div className="header">
        <div>
          <h1>Deploy</h1>
          <p className="muted">
            {kind === "model"
              ? "Serve a Hugging Face model with vLLM behind an OpenAI-compatible API. Weights are cached on the server and checksum-verified."
              : "Run an existing container image, optionally on a public domain with HTTPS."}
          </p>
        </div>
      </div>
      <div className="tabs">
        <Link href="/services/new?kind=model" className={kind === "model" ? "active" : ""}>Model (vLLM)</Link>
        <Link href="/services/new?kind=app" className={kind === "app" ? "active" : ""}>App (container)</Link>
      </div>
      {projects.length === 0 || usable.length === 0 ? (
        <div className="card">
          <p>You need {projects.length === 0 && <Link href="/projects">a project</Link>}
            {projects.length === 0 && usable.length === 0 && " and "}
            {usable.length === 0 && <Link href="/servers">a connected server</Link>} first.</p>
        </div>
      ) : (
        <DeployForm
          key={kind}
          kind={kind}
          projects={projects.map((p) => ({ value: p.slug, label: p.name }))}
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
