import Link from "next/link";
import { api, type Project } from "@/lib/api";
import { CreateProjectForm } from "@/components/Forms";
import { Button, Card, EmptyRow, Hidden, PageHeader, Pill, Table, Td, Th, THead, Tr } from "@/components/ui";
import { CreateButton } from "@/components/ui/Modal";
import { can, requireSession } from "@/lib/authz";
import { setDefaultProject } from "../actions";

export const dynamic = "force-dynamic";

export default async function ProjectsPage() {
  const [projects, canCreate, { user }] = await Promise.all([api<Project[]>("/api/v1/projects"), can({ project: ["create"] }), requireSession()]);
  const preferred = user.defaultProject ?? "";
  return (
    <>
      <PageHeader title="Projects" description="Each project environment gets its own isolated Docker network and its own secrets. Your default project opens when you sign in."
        actions={canCreate && (
          <CreateButton label="New project" description="A project groups services, models, API keys and secrets. It starts with a production environment.">
            <CreateProjectForm defaultChecked={projects.length === 0} />
          </CreateButton>
        )} />
      <Card title="All projects" flush>
        <Table>
          <THead><tr><Th>Slug</Th><Th>Name</Th><Th>Environments</Th><Th /></tr></THead>
          <tbody>
            {projects.map((p) => (
              <Tr key={p.id}>
                <Td>
                  <Link href={`/projects/${p.slug}`} className="font-medium">{p.slug}</Link>
                  {p.slug === preferred && <Pill tone="primary" className="ml-2">default</Pill>}
                </Td>
                <Td>{p.name}</Td>
                <Td muted>{p.environments.join(", ")}</Td>
                <Td>
                  <form action={setDefaultProject} className="flex justify-end">
                    <Hidden name="project" value={p.slug === preferred ? "" : p.slug} />
                    <Button variant={p.slug === preferred ? "ghost" : "secondary"} size="sm">
                      {p.slug === preferred ? "Unset default" : "Make default"}
                    </Button>
                  </form>
                </Td>
              </Tr>
            ))}
            {projects.length === 0 && <EmptyRow cols={4}>No projects yet.</EmptyRow>}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
