import { api, num, type ApiKey, type Gateway, type ManagedModel } from "@/lib/api";
import { ApiKeyForm, ConfirmButton } from "@/components/Forms";
import { CreateButton } from "@/components/ui/Modal";
import { Badge, Card, EmptyRow, Hidden, PageHeader, Sub, Table, Tabs, Td, Th, THead, Tr, ago } from "@/components/ui";
import { can } from "@/lib/authz";
import { loadProject } from "@/lib/project";
import { revokeApiKey } from "../../../actions";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ env?: string; show?: string }> };

function limits(k: ApiKey): string {
  const parts: string[] = [];
  if (k.rpm_limit) parts.push(`${num(k.rpm_limit)} rpm`);
  if (k.tpm_limit) parts.push(`${num(k.tpm_limit)} tpm`);
  if (k.max_parallel) parts.push(`${k.max_parallel} parallel`);
  if (k.max_budget) parts.push(`$${k.max_budget}${k.budget_duration ? ` / ${k.budget_duration}` : ""}`);
  return parts.join(" · ") || "none";
}

function keyState(k: ApiKey) {
  if (k.revoked_at) return "revoked";
  if (k.expires_at && new Date(k.expires_at) < new Date()) return "expired";
  return "active";
}

export default async function ProjectKeys({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadProject(slug, sp.env);
  const [keys, gateway, models, canKeys] = await Promise.all([
    api<ApiKey[]>(`/api/v1/projects/${encodeURIComponent(slug)}/api-keys`),
    api<Gateway>("/api/v1/gateway"),
    api<ManagedModel[]>("/api/v1/models"),
    can({ project: ["keys"] }),
  ]);
  const showAll = sp.show === "all";
  const active = keys.filter((k) => keyState(k) === "active");
  const shown = showAll ? keys : active;
  const tab = (all: boolean) => {
    const q = new URLSearchParams();
    if (ctx.env !== "production") q.set("env", ctx.env);
    if (all) q.set("show", "all");
    return q.size ? `${ctx.base}/keys?${q}` : `${ctx.base}/keys`;
  };

  return (
    <>
      <PageHeader title="API keys"
        description={<>Keys for the OpenAI-compatible gateway{gateway.public_url && <> at <code>{gateway.public_url.replace(/\/$/, "")}/v1</code></>}.
          A key only reaches {ctx.project.name}&apos;s models: all of them, one environment&apos;s, or the ones you pick. Revoking takes effect immediately.</>}
        actions={canKeys && (
          <CreateButton label="New API key" title="Create an API key" modalSize="lg" description="Leave a limit empty for no limit. The key is shown once.">
            <ApiKeyForm project={slug} env={ctx.env} envs={ctx.envs.map((e) => e.name)}
              models={models.filter((m) => m.project === slug).map((m) => ({
                name: m.gateway_model, environment: m.environment, running: m.gateway_status === "registered",
              }))}
              disabled={gateway.configured ? undefined : "Configure the LiteLLM gateway first (BYRGI_GATEWAY_URL and BYRGI_GATEWAY_MASTER_KEY)."} />
          </CreateButton>
        )} />

      <Card title="Keys" flush actions={keys.length > active.length && (
        <Tabs items={[{ href: tab(false), label: `Active (${active.length})`, active: !showAll }, { href: tab(true), label: `All (${keys.length})`, active: showAll }]} />
      )}>
        <Table>
          <THead><tr><Th>Name</Th><Th>Key</Th><Th>Scope</Th><Th>Limits</Th><Th num>Requests</Th><Th num>Tokens</Th><Th>Last used</Th><Th>State</Th><Th /></tr></THead>
          <tbody>
            {shown.map((k) => {
              const st = keyState(k);
              return (
                <Tr key={k.id}>
                  <Td className="font-medium">{k.name}<Sub>created {ago(k.created_at)}</Sub></Td>
                  <Td><code>{k.prefix}…</code></Td>
                  <Td className="max-w-64">
                    {k.environment ? `${k.environment} only` : "all environments"}
                    <Sub>{k.models.length ? k.models.join(", ") : "every model"}</Sub>
                  </Td>
                  <Td muted>{limits(k)}</Td>
                  <Td num>{num(k.requests)}</Td>
                  <Td num>{num(k.total_tokens)}</Td>
                  <Td muted nowrap>{ago(k.last_used_at)}</Td>
                  <Td>
                    <Badge status={st} />
                    {k.expires_at && st === "active" && <Sub>until {new Date(k.expires_at).toLocaleDateString()}</Sub>}
                    {k.revoked_at && <Sub>{ago(k.revoked_at)}</Sub>}
                  </Td>
                  <Td>
                    {canKeys && !k.revoked_at && (
                      <form action={revokeApiKey}>
                        <Hidden name="project" value={slug} />
                        <Hidden name="id" value={k.id} />
                        <ConfirmButton variant="danger" size="sm"
                          message={`Revoke "${k.name}" (${k.prefix}…)? Requests with it fail immediately. This cannot be undone.`}>Revoke</ConfirmButton>
                      </form>
                    )}
                  </Td>
                </Tr>
              );
            })}
            {shown.length === 0 && <EmptyRow cols={9}>{keys.length ? "No active keys." : "No API keys yet."}</EmptyRow>}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
