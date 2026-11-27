import Link from "next/link";
import { api, type Project } from "@/lib/api";
import { CreateProjectForm } from "@/components/Forms";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const projects = await api<Project[]>("/api/v1/projects");
  return (
    <>
      <div className="header">
        <div>
          <h1>Projects</h1>
          <p className="muted">Each project environment gets its own isolated Docker network and its own secrets.</p>
        </div>
      </div>
      <CreateProjectForm />
      <div className="card table-wrap">
        <table>
          <thead><tr><th>Slug</th><th>Name</th><th>Environments</th></tr></thead>
          <tbody>
            {projects.map((p) => (
              <tr key={p.id}>
                <td><Link href={`/projects/${p.slug}`}>{p.slug}</Link></td>
                <td>{p.name}</td>
                <td>{p.environments.join(", ")}</td>
              </tr>
            ))}
            {projects.length === 0 && <tr><td colSpan={3} className="muted">No projects yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
