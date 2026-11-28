"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity, Bot, Boxes, Check, ChevronsUpDown, FolderKanban, KeyRound, LayoutGrid, MessagesSquare, Plus, Search, Server, Settings,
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

/** Dot color per environment, so the active one is recognisable at a glance. */
function envDot(env: string) {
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
      <div className="mb-1 px-3 text-xs font-semibold text-fg-subtle">{title}</div>
      <ul className="flex flex-col gap-px">
        {items.map((it) => {
          const Icon = ICONS[it.icon];
          const on = isActive(path, it);
          return (
            <li key={it.label}>
              <Link href={it.href} onClick={onNavigate} aria-current={on ? "page" : undefined}
                className={cn("group flex h-9 items-center gap-3 rounded-lg px-3 text-sm font-medium text-fg-muted transition-colors duration-200 hover:bg-subtle hover:text-fg hover:no-underline",
                  on && "bg-primary text-primary-fg hover:bg-primary hover:text-primary-fg")}>
                <Icon className={cn("size-4 shrink-0", on ? "text-primary-fg" : "text-fg-subtle group-hover:text-fg")} strokeWidth={2} aria-hidden />
                {it.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Project + environment context, as one framed card: the project row opens a
 * searchable menu; environments are a segmented control right under it.
 */
function ContextCard({ projects, current, env, path, canCreate, onNavigate }: {
  projects: NavProject[]; current?: NavProject; env: string; path: string; canCreate: boolean; onNavigate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const params = useSearchParams();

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

  function pickEnv(next: string) {
    if (!current || next === env) return;
    const sp = new URLSearchParams(params.toString());
    if (next === "production") sp.delete("env"); else sp.set("env", next);
    const onProject = !!projectFromPath(path) || path.startsWith("/mcp");
    const target = onProject ? path : `/projects/${encodeURIComponent(current.slug)}`;
    router.push(sp.size ? `${target}?${sp}` : target);
    onNavigate?.();
  }

  return (
    <div ref={ref} className="ds-frame relative rounded-card border border-border bg-surface p-2.5 shadow-card">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu"
        className="relative flex w-full items-center gap-3 rounded-md p-1.5 text-left transition-colors hover:bg-subtle">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-ink font-display text-sm font-extrabold text-ink-fg">
          {current ? initials(current.name || current.slug) : <FolderKanban className="size-4" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium text-fg-subtle">Project</span>
          <span className="block truncate text-sm font-bold text-fg">{current ? current.name : "Choose a project"}</span>
        </span>
        <ChevronsUpDown className="size-4 shrink-0 text-fg-subtle" aria-hidden />
      </button>

      {current && current.environments.length > 0 && (
        <div role="radiogroup" aria-label="Environment" className="relative mt-2 flex gap-1 overflow-x-auto rounded-md bg-subtle p-1">
          {current.environments.map((e) => {
            const on = e === env;
            return (
              <button key={e} type="button" role="radio" aria-checked={on} onClick={() => pickEnv(e)} title={e}
                className={cn("flex h-7 flex-auto shrink-0 items-center justify-center gap-1.5 rounded-sm px-2.5 text-xs font-semibold whitespace-nowrap text-fg-muted transition-colors hover:text-fg",
                  on && "bg-surface text-fg shadow-card")}>
                <span className={cn("size-1.5 shrink-0 rounded-full", envDot(e), !on && "opacity-60")} />
                <span>{e}</span>
              </button>
            );
          })}
        </div>
      )}

      {open && (
        <div role="menu" className="absolute inset-x-0 top-full z-40 mt-2 overflow-hidden rounded-card border border-border bg-surface shadow-pop">
          {projects.length > 5 && (
            <div className="flex items-center gap-2 border-b border-border px-3">
              <Search className="size-4 shrink-0 text-fg-subtle" aria-hidden />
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
                  <span className={cn("grid size-7 shrink-0 place-items-center rounded-md font-display text-xs font-extrabold",
                    on ? "bg-primary text-primary-fg" : "bg-subtle text-fg-muted")}>{initials(p.name || p.slug)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{p.name}</span>
                    <span className="block truncate text-xs font-normal text-fg-subtle">{p.environments.length} environment{p.environments.length === 1 ? "" : "s"}</span>
                  </span>
                  {on && <Check className="size-4 shrink-0 text-primary-text" aria-hidden />}
                </Link>
              );
            })}
            {shown.length === 0 && <div className="px-2 py-3 text-sm text-fg-muted">{projects.length ? "No match." : "No projects yet."}</div>}
          </div>
          <div className="border-t border-dashed border-line-dash p-1.5">
            <Link role="menuitem" href="/projects" onClick={close}
              className="flex items-center gap-3 rounded-md px-2 py-1.5 text-sm font-semibold text-fg-muted hover:bg-subtle hover:text-fg hover:no-underline">
              <span className="grid size-7 place-items-center rounded-md border border-dashed border-line-dash">
                {canCreate ? <Plus className="size-4" aria-hidden /> : <FolderKanban className="size-4" aria-hidden />}
              </span>
              {canCreate ? "New project" : "All projects"}
            </Link>
          </div>
        </div>
      )}
    </div>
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
      <ContextCard projects={projects} current={current} env={env} path={path} canCreate={canCreate} onNavigate={onNavigate} />
      {current && <Group title="Project" items={projectItems(current.slug, env, canChat)} path={path} onNavigate={onNavigate} />}
      {groups.map((g) => <Group key={g.title} title={g.title} items={g.items} path={path} onNavigate={onNavigate} />)}
    </nav>
  );
}
