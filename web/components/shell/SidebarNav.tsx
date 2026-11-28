"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity, Bot, Boxes, FolderKanban, LayoutGrid, MessagesSquare, Server, Settings, Users, Wrench, type LucideIcon,
} from "lucide-react";
import { cn } from "@/components/ui";

type Item = { href: string; label: string; icon: LucideIcon };
const ICONS: Record<string, LucideIcon> = {
  "/": LayoutGrid, "/projects": FolderKanban, "/services": Boxes, "/models": Bot, "/playground": MessagesSquare,
  "/mcp": Wrench, "/usage": Activity, "/servers": Server, "/account": Settings, "/users": Users,
};

export type NavGroup = { title: string; items: { href: string; label: string }[] };

function active(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(href + "/");
}

export function SidebarNav({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav className="flex flex-col gap-6">
      {groups.map((g) => (
        <div key={g.title}>
          <div className="mb-1.5 px-2.5 text-xs font-medium tracking-wider text-fg-subtle uppercase">{g.title}</div>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((it: Item | { href: string; label: string }) => {
              const Icon = ICONS[it.href] ?? LayoutGrid;
              const on = active(path, it.href);
              return (
                <li key={it.href}>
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
      ))}
    </nav>
  );
}
