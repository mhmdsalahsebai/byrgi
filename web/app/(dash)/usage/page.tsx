import Link from "next/link";
import { api, num, type Project, type Usage, type UsageRow } from "@/lib/api";
import { BarChart, Card, EmptyRow, Notice, PageHeader, Stat, Stats, Table, Tabs, Td, Th, THead, Tr } from "@/components/ui";

export const dynamic = "force-dynamic";

const PERIODS = [1, 7, 30, 90];

function UsageTable({ title, label, rows, name }: { title: string; label: string; rows: UsageRow[]; name: (r: UsageRow) => React.ReactNode }) {
  return (
    <Card title={title} flush>
      <Table>
        <THead><tr><Th>{label}</Th><Th num>Requests</Th><Th num>Errors</Th><Th num>Prompt</Th><Th num>Completion</Th><Th num>Total tokens</Th></tr></THead>
        <tbody>
          {rows.map((r, i) => (
            <Tr key={i}>
              <Td>{name(r)}</Td>
              <Td num>{num(r.requests)}</Td>
              <Td num>{r.errors ? <span className="text-danger">{num(r.errors)}</span> : <span className="text-fg-subtle">0</span>}</Td>
              <Td num>{num(r.prompt_tokens)}</Td>
              <Td num>{num(r.completion_tokens)}</Td>
              <Td num>{num(r.total_tokens)}</Td>
            </Tr>
          ))}
          {rows.length === 0 && <EmptyRow cols={6}>No requests in this period.</EmptyRow>}
        </tbody>
      </Table>
    </Card>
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
      <PageHeader title="Usage" description="Requests and tokens through the gateway, copied from LiteLLM's spend logs about once a minute." />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs items={PERIODS.map((d) => ({ href: href(d, project), label: d === 1 ? "24h" : `${d} days`, active: d === days }))} />
        <Tabs items={[{ href: href(days, ""), label: "All projects", active: project === "" },
          ...projects.map((p) => ({ href: href(days, p.slug), label: p.slug, active: project === p.slug }))]} />
      </div>
      {!usage.tracking && <Notice>Usage tracking is off: set BYRGI_LITELLM_DATABASE_URL on the server.</Notice>}

      <Stats>
        <Stat label="Requests" value={num(usage.totals.requests)} />
        <Stat label="Rejected or failed" value={num(usage.totals.errors)} hint="auth, rate limits, upstream errors" />
        <Stat label="Prompt tokens" value={num(usage.totals.prompt_tokens)} />
        <Stat label="Completion tokens" value={num(usage.totals.completion_tokens)} />
        <Stat label="Total tokens" value={num(usage.totals.total_tokens)} />
      </Stats>

      {days > 1 && (
        <Card title="Tokens per day">
          <div>
            <BarChart label="Tokens per day" data={series.map((s) => ({
              key: s.day, value: s.tokens,
              title: `${s.day}: ${s.tokens.toLocaleString("en-US")} tokens, ${s.requests.toLocaleString("en-US")} requests`,
            }))} />
            <div className="mt-1 flex justify-between text-xs text-fg-subtle">
              <span>{series[0].day}</span><span>peak {num(peak)} tokens</span><span>{series[series.length - 1].day}</span>
            </div>
          </div>
        </Card>
      )}

      <UsageTable title="By model" label="Model" rows={usage.by_model} name={(r) => <code>{r.key || "unknown"}</code>} />
      <UsageTable title="By API key" label="Key" rows={usage.by_key}
        name={(r) => r.project ? <><Link href={`/projects/${encodeURIComponent(r.project)}`}>{r.project}</Link> / {r.name}</> : <span className="text-fg-muted">{r.name}</span>} />
    </>
  );
}
