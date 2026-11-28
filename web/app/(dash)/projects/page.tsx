import Link from "next/link";
import { api, type Project } from "@/lib/api";
import { CreateProjectForm } from "@/components/Forms";
import { Card, EmptyRow, PageHeader, Table, Td, Th, THead, Tr } from "@/components/ui";
import { can } from "@/lib/authz";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const [projects, canCreate] = await Promise.all([api<Project[]>("/api/v1/projects"), can({ project: ["create"] })]);
  return (
    <>
      <PageHeader title="Projects" description="Each project environment gets its own isolated Docker network and its own secrets." />
      {canCreate && <CreateProjectForm />}
      <Card title="All projects" flush>
        <Table>
          <THead><tr><Th>Slug</Th><Th>Name</Th><Th>Environments</Th></tr></THead>
          <tbody>
            {projects.map((p) => (
              <Tr key={p.id}>
                <Td><Link href={`/projects/${p.slug}`} className="font-medium">{p.slug}</Link></Td>
                <Td>{p.name}</Td>
                <Td muted>{p.environments.join(", ")}</Td>
              </Tr>
            ))}
            {projects.length === 0 && <EmptyRow cols={3}>No projects yet.</EmptyRow>}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
