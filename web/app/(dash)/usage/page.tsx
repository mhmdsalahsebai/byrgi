import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { api, type Project, type Usage } from "@/lib/api";
import { PageHeader, Tabs } from "@/components/ui";
import { PERIODS, UsageView } from "@/components/UsageView";
import { requireSession } from "@/lib/authz";
import { selectedProject } from "@/lib/project";

export const dynamic = "force-dynamic";

// Usage belongs to a project: "/usage" opens the selected project's usage
// page (last used, else the default). Only a workspace without projects
// stays here.
export default async function UsagePage({ searchParams }: { searchParams: Promise<{ project?: string; days?: string }> }) {
  const [sp, { user }, projects, jar] = await Promise.all([searchParams, requireSession(), api<Project[]>("/api/v1/projects"), cookies()]);
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 30;
  const p = projects.find((x) => x.slug === sp.project) ?? selectedProject(projects, { last: jar.get("byrgi_project")?.value, preferred: user.defaultProject });
  if (p) redirect(`/projects/${encodeURIComponent(p.slug)}/usage${sp.days ? `?days=${days}` : ""}`);
  const usage = await api<Usage>(`/api/v1/usage?days=${days}`);
  return (
    <>
      <PageHeader title="Usage" description="Requests and tokens through the gateway, copied from LiteLLM's spend logs about once a minute. Create a project to see its usage." />
      <div className="mb-5">
        <Tabs items={PERIODS.map((d) => ({ href: `/usage?days=${d}`, label: d === 1 ? "24h" : `${d} days`, active: d === days }))} />
      </div>
      <UsageView usage={usage} days={days} />
    </>
  );
}
