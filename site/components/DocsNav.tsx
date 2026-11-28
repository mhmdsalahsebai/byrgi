"use client";

import { ArrowLeft, ArrowRight, List, X } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { docsFlat, docsNav } from "@/lib/docs";
import { Search } from "./docs/Search";

function NavList({ onPick }: { onPick?: () => void }) {
  const path = usePathname();
  return (
    <nav className="space-y-8 text-[14px]">
      {docsNav.map((s) => (
        <div key={s.section}>
          <h4 className="mb-2 px-3 text-[12px] font-medium uppercase tracking-[0.12em] text-faint">{s.section}</h4>
          <ul className="space-y-0.5">
            {s.items.map((i) => {
              const active = path === i.href;
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    onClick={onPick}
                    aria-current={active ? "page" : undefined}
                    className={`block rounded-lg px-3 py-1.5 transition ${
                      active ? "bg-subtle font-medium text-fg" : "text-muted hover:text-fg"
                    }`}
                  >
                    {i.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function DocsSidebar() {
  return (
    <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-60 shrink-0 overflow-y-auto py-10 pr-4 lg:block">
      <div className="mb-8">
        <Search />
      </div>
      <NavList />
    </aside>
  );
}

export function DocsMobileNav() {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const current = docsFlat.find((d) => d.href === path)?.title ?? "Docs";
  return (
    <div className="sticky top-16 z-30 -mx-4 border-b border-border bg-bg/90 px-4 backdrop-blur-md sm:-mx-6 sm:px-6 lg:hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 py-3 text-[14px] text-fg"
      >
        {open ? <X className="size-4" /> : <List className="size-4" />} {current}
      </button>
      {open && (
        <div className="max-h-[70dvh] overflow-y-auto pb-6">
          <NavList onPick={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

export function DocsPager() {
  const path = usePathname();
  const i = docsFlat.findIndex((d) => d.href === path);
  if (i < 0) return null;
  const prev = docsFlat[i - 1];
  const next = docsFlat[i + 1];
  const card = "group flex flex-1 flex-col gap-1 rounded-card border border-border p-4 transition hover:border-border-strong";
  return (
    <div className="mt-16 flex flex-col gap-3 sm:flex-row">
      {prev ? (
        <Link href={prev.href} className={card}>
          <span className="flex items-center gap-1 text-[12px] text-faint"><ArrowLeft className="size-3" /> Previous</span>
          <span className="text-[14.5px] font-medium text-fg">{prev.title}</span>
        </Link>
      ) : <span className="flex-1" />}
      {next ? (
        <Link href={next.href} className={`${card} text-right`}>
          <span className="flex items-center justify-end gap-1 text-[12px] text-faint">Next <ArrowRight className="size-3" /></span>
          <span className="text-[14.5px] font-medium text-fg">{next.title}</span>
        </Link>
      ) : <span className="flex-1" />}
    </div>
  );
}
