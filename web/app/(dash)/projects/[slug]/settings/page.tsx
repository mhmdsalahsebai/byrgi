import Link from "next/link";
import { api, type Secret } from "@/lib/api";
import { ConfirmButton, DeleteEnvironmentButton, EnvironmentForm, SecretForm } from "@/components/Forms";
import { CreateButton } from "@/components/ui/Modal";
import { Card, EmptyRow, Hidden, PageHeader, Pill, Table, Td, Th, THead, Tr, ago } from "@/components/ui";
import { can } from "@/lib/authz";
import { loadProject } from "@/lib/project";
import { deleteSecret } from "../../../actions";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ env?: string }> };

export default async function ProjectSettings({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadProject(slug, sp.env);
  const [secrets, canEnvs, canSecrets] = await Promise.all([
    api<Secret[]>(`/api/v1/projects/${encodeURIComponent(slug)}/secrets?env=${encodeURIComponent(ctx.env)}`),
    can({ project: ["create"] }),
    can({ project: ["secrets"] }),
  ]);
  const envLink = (e: string) => `${ctx.base}/settings${e === "production" ? "" : `?env=${encodeURIComponent(e)}`}`;

  return (
    <>
      <PageHeader title="Environments & secrets"
        description={`Environments split ${ctx.project.name} into isolated copies (for example production and staging), each with its own services, network and secrets.`} />

      <Card title="Environments" flush actions={canEnvs && (
        <CreateButton label="New environment" size="sm" title="Create an environment" description={`An isolated copy of ${ctx.project.name} with its own services, network and secrets.`}>
          <EnvironmentForm project={slug} envs={ctx.envs.map((e) => e.name)} />
        </CreateButton>
      )}>
        <Table>
          <THead><tr><Th>Name</Th><Th num>Services</Th><Th num>Secrets</Th><Th num>Scoped keys</Th><Th>Created</Th><Th /></tr></THead>
          <tbody>
            {ctx.envs.map((e) => (
              <Tr key={e.name}>
                <Td>
                  <Link href={envLink(e.name)} className="font-medium">{e.name}</Link>
                  {e.name === ctx.env && <Pill tone="primary" className="ml-2">selected</Pill>}
                </Td>
                <Td num>{e.services}</Td>
                <Td num>{e.secrets}</Td>
                <Td num>{e.api_keys}</Td>
                <Td muted nowrap>{ago(e.created_at)}</Td>
                <Td>{canEnvs && ctx.envs.length > 1 && <DeleteEnvironmentButton project={slug} env={e.name} />}</Td>
              </Tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card title={<>Secrets in <code>{ctx.env}</code></>} flush
        description="Referenced by services in this environment (app secrets, model HF tokens, MCP server credentials). Switch the environment in the top bar to edit another one."
        actions={canSecrets && (
          <CreateButton label="Add secret" size="sm" title={<>Add a secret to <code>{ctx.env}</code></>}>
            <SecretForm project={slug} env={ctx.env} />
          </CreateButton>
        )}>
        <Table>
          <THead><tr><Th>Name</Th><Th>Updated</Th><Th /></tr></THead>
          <tbody>
            {secrets.map((s) => (
              <Tr key={s.name}>
                <Td><code>{s.name}</code></Td>
                <Td muted>{ago(s.updated_at)}</Td>
                <Td>
                  {canSecrets && (
                    <form action={deleteSecret} className="flex justify-end">
                      <Hidden name="project" value={slug} />
                      <Hidden name="env" value={ctx.env} />
                      <Hidden name="name" value={s.name} />
                      <ConfirmButton variant="danger" size="sm"
                        message={`Delete ${s.name} from ${ctx.env}? Services that use it fail on their next deploy. This cannot be undone.`}>Delete</ConfirmButton>
                    </form>
                  )}
                </Td>
              </Tr>
            ))}
            {secrets.length === 0 && <EmptyRow cols={3}>No secrets in {ctx.env} yet.</EmptyRow>}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
