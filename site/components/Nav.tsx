import Link from "next/link";
import { Brand } from "./Brand";
import { ThemeToggle } from "./ThemeToggle";
import { Search } from "./docs/Search";
import { site } from "@/lib/site";

const links = [
  { href: "/#product", label: "Product" },
  { href: "/#models", label: "Models" },
  { href: "/#how", label: "How it works" },
  { href: "/docs", label: "Docs" },
  { href: site.github, label: "GitHub" },
];

export function Nav({ wide = false }: { wide?: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-transparent bg-bg/80 backdrop-blur-md supports-[backdrop-filter]:bg-bg/70">
      <div className={`mx-auto flex h-16 items-center justify-between gap-6 px-4 sm:px-6 ${wide ? "max-w-[1400px]" : "max-w-6xl"}`}>
        <Brand />
        <nav className="hidden items-center gap-7 text-[13.5px] text-fg md:flex">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="text-muted transition hover:text-fg">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-1.5">
          <div className={wide ? "lg:hidden" : undefined}>
            <Search compact hotkey />
          </div>
          <ThemeToggle />
          <Link href={site.dashboard} className="hidden px-3 py-2 text-[13.5px] text-fg sm:block">
            Sign in
          </Link>
          <Link
            href="/docs/quickstart"
            className="rounded-pill bg-ink px-4 py-2.5 text-[13.5px] font-medium text-ink-fg shadow-soft transition hover:opacity-85"
          >
            Get started
          </Link>
        </div>
      </div>
    </header>
  );
}
