"use client";

import { Menu, X } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { SidebarNav } from "./SidebarNav";

export function MobileNav({ nav, footer }: { nav: Omit<ComponentProps<typeof SidebarNav>, "onNavigate">; footer: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="lg:hidden">
      <button type="button" onClick={() => setOpen(true)} aria-label="Open navigation"
        className="inline-flex size-9 items-center justify-center rounded-md text-fg-muted hover:bg-subtle hover:text-fg">
        <Menu className="size-5" aria-hidden />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex">
          <button type="button" aria-label="Close navigation" className="absolute inset-0 bg-ink/30 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="relative flex w-72 max-w-full flex-col gap-6 overflow-y-auto border-r border-border bg-shell p-4">
            <button type="button" onClick={() => setOpen(false)} aria-label="Close navigation"
              className="inline-flex size-9 items-center justify-center self-end rounded-md text-fg-muted hover:bg-subtle">
              <X className="size-5" aria-hidden />
            </button>
            <SidebarNav {...nav} onNavigate={() => setOpen(false)} />
            <div className="mt-auto">{footer}</div>
          </div>
        </div>
      )}
    </div>
  );
}
