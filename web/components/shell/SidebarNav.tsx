"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  CaretUpDown, ChatsCircle, Check, Cube, FolderSimple, Gear, HardDrives, Key, MagnifyingGlass, Plus, Pulse, Robot, RocketLaunch, Sliders, SquaresFour,
  Users, Wrench, type Icon as PhIcon,
} from "@phosphor-icons/react";
import { cn } from "@/components/ui";

const ICONS = {
  overview: SquaresFour, projects: FolderSimple, services: Cube, models: Robot, playground: ChatsCircle, tools: Wrench,
  usage: Pulse, deploy: RocketLaunch, servers: HardDrives, account: Gear, users: Users, keys: Key, settings: Sliders,
} satisfies Record<string, PhIcon>;

type Icon = keyof typeof ICONS;
export type NavItem = {
  href: string;
  label: string;
  icon: Icon;
  /** Path prefixes that also mark the item active. */
  match?: string[];
  /** Path prefixes that never mark the item active (a more specific item owns them). */
  exclude?: string[];
  exact?: boolean;
};
export type NavGroup = { title: string; items: NavItem[] };
export type NavProject = { slug: string; name: string; environments: string[]; isDefault?: boolean };

/** Project from the URL (/projects/<slug>/...), or null on workspace pages. */
export function projectFromPath(path: string): string | null {
  const m = path.match(/^\/projects\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

function isActive(path: string, it: NavItem) {
  const base = it.href.split("?")[0];
  if (it.exclude?.some((h) => path === h || path.startsWith(h + "/"))) return false;
  if (it.exact) return path === base;
  return [base, ...(it.match ?? [])].some((h) => (h === "/" ? path === "/" : path === h || path.startsWith(h + "/")));
}

function projectItems(slug: string, env: string, canChat: boolean, canDeploy: boolean): NavItem[] {
  const base = `/projects/${encodeURIComponent(slug)}`;
  const q = env && env !== "production" ? `?env=${encodeURIComponent(env)}` : "";
  const deploy = `/services/new?${new URLSearchParams({ kind: "quick", project: slug, ...(env ? { env } : {}) })}`;
  return [
    { href: base + q, label: "Overview", icon: "overview", exact: true },
    ...(canDeploy ? [{ href: deploy, label: "One-click deploy", icon: "deploy" as Icon, exact: true }] : []),
    { href: `${base}/services${q}`, label: "Services", icon: "services", match: ["/services"], exclude: canDeploy ? ["/services/new"] : undefined },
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

/** Dot color per environment, so the active one is recognisable at a glance. */
export function envDot(env: string) {
  if (env === "production" || env === "prod") return "bg-success";
  if (env === "staging" || env === "stage") return "bg-warning";
  return "bg-info";
}

function initials(name: string) {
  return name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
}

function Group({ title, items, path, onNavigate }: { title: string; items: NavItem[]; path: string; onNavigate?: () => void }) {
  return (
    <div>
      <div className="mb-2 px-3 text-xs font-medium tracking-widest text-fg-subtle uppercase">{title}</div>
      <ul className="flex flex-col gap-px">
        {items.map((it) => {
          const Icon = ICONS[it.icon];
          const on = isActive(path, it);
          return (
            <li key={it.label}>
              <Link href={it.href} onClick={onNavigate} aria-current={on ? "page" : undefined}
                className={cn("group flex h-9 items-center gap-3 rounded-md px-3 text-sm font-normal text-fg-muted transition-colors duration-200 hover:bg-subtle hover:text-fg hover:no-underline",
                  on && "bg-subtle font-medium text-fg")}>
                <Icon className={cn("size-4.5 shrink-0", on ? "text-accent" : "text-fg-subtle group-hover:text-fg")} weight={on ? "fill" : "regular"} aria-hidden />
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Compact project picker beside the logo: opens a searchable project menu. Environments live in the top bar (EnvSelect). */
export function ProjectSwitcher({ projects, lastProject, canCreate, onNavigate }: {
  projects: NavProject[]; lastProject?: string; canCreate: boolean; onNavigate?: () => void;
}) {
  const { path, current } = useProjectContext(projects, lastProject);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);
  useEffect(() => { if (!open) setQuery(""); }, [open]);

  const sub = projectFromPath(path) ? path.replace(/^\/projects\/[^/]+/, "") : "";
  const close = () => { setOpen(false); onNavigate?.(); };
  const q = query.trim().toLowerCase();
  const shown = q ? projects.filter((p) => p.name.toLowerCase().includes(q) || p.slug.includes(q)) : projects;

  return (
    <div ref={ref} className="relative min-w-0">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu"
        aria-label={current ? `Project: ${current.name}` : "Choose a project"} title={current?.name}
        className="flex h-8 max-w-28 items-center gap-1.5 rounded-full border border-border-strong py-1 pr-2 pl-1 text-left transition-colors hover:bg-subtle">
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft font-display text-xs font-medium text-accent-text">
          {current ? initials(current.name || current.slug) : <FolderSimple className="size-3" aria-hidden />}
        </span>
        <span className="min-w-0 truncate text-xs font-medium text-fg">{current ? current.name : "Project"}</span>
        <CaretUpDown className="size-3.5 shrink-0 text-fg-subtle" aria-hidden />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-full z-40 mt-2 w-60 overflow-hidden rounded-card border border-border bg-surface shadow-pop">
          {projects.length > 5 && (
            <div className="flex items-center gap-2 border-b border-border px-3">
              <MagnifyingGlass className="size-4 shrink-0 text-fg-subtle" aria-hidden />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a project…" aria-label="Find a project"
                className="h-10 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-fg-subtle" />
            </div>
          )}
          <div className="max-h-72 overflow-y-auto p-1.5">
            {shown.map((p) => {
              const on = p.slug === current?.slug;
              return (
                <Link key={p.slug} role="menuitem" href={`/projects/${encodeURIComponent(p.slug)}${sub}`} onClick={close}
                  className={cn("flex items-center gap-3 rounded-md px-2 py-1.5 text-sm text-fg hover:bg-subtle hover:text-fg hover:no-underline", on && "bg-subtle")}>
                  <span className={cn("grid size-7 shrink-0 place-items-center rounded-full font-display text-xs font-medium",
                    on ? "bg-accent text-accent-fg" : "bg-subtle text-fg-muted")}>{initials(p.name || p.slug)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block truncate text-xs font-normal text-fg-subtle">{p.environments.length} environment{p.environments.length === 1 ? "" : "s"}{p.isDefault && " · default"}</span>
                  </span>
                  {on && <Check className="size-4 shrink-0 text-accent" aria-hidden />}
                </Link>
              );
            })}
            {shown.length === 0 && <div className="px-2 py-3 text-sm text-fg-muted">{projects.length ? "No match." : "No projects yet."}</div>}
          </div>
          <div className="border-t border-border p-1.5">
            <Link role="menuitem" href="/projects" onClick={close}
              className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm font-medium text-fg-muted hover:bg-subtle hover:text-fg hover:no-underline">
              <span className="grid size-7 place-items-center rounded-full border border-dashed border-line-dash">
                {canCreate ? <Plus className="size-4" weight="bold" aria-hidden /> : <FolderSimple className="size-4" aria-hidden />}
              </span>
              {canCreate ? "New project" : "All projects"}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

/** The project and environment the user is working in, from the URL (or the remembered project). */
export function useProjectContext(projects: NavProject[], lastProject?: string) {
  const path = usePathname();
  const params = useSearchParams();
  const fromPath = projectFromPath(path);
  const fromQuery = path.startsWith("/mcp") ? params.get("project") : null;
  const slug = fromPath ?? fromQuery ?? lastProject;
  const current = projects.find((p) => p.slug === slug) ?? (fromPath ? undefined : projects[0]);
  const envParam = params.get("env") ?? "";
  const env = current?.environments.includes(envParam) ? envParam
    : current?.environments.includes("production") ? "production" : current?.environments[0] ?? "";
  return { path, params, current, env, fromPath, fromQuery };
}

export function SidebarNav({ groups, projects, lastProject, canChat, canDeploy, onNavigate }: {
  groups: NavGroup[]; projects: NavProject[]; lastProject?: string; canChat: boolean; canCreate: boolean; canDeploy: boolean; onNavigate?: () => void;
}) {
  const { path, current, env, fromPath, fromQuery } = useProjectContext(projects, lastProject);

  // Remember the project so workspace pages keep showing it.
  useEffect(() => {
    if (current && (fromPath || fromQuery)) setCookie("byrgi_project", current.slug);
  }, [current, fromPath, fromQuery]);

  return (
    <nav className="flex flex-col gap-6">
      {current && <Group title="Project" items={projectItems(current.slug, env, canChat, canDeploy)} path={path} onNavigate={onNavigate} />}
      {groups.map((g) => <Group key={g.title} title={g.title} items={g.items} path={path} onNavigate={onNavigate} />)}
    </nav>
  );
}
