"use client";

import { List, X } from "@phosphor-icons/react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { ProjectSwitcher, SidebarNav } from "./SidebarNav";

export function MobileNav({ nav, footer }: { nav: Omit<ComponentProps<typeof SidebarNav>, "onNavigate">; footer: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:hidden">
      <button type="button" onClick={() => setOpen(true)} aria-label="Open navigation"
        className="inline-flex size-9 items-center justify-center rounded-full text-fg-muted hover:bg-subtle hover:text-fg">
        <List className="size-5" aria-hidden />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex">
          <button type="button" aria-label="Close navigation" className="absolute inset-0 bg-ink/30 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="relative flex w-72 max-w-full flex-col gap-6 overflow-y-auto border-r border-border bg-bg p-4">
            <div className="flex items-center justify-between gap-2">
              <ProjectSwitcher projects={nav.projects} lastProject={nav.lastProject} canCreate={nav.canCreate} onNavigate={() => setOpen(false)} />
              <button type="button" onClick={() => setOpen(false)} aria-label="Close navigation"
                className="inline-flex size-9 items-center justify-center rounded-full text-fg-muted hover:bg-subtle">
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <SidebarNav {...nav} onNavigate={() => setOpen(false)} />
            <div className="mt-auto">{footer}</div>
          </div>
        </div>
      )}
    </div>
  );
}
