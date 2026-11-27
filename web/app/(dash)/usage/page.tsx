import Link from "next/link";
import { api, num, type Project, type Usage, type UsageRow } from "@/lib/api";

export const dynamic = "force-dynamic";

const PERIODS = [1, 7, 30, 90];

function Table({ title, label, rows, name }: { title: string; label: string; rows: UsageRow[]; name: (r: UsageRow) => React.ReactNode }) {
  return (
    <div className="card table-wrap">
      <h2>{title}</h2>
      <table>
        <thead><tr><th>{label}</th><th className="num">Requests</th><th className="num">Errors</th><th className="num">Prompt</th><th className="num">Completion</th><th className="num">Total tokens</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{name(r)}</td>
              <td className="num">{num(r.requests)}</td>
              <td className="num">{r.errors ? num(r.errors) : <span className="muted">0</span>}</td>
              <td className="num">{num(r.prompt_tokens)}</td>
              <td className="num">{num(r.completion_tokens)}</td>
              <td className="num">{num(r.total_tokens)}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">No requests in this period.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

export default async function UsagePage({ searchParams }: { searchParams: Promise<{ project?: string; days?: string }> }) {
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 30;
  const project = sp.project ?? "";
  const [usage, projects] = await Promise.all([
    api<Usage>(`/api/v1/usage?days=${days}&project=${encodeURIComponent(project)}`),
    api<Project[]>("/api/v1/projects"),
  ]);
  const href = (d: number, p: string) => `/usage?days=${d}${p ? `&project=${encodeURIComponent(p)}` : ""}`;

  // Fill missing days so the chart has one bar per day.
  const byDay = new Map(usage.by_day.map((r) => [r.key, r]));
  const series: { day: string; tokens: number; requests: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
    const r = byDay.get(day);
    series.push({ day, tokens: r?.total_tokens ?? 0, requests: r?.requests ?? 0 });
  }
  const peak = Math.max(1, ...series.map((s) => s.tokens));

  return (
    <>
      <div className="header">
        <div>
          <h1>Usage</h1>
          <p className="muted">Requests and tokens through the gateway, copied from LiteLLM&apos;s spend logs about once a minute.</p>
        </div>
      </div>
      <div className="row" style={{ marginBottom: 16, justifyContent: "space-between" }}>
        <div className="tabs" style={{ margin: 0 }}>
          {PERIODS.map((d) => <Link key={d} href={href(d, project)} className={d === days ? "active" : ""}>{d === 1 ? "24h" : `${d} days`}</Link>)}
        </div>
        <div className="tabs" style={{ margin: 0, flexWrap: "wrap" }}>
          <Link href={href(days, "")} className={project === "" ? "active" : ""}>All projects</Link>
          {projects.map((p) => <Link key={p.slug} href={href(days, p.slug)} className={project === p.slug ? "active" : ""}>{p.slug}</Link>)}
        </div>
      </div>
      {!usage.tracking && <div className="notice" style={{ marginBottom: 16 }}>Usage tracking is off: set BYRGI_LITELLM_DATABASE_URL on the server.</div>}

      <div className="stats">
        <div className="stat"><div className="muted">Requests</div><div className="v">{num(usage.totals.requests)}</div></div>
        <div className="stat"><div className="muted">Rejected or failed</div><div className="v">{num(usage.totals.errors)}</div><div className="hint">auth, rate limits, upstream errors</div></div>
        <div className="stat"><div className="muted">Prompt tokens</div><div className="v">{num(usage.totals.prompt_tokens)}</div></div>
        <div className="stat"><div className="muted">Completion tokens</div><div className="v">{num(usage.totals.completion_tokens)}</div></div>
        <div className="stat"><div className="muted">Total tokens</div><div className="v">{num(usage.totals.total_tokens)}</div></div>
      </div>

      {days > 1 && (
        <div className="card">
          <h2>Tokens per day</h2>
          <div className="bars" role="img" aria-label="Tokens per day">
            {series.map((s) => (
              <div key={s.day} style={{ height: `${Math.max(s.tokens ? 2 : 0, (s.tokens / peak) * 100)}%` }}
                title={`${s.day}: ${s.tokens.toLocaleString("en-US")} tokens, ${s.requests.toLocaleString("en-US")} requests`} />
            ))}
          </div>
          <div className="bars-axis"><span>{series[0].day}</span><span>peak {num(peak)} tokens</span><span>{series[series.length - 1].day}</span></div>
        </div>
      )}

      <Table title="By model" label="Model" rows={usage.by_model} name={(r) => <code>{r.key || "unknown"}</code>} />
      <Table title="By API key" label="Key" rows={usage.by_key}
        name={(r) => r.project ? <><Link href={`/projects/${encodeURIComponent(r.project)}`}>{r.project}</Link> / {r.name}</> : <span className="muted">{r.name}</span>} />
    </>
  );
}
