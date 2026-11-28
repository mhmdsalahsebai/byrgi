import "server-only";
import { gib, type Project, type Server } from "@/lib/api";
import { misfit, TEMPLATES, type Template } from "@/lib/templates";
import type { FitOpt } from "@/components/QuickStart";

export function serverLabel(s: Server) {
  const gpus = s.capabilities.gpus ?? [];
  const desc = gpus.length ? `${gpus.length}× ${gpus[0].name} (${gib(gpus[0].memory_total_bytes)})` : "no GPU";
  return `${s.name} · ${desc}${s.status === "offline" ? " · offline" : ""}`;
}

/**
 * Everything the one-click template cards need: project/environment options,
 * per template the servers that can run it (best fit first) and the links to
 * the full deploy form. Shared by the Deploy page and the project overview.
 */
export function quickStartProps(projects: Project[], servers: Server[], ctx: { project?: string; env?: string }, templates: Template[] = TEMPLATES) {
  const usable = servers.filter((s) => s.status !== "pending");
  const q = { ...(ctx.project ? { project: ctx.project } : {}), ...(ctx.env ? { env: ctx.env } : {}) };
  const fitFor = (t: Template): FitOpt[] => usable
    .map((s) => ({ value: s.id, label: serverLabel(s), misfit: misfit(t, s), online: s.status === "online" }))
    .sort((a, b) => Number(!!a.misfit) - Number(!!b.misfit) || Number(b.online) - Number(a.online))
    .map(({ online: _, ...o }) => o);
  return {
    templates,
    projects: projects.flatMap((p) => p.environments.map((e) => ({ value: `${p.slug}/${e}`, label: `${p.name} / ${e}` }))),
    selected: ctx.project ? `${ctx.project}/${ctx.env || "production"}` : undefined,
    servers: Object.fromEntries(templates.map((t) => [t.id, fitFor(t)])),
    customize: Object.fromEntries(templates.map((t) => [t.id, `/services/new?${new URLSearchParams({ kind: t.kind, template: t.id, ...q })}`])),
  };
}

/**
 * Templates to suggest on the overview: ones a connected server can run,
 * a few from each group so the pick is varied, ungated first.
 */
export function suggestedTemplates(servers: Server[], limit = 6): Template[] {
  const usable = servers.filter((s) => s.status !== "pending");
  const fits = TEMPLATES.filter((t) => usable.some((s) => !misfit(t, s)))
    .sort((a, b) => Number(!!a.gated) - Number(!!b.gated));
  const picked: Template[] = [];
  // Round-robin over the groups, keeping the catalog's order inside each.
  const groups = [...new Set(fits.map((t) => t.group))].map((g) => fits.filter((t) => t.group === g));
  for (let i = 0; picked.length < limit && groups.some((g) => g.length > i); i++) {
    for (const g of groups) if (g[i] && picked.length < limit) picked.push(g[i]);
  }
  return picked;
}
