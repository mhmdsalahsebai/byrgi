import { api, type Service } from "@/lib/api";
import { SecretForm } from "@/components/Forms";
import ServicesTable from "@/components/ServicesTable";
import { ago } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [secrets, services] = await Promise.all([
    api<{ name: string; updated_at: string }[]>(`/api/v1/projects/${encodeURIComponent(slug)}/secrets`),
    api<Service[]>(`/api/v1/services?project=${encodeURIComponent(slug)}`),
  ]);
  return (
    <>
      <div className="header"><h1>{slug}</h1></div>
      <ServicesTable services={services} />
      <SecretForm project={slug} />
      <div className="card table-wrap">
        <h2>Secrets (production)</h2>
        <table>
          <thead><tr><th>Name</th><th>Updated</th></tr></thead>
          <tbody>
            {secrets.map((s) => <tr key={s.name}><td><code>{s.name}</code></td><td className="muted">{ago(s.updated_at)}</td></tr>)}
            {secrets.length === 0 && <tr><td colSpan={2} className="muted">No secrets yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
