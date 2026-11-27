import Link from "next/link";
import { api, num, type ApiKey, type Gateway, type Service, type Usage } from "@/lib/api";
import { ApiKeyForm, SecretForm } from "@/components/Forms";
import ServicesTable from "@/components/ServicesTable";
import { Badge, ago } from "@/components/ui";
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
  const [secrets, services, keys, gateway, usage] = await Promise.all([
    api<{ name: string; updated_at: string }[]>(`/api/v1/projects/${p}/secrets`),
    api<Service[]>(`/api/v1/services?project=${p}`),
    api<ApiKey[]>(`/api/v1/projects/${p}/api-keys`),
    api<Gateway>("/api/v1/gateway"),
    api<Usage>(`/api/v1/usage?project=${p}&days=30`),
  ]);
  const baseURL = gateway.public_url ? `${gateway.public_url.replace(/\/$/, "")}/v1` : "";
  return (
    <>
      <div className="header">
        <div>
          <h1>{slug}</h1>
          <p className="muted">
            {services.length} services · {keys.filter((k) => !k.revoked_at).length} active API keys · {num(usage.totals.requests)} requests and{" "}
            {num(usage.totals.total_tokens)} tokens in 30 days · <Link href={`/usage?project=${p}`}>usage</Link>
          </p>
        </div>
      </div>
      <ServicesTable services={services} />

      <div className="card stack">
        <h2>Gateway</h2>
        {gateway.configured ? (
          <p>
            OpenAI-compatible endpoint for this project&apos;s models: <code>{baseURL || "set BYRGI_GATEWAY_PUBLIC_URL"}</code>{" "}
            {gateway.healthy ? <Badge status="online" /> : <span className="error">unreachable: {gateway.error}</span>}
            <br />
            <span className="hint">Use model names like <code>{slug}/&lt;service&gt;</code>. Keys below only work for this project.</span>
          </p>
        ) : (
          <div className="notice">The gateway is not configured on the server, so API keys cannot be created.</div>
        )}
      </div>

      <ApiKeyForm project={slug} disabled={gateway.configured ? undefined : "Configure the LiteLLM gateway first (BYRGI_GATEWAY_URL and BYRGI_GATEWAY_MASTER_KEY)."} />

      <div className="card table-wrap">
        <h2>API keys</h2>
        <table>
          <thead><tr><th>Name</th><th>Key</th><th>Limits</th><th className="num">Requests</th><th className="num">Tokens</th><th>Last used</th><th>State</th><th /></tr></thead>
          <tbody>
            {keys.map((k) => {
              const expired = k.expires_at && new Date(k.expires_at) < new Date();
              const state = k.revoked_at ? "revoked" : expired ? "expired" : "active";
              return (
                <tr key={k.id}>
                  <td>{k.name}</td>
                  <td><code>{k.prefix}…</code></td>
                  <td className="muted">{limits(k)}</td>
                  <td className="num">{num(k.requests)}</td>
                  <td className="num">{num(k.total_tokens)}</td>
                  <td className="muted">{ago(k.last_used_at)}</td>
                  <td><Badge status={state} />{k.expires_at && !k.revoked_at && <div className="hint">until {new Date(k.expires_at).toLocaleDateString()}</div>}</td>
                  <td>
                    {!k.revoked_at && (
                      <form action={revokeApiKey}>
                        <input type="hidden" name="project" value={slug} />
                        <input type="hidden" name="id" value={k.id} />
                        <button className="danger small">Revoke</button>
                      </form>
                    )}
                  </td>
                </tr>
              );
            })}
            {keys.length === 0 && <tr><td colSpan={8} className="muted">No API keys yet.</td></tr>}
          </tbody>
        </table>
      </div>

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
