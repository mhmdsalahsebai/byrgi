"use client";

import Link from "next/link";
import { LogOut, Settings } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Avatar, Badge } from "@/components/ui";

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
        className="flex items-center gap-2 rounded-full p-0.5 hover:bg-subtle">
        <Avatar name={name || email} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 w-64 rounded-card border border-border bg-surface p-1.5 shadow-pop">
          <div className="flex items-center gap-3 px-2.5 py-2">
            <Avatar name={name || email} />
            <div className="min-w-0">
              <div className="truncate font-bold">{name}</div>
              <div className="truncate text-xs text-fg-muted">{email}</div>
            </div>
          </div>
          <div className="px-2.5 pb-2"><Badge status={role} /></div>
          <div className="my-1 border-t border-dashed border-line-dash" />
          <Link href="/account" role="menuitem" onClick={() => setOpen(false)}
            className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-fg hover:bg-subtle hover:text-fg hover:no-underline">
            <Settings className="size-4 text-fg-muted" aria-hidden /> Account settings
          </Link>
          <button type="button" role="menuitem" onClick={signOut}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-danger hover:bg-danger-soft">
            <LogOut className="size-4" aria-hidden /> {impersonating ? "Stop impersonating" : "Sign out"}
          </button>
        </div>
      )}
    </div>
  );
}
