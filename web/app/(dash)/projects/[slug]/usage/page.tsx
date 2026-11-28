import { api, type Usage } from "@/lib/api";
import { PageHeader, Tabs } from "@/components/ui";
import { PERIODS, UsageView } from "@/components/UsageView";
import { loadProject } from "@/lib/project";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ env?: string; days?: string }> };

export default async function ProjectUsage({ params, searchParams }: Props) {
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const ctx = await loadProject(slug, sp.env);
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 30;
  const usage = await api<Usage>(`/api/v1/usage?days=${days}&project=${encodeURIComponent(slug)}`);
  const href = (d: number) => `${ctx.base}/usage?days=${d}${ctx.envQuery.replace("?", "&")}`;
  return (
    <>
      <PageHeader title="Usage" description={`Requests and tokens through the gateway with ${ctx.project.name}'s API keys, all environments. Copied from LiteLLM about once a minute.`} />
      <div className="mb-5">
        <Tabs items={PERIODS.map((d) => ({ href: href(d), label: d === 1 ? "24h" : `${d} days`, active: d === days }))} />
      </div>
      <UsageView usage={usage} days={days} project={slug} />
    </>
  );
}
