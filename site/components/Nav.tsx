import Link from "next/link";
import { Brand } from "./Brand";
import { ThemeToggle } from "./ThemeToggle";
import { Search } from "./docs/Search";
import { GitHubButton, GitHubIconLink } from "./GitHubButton";

const links = [
  { href: "/#product", label: "Product" },
  { href: "/#models", label: "Models" },
  { href: "/models", label: "Templates" },
  { href: "/#how", label: "How it works", wideOnly: true },
  { href: "/docs", label: "Docs" },
];

export function Nav({ wide = false }: { wide?: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-transparent bg-bg/80 backdrop-blur-md supports-[backdrop-filter]:bg-bg/70">
      <div className={`mx-auto flex h-16 items-center justify-between gap-6 px-4 sm:px-6 ${wide ? "max-w-[1400px]" : "max-w-6xl"}`}>
        <Brand />
        <nav className="hidden items-center gap-5 whitespace-nowrap text-[13.5px] text-fg md:flex lg:gap-7">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className={`text-muted transition hover:text-fg ${"wideOnly" in l ? "hidden lg:inline" : ""}`}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-1.5">
          <div className={wide ? "lg:hidden" : undefined}>
            <Search compact hotkey />
          </div>
          <ThemeToggle />
          <span className="mx-1 hidden lg:block">
            <GitHubButton />
          </span>
          <span className="lg:hidden">
            <GitHubIconLink />
          </span>
          <Link
            href="/docs/quickstart"
            className="whitespace-nowrap rounded-pill bg-ink px-4 py-2.5 text-[13.5px] font-medium text-ink-fg shadow-soft transition hover:opacity-85"
          >
            Get started
          </Link>
        </div>
      </div>
    </header>
  );
}
