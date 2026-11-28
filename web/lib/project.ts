import "server-only";

import { notFound } from "next/navigation";
import { api, type Environment, type Project } from "@/lib/api";

export type ProjectContext = {
  project: Project;
  envs: Environment[];
  /** The selected environment (?env=, else production, else the first). */
  env: string;
  /** Query string that keeps the environment on links ("" for the default). */
  envQuery: string;
  /** Base path of the project's pages. */
  base: string;
};

/** Loads a project page's project and environment, or 404s. */
export async function loadProject(slug: string, envParam?: string): Promise<ProjectContext> {
  const projects = await api<Project[]>("/api/v1/projects");
  const project = projects.find((p) => p.slug === slug);
  if (!project) notFound();
  const envs = await api<Environment[]>(`/api/v1/projects/${encodeURIComponent(slug)}/environments`);
  const fallback = envs.find((e) => e.name === "production")?.name ?? envs[0]?.name ?? "production";
  const env = envs.some((e) => e.name === envParam) ? envParam! : fallback;
  return {
    project, envs, env,
    envQuery: env === fallback ? "" : `?env=${encodeURIComponent(env)}`,
    base: `/projects/${encodeURIComponent(slug)}`,
  };
}

/**
 * The project the dashboard opens when the URL names none: on "/" the user's
 * default project wins (it is the one they asked to land in); elsewhere the
 * last project used keeps continuity, then the default, then the first.
 */
export function selectedProject(projects: Project[], opts: { last?: string; preferred?: string | null; landing?: boolean }): Project | undefined {
  const find = (slug?: string | null) => (slug ? projects.find((p) => p.slug === slug) : undefined);
  return (opts.landing ? find(opts.preferred) ?? find(opts.last) : find(opts.last) ?? find(opts.preferred)) ?? projects[0];
}
