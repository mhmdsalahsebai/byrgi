"use client";

import { CaretDown, Check } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/components/ui";
import { envDot, projectFromPath, useProjectContext, type NavProject } from "./SidebarNav";

/** Environment picker for the top bar: switches the current project's environment. */
export function EnvSelect({ projects, lastProject }: { projects: NavProject[]; lastProject?: string }) {
  const { path, params, current, env } = useProjectContext(projects, lastProject);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);

  if (!current || current.environments.length === 0) return null;

  function pick(next: string) {
    setOpen(false);
    if (!current || next === env) return;
    const sp = new URLSearchParams(params.toString());
    if (next === "production") sp.delete("env"); else sp.set("env", next);
    const onProject = !!projectFromPath(path) || path.startsWith("/mcp");
    const target = onProject ? path : `/projects/${encodeURIComponent(current.slug)}`;
    router.push(sp.size ? `${target}?${sp}` : target);
  }

  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="listbox" aria-label={`Environment: ${env}`}
        className="flex h-9 items-center gap-2 rounded-full border border-border-strong px-3 text-sm font-medium text-fg transition-colors hover:bg-subtle">
        <span className={cn("size-2 shrink-0 rounded-full", envDot(env))} />
        {env}
        <CaretDown className="size-3.5 text-fg-subtle" weight="bold" aria-hidden />
      </button>
      {open && (
        <div role="listbox" aria-label="Environment" className="absolute left-0 z-40 mt-1 w-52 rounded-card border border-border bg-surface p-1.5 shadow-pop">
          <div className="px-2 pt-1 pb-1.5 text-xs font-medium text-fg-subtle">Environment</div>
          {current.environments.map((e) => (
            <button key={e} type="button" role="option" aria-selected={e === env} onClick={() => pick(e)}
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm text-fg hover:bg-subtle">
              <span className={cn("size-2 shrink-0 rounded-full", envDot(e))} />
              <span className="flex-1 truncate">{e}</span>
              {e === env && <Check className="size-4 text-fg" weight="bold" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
