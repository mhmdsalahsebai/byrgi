"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity, Bot, Boxes, Check, ChevronsUpDown, FolderKanban, KeyRound, LayoutGrid, MessagesSquare, Plus, Server, Settings,
  SlidersHorizontal, Users, Wrench, type LucideIcon,
} from "lucide-react";
import { cn } from "@/components/ui";

const ICONS = {
  overview: LayoutGrid, projects: FolderKanban, services: Boxes, models: Bot, playground: MessagesSquare, tools: Wrench,
  usage: Activity, servers: Server, account: Settings, users: Users, keys: KeyRound, settings: SlidersHorizontal,
} satisfies Record<string, LucideIcon>;

type Icon = keyof typeof ICONS;
export type NavItem = {
  href: string;
  label: string;
  icon: Icon;
  /** Path prefixes that also mark the item active. */
  match?: string[];
  exact?: boolean;
};
export type NavGroup = { title: string; items: NavItem[] };
export type NavProject = { slug: string; name: string; environments: string[] };

/** Project from the URL (/projects/<slug>/...), or null on workspace pages. */
function projectFromPath(path: string): string | null {
  const m = path.match(/^\/projects\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function isActive(path: string, it: NavItem) {
  const base = it.href.split("?")[0];
  if (it.exact) return path === base;
  return [base, ...(it.match ?? [])].some((h) => (h === "/" ? path === "/" : path === h || path.startsWith(h + "/")));
}

function projectItems(slug: string, env: string, canChat: boolean): NavItem[] {
  const base = `/projects/${encodeURIComponent(slug)}`;
  const q = env && env !== "production" ? `?env=${encodeURIComponent(env)}` : "";
  return [
    { href: base + q, label: "Overview", icon: "overview", exact: true },
    { href: `${base}/services${q}`, label: "Services", icon: "services", match: ["/services"] },
    { href: `${base}/models${q}`, label: "Models", icon: "models" },
    { href: `${base}/keys${q}`, label: "API keys", icon: "keys" },
    ...(canChat ? [{ href: `${base}/playground${q}`, label: "Playground", icon: "playground" as Icon }] : []),
    { href: `/mcp?project=${encodeURIComponent(slug)}${env && env !== "production" ? `&env=${encodeURIComponent(env)}` : ""}`, label: "Tools", icon: "tools", match: ["/mcp"] },
    { href: `${base}/usage${q}`, label: "Usage", icon: "usage" },
    { href: `${base}/settings${q}`, label: "Environments & secrets", icon: "settings" },
  ];
}

function setCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`;
}

function Group({ title, items, path, onNavigate }: { title: string; items: NavItem[]; path: string; onNavigate?: () => void }) {
  return (
    <div>
      <div className="mb-1.5 px-2.5 text-xs font-medium tracking-wider text-fg-subtle uppercase">{title}</div>
      <ul className="flex flex-col gap-0.5">
        {items.map((it) => {
          const Icon = ICONS[it.icon];
          const on = isActive(path, it);
          return (
            <li key={it.label}>
              <Link href={it.href} onClick={onNavigate} aria-current={on ? "page" : undefined}
                className={cn("flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm text-fg-muted hover:bg-subtle hover:text-fg hover:no-underline",
                  on && "bg-primary-soft font-medium text-primary hover:bg-primary-soft hover:text-primary")}>
                <Icon className="size-4 shrink-0" aria-hidden />
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Dropdown that switches project, keeping the current sub-page. */
function ProjectSwitcher({ projects, current, path, canCreate, onNavigate }: {
  projects: NavProject[]; current?: NavProject; path: string; canCreate: boolean; onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const sub = projectFromPath(path) ? path.replace(/^\/projects\/[^/]+/, "") : "";
  const close = () => { setOpen(false); onNavigate?.(); };
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu"
        className="flex w-full items-center gap-2.5 rounded-md border border-border bg-surface px-2.5 py-2 text-left hover:bg-subtle">
        <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary-soft text-xs font-semibold text-primary uppercase">
          {(current?.name || current?.slug || "?").slice(0, 2)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-fg-subtle">Project</span>
          <span className="block truncate text-sm font-medium text-fg">{current ? current.name : "Choose a project"}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-fg-subtle" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute inset-x-0 z-40 mt-1.5 max-h-80 overflow-y-auto rounded-lg border border-border bg-surface p-1.5 shadow-pop">
          {projects.map((p) => (
            <Link key={p.slug} role="menuitem" href={`/projects/${encodeURIComponent(p.slug)}${sub}`} onClick={close}
              className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-fg hover:bg-subtle hover:no-underline">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{p.name}</span>
                <span className="block truncate text-xs text-fg-subtle">{p.slug} · {p.environments.length} env</span>
              </span>
              {p.slug === current?.slug && <Check className="size-4 text-primary" aria-hidden />}
            </Link>
          ))}
          {projects.length === 0 && <div className="px-2.5 py-2 text-sm text-fg-muted">No projects yet.</div>}
          <div className="my-1 border-t border-border" />
          <Link role="menuitem" href="/projects" onClick={close}
            className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-fg-muted hover:bg-subtle hover:text-fg hover:no-underline">
            {canCreate ? <Plus className="size-4" aria-hidden /> : <FolderKanban className="size-4" aria-hidden />}
            {canCreate ? "New project" : "All projects"}
          </Link>
        </div>
      )}
    </div>
  );
}

function EnvSwitcher({ project, env, onProjectPage }: { project: NavProject; env: string; onProjectPage: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  return (
    <label className="flex items-center gap-2 px-1 text-xs text-fg-subtle">
      <span className="shrink-0">Environment</span>
      <select value={env} aria-label="Environment"
        className="h-7 min-w-0 flex-1 rounded-md border border-border-strong bg-surface px-2 text-sm text-fg focus:border-primary focus:outline-none focus:ring-3 focus:ring-ring"
        onChange={(e) => {
          const next = e.target.value;
          const q = new URLSearchParams(params.toString());
          if (next === "production") q.delete("env"); else q.set("env", next);
          const target = onProjectPage || path.startsWith("/mcp") ? path : `/projects/${encodeURIComponent(project.slug)}`;
          router.push(q.size ? `${target}?${q}` : target);
        }}>
        {project.environments.map((e) => <option key={e} value={e}>{e}</option>)}
      </select>
    </label>
  );
}

export function SidebarNav({ groups, projects, lastProject, canChat, canCreate, onNavigate }: {
  groups: NavGroup[]; projects: NavProject[]; lastProject?: string; canChat: boolean; canCreate: boolean; onNavigate?: () => void;
}) {
  const path = usePathname();
  const params = useSearchParams();
  const fromPath = projectFromPath(path);
  const fromQuery = path.startsWith("/mcp") ? params.get("project") : null;
  const slug = fromPath ?? fromQuery ?? lastProject;
  const current = projects.find((p) => p.slug === slug) ?? (fromPath ? undefined : projects[0]);

  // Remember the project so workspace pages keep showing it.
  useEffect(() => {
    if (current && (fromPath || fromQuery)) setCookie("byrgi_project", current.slug);
  }, [current, fromPath, fromQuery]);

  const envParam = params.get("env") ?? "";
  const env = current?.environments.includes(envParam) ? envParam
    : current?.environments.includes("production") ? "production" : current?.environments[0] ?? "";

  return (
    <nav className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <ProjectSwitcher projects={projects} current={current} path={path} canCreate={canCreate} onNavigate={onNavigate} />
        {current && current.environments.length > 0 && <EnvSwitcher project={current} env={env} onProjectPage={!!fromPath} />}
      </div>
      {current && <Group title={current.name} items={projectItems(current.slug, env, canChat)} path={path} onNavigate={onNavigate} />}
      {groups.map((g) => <Group key={g.title} title={g.title} items={g.items} path={path} onNavigate={onNavigate} />)}
    </nav>
  );
}
