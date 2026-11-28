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
