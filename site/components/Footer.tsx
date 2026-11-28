import Link from "next/link";
import { Brand } from "./Brand";
import { GitHubButton } from "./GitHubButton";
import { site } from "@/lib/site";

const cols = [
  {
    title: "Product",
    links: [
      { href: "/#product", label: "Features" },
      { href: "/#models", label: "Models" },
      { href: "/#how", label: "How it works" },
    ],
  },
  {
    title: "Docs",
    links: [
      { href: "/docs/quickstart", label: "Quickstart" },
      { href: "/models", label: "One-click models" },
      { href: "/docs/templates", label: "One-click deploy" },
      { href: "/docs/models", label: "Deploy models" },
      { href: "/docs/gateway", label: "Gateway & keys" },
      { href: "/docs/agents", label: "Agents & MCP" },
    ],
  },
  {
    title: "Project",
    links: [
      { href: site.github, label: "GitHub" },
      { href: "/docs/architecture", label: "Architecture" },
      { href: "/docs/configuration", label: "Configuration" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-border">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="space-y-3">
          <Brand />
          <p className="max-w-xs text-sm text-muted">
            Open-source, self-hosted AI infrastructure. Your servers, your models, your data.
          </p>
          <GitHubButton className="mt-2" />
        </div>
        {cols.map((c) => (
          <div key={c.title}>
            <h3 className="text-[13px] font-medium text-fg">{c.title}</h3>
            <ul className="mt-3 space-y-2">
              {c.links.map((l) => (
                <li key={l.label}>
                  <Link href={l.href} className="text-sm text-muted transition hover:text-fg">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2 border-t border-border px-4 py-6 text-xs text-faint sm:px-6">
        <span>© {new Date().getFullYear()} Byrgi</span>
        <span>Model logos are trademarks of their owners and shown to name supported model families.</span>
      </div>
    </footer>
  );
}
