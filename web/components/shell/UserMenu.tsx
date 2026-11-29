"use client";

import Link from "next/link";
import { BookOpen, CaretUpDown, Gear, GithubLogo, SignOut } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Avatar, Badge } from "@/components/ui";
import { links } from "@/lib/links";

export function UserMenu({ name, email, role, impersonating }: { name: string; email: string; role: string; impersonating: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  async function signOut() {
    if (impersonating) await authClient.admin.stopImpersonating();
    else await authClient.signOut();
    window.location.href = impersonating ? "/users" : "/login";
  }
  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu"
        className="flex w-full items-center gap-3 rounded-md p-2 text-left transition-colors hover:bg-subtle">
        <Avatar name={name || email} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-fg">{name || email}</span>
          <span className="block truncate text-xs text-fg-subtle">{email}</span>
        </span>
        <CaretUpDown className="size-4 shrink-0 text-fg-subtle" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="absolute inset-x-0 bottom-full z-40 mb-2 rounded-card border border-border bg-surface p-1.5 shadow-pop">
          <div className="flex items-center justify-between gap-2 px-2.5 py-2">
            <span className="text-xs font-medium text-fg-subtle">Signed in as</span>
            <Badge status={role} />
          </div>
          <div className="my-1 border-t border-border" />
          <Link href="/account" role="menuitem" onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-fg hover:bg-subtle hover:text-fg hover:no-underline">
            <Gear className="size-4 text-fg-muted" aria-hidden /> Account settings
          </Link>
          <a href={links.docs} target="_blank" rel="noreferrer" role="menuitem" onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-fg hover:bg-subtle hover:text-fg hover:no-underline">
            <BookOpen className="size-4 text-fg-muted" aria-hidden /> Documentation
          </a>
          <a href={links.github} target="_blank" rel="noreferrer" role="menuitem" onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-fg hover:bg-subtle hover:text-fg hover:no-underline">
            <GithubLogo className="size-4 text-fg-muted" aria-hidden /> GitHub
          </a>
          <div className="my-1 border-t border-border" />
          <button type="button" role="menuitem" onClick={signOut}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-danger hover:bg-danger-soft">
            <SignOut className="size-4" aria-hidden /> {impersonating ? "Stop impersonating" : "Sign out"}
          </button>
        </div>
      )}
    </div>
  );
}
