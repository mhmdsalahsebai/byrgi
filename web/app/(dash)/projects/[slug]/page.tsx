import Link from "next/link";
import { api, num, type ApiKey, type Gateway, type Service, type Usage } from "@/lib/api";
import { ApiKeyForm, SecretForm } from "@/components/Forms";
import ServicesTable from "@/components/ServicesTable";
import { Badge, Button, Card, EmptyRow, Hidden, Notice, PageHeader, Sub, Table, Td, Th, THead, Tr, ago } from "@/components/ui";
import { can } from "@/lib/authz";
import { revokeApiKey } from "../../actions";

export const dynamic = "force-dynamic";

function limits(k: ApiKey): string {
  const parts: string[] = [];
  if (k.rpm_limit) parts.push(`${num(k.rpm_limit)} rpm`);
  if (k.tpm_limit) parts.push(`${num(k.tpm_limit)} tpm`);
  if (k.max_parallel) parts.push(`${k.max_parallel} parallel`);
  if (k.max_budget) parts.push(`$${k.max_budget}${k.budget_duration ? ` / ${k.budget_duration}` : ""}`);
  return parts.join(" · ") || "none";
}

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = encodeURIComponent(slug);
  const [secrets, services, keys, gateway, usage, canKeys, canSecrets] = await Promise.all([
    api<{ name: string; updated_at: string }[]>(`/api/v1/projects/${p}/secrets`),
    api<Service[]>(`/api/v1/services?project=${p}`),
    api<ApiKey[]>(`/api/v1/projects/${p}/api-keys`),
    api<Gateway>("/api/v1/gateway"),
    api<Usage>(`/api/v1/usage?project=${p}&days=30`),
    can({ project: ["keys"] }),
    can({ project: ["secrets"] }),
  ]);
  const baseURL = gateway.public_url ? `${gateway.public_url.replace(/\/$/, "")}/v1` : "";
  return (
    <>
      <PageHeader title={slug} description={<>
        {services.length} services · {keys.filter((k) => !k.revoked_at).length} active API keys · {num(usage.totals.requests)} requests and{" "}
        {num(usage.totals.total_tokens)} tokens in 30 days · <Link href={`/usage?project=${p}`}>usage</Link>
      </>} />
      <ServicesTable services={services} />

      <Card title="Gateway" actions={gateway.configured && (gateway.healthy ? <Badge status="online" /> : <Badge status="unreachable" />)}>
        {gateway.configured ? (
          <div className="flex flex-col gap-1">
            <p>OpenAI-compatible endpoint for this project&apos;s models: <code>{baseURL || "set BYRGI_GATEWAY_PUBLIC_URL"}</code></p>
            {!gateway.healthy && <p className="text-sm text-danger">unreachable: {gateway.error}</p>}
            <p className="text-xs text-fg-muted">Use model names like <code>{slug}/&lt;service&gt;</code>. Keys below only work for this project.</p>
          </div>
        ) : (
          <Notice className="mb-0">The gateway is not configured on the server, so API keys cannot be created.</Notice>
        )}
      </Card>

      {canKeys && (
        <Card title="Create an API key" description="A key can call every model in this project through the gateway, and nothing in other projects. Leave a limit empty for no limit.">
          <ApiKeyForm project={slug} disabled={gateway.configured ? undefined : "Configure the LiteLLM gateway first (BYRGI_GATEWAY_URL and BYRGI_GATEWAY_MASTER_KEY)."} />
        </Card>
      )}

      <Card title="API keys" flush>
        <Table>
          <THead><tr><Th>Name</Th><Th>Key</Th><Th>Limits</Th><Th num>Requests</Th><Th num>Tokens</Th><Th>Last used</Th><Th>State</Th><Th /></tr></THead>
          <tbody>
            {keys.map((k) => {
              const expired = k.expires_at && new Date(k.expires_at) < new Date();
              const state = k.revoked_at ? "revoked" : expired ? "expired" : "active";
              return (
                <Tr key={k.id}>
                  <Td className="font-medium">{k.name}</Td>
                  <Td><code>{k.prefix}…</code></Td>
                  <Td muted>{limits(k)}</Td>
                  <Td num>{num(k.requests)}</Td>
                  <Td num>{num(k.total_tokens)}</Td>
                  <Td muted nowrap>{ago(k.last_used_at)}</Td>
                  <Td><Badge status={state} />{k.expires_at && !k.revoked_at && <Sub>until {new Date(k.expires_at).toLocaleDateString()}</Sub>}</Td>
                  <Td>
                    {canKeys && !k.revoked_at && (
                      <form action={revokeApiKey}>
                        <Hidden name="project" value={slug} />
                        <Hidden name="id" value={k.id} />
                        <Button variant="danger" size="sm">Revoke</Button>
                      </form>
                    )}
                  </Td>
                </Tr>
              );
            })}
            {keys.length === 0 && <EmptyRow cols={8}>No API keys yet.</EmptyRow>}
          </tbody>
        </Table>
      </Card>

      <Card title="Secrets (production)" flush>
        {canSecrets && <div className="px-5 pb-5"><SecretForm project={slug} /></div>}
        <Table>
          <THead><tr><Th>Name</Th><Th>Updated</Th></tr></THead>
          <tbody>
            {secrets.map((s) => <Tr key={s.name}><Td><code>{s.name}</code></Td><Td muted>{ago(s.updated_at)}</Td></Tr>)}
            {secrets.length === 0 && <EmptyRow cols={2}>No secrets yet.</EmptyRow>}
          </tbody>
        </Table>
      </Card>
    </>
  );
}
