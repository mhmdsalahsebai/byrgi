import { api, type Project, type Usage } from "@/lib/api";
import { PageHeader, Tabs } from "@/components/ui";
import { PERIODS, UsageView } from "@/components/UsageView";

export const dynamic = "force-dynamic";

export default async function UsagePage({ searchParams }: { searchParams: Promise<{ project?: string; days?: string }> }) {
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 30;
  const project = sp.project ?? "";
  const [usage, projects] = await Promise.all([
    api<Usage>(`/api/v1/usage?days=${days}&project=${encodeURIComponent(project)}`),
    api<Project[]>("/api/v1/projects"),
  ]);
  const href = (d: number, p: string) => `/usage?days=${d}${p ? `&project=${encodeURIComponent(p)}` : ""}`;
  return (
    <>
      <PageHeader title="Usage" description="Requests and tokens through the gateway across projects, copied from LiteLLM's spend logs about once a minute." />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Tabs items={PERIODS.map((d) => ({ href: href(d, project), label: d === 1 ? "24h" : `${d} days`, active: d === days }))} />
        <Tabs items={[{ href: href(days, ""), label: "All projects", active: project === "" },
          ...projects.map((p) => ({ href: href(days, p.slug), label: p.slug, active: project === p.slug }))]} />
      </div>
      <UsageView usage={usage} days={days} project={project || undefined} />
    </>
  );
}
