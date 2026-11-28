"use client";

import { ChatsCircle } from "@phosphor-icons/react";
import { IconLink } from "./IconButton";
import { useProjectContext, type NavProject } from "./SidebarNav";

/** Top-bar shortcut to the playground of the current project and environment. */
export function PlaygroundLink({ projects, lastProject }: { projects: NavProject[]; lastProject?: string }) {
  const { current, env } = useProjectContext(projects, lastProject);
  const href = current
    ? `/projects/${encodeURIComponent(current.slug)}/playground${env && env !== "production" ? `?env=${encodeURIComponent(env)}` : ""}`
    : "/playground";
  return <IconLink href={href} label="Playground"><ChatsCircle className="size-5" aria-hidden /></IconLink>;
}
