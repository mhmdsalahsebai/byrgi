export type DocLink = { href: string; title: string; section: string };

const nav: { section: string; items: Omit<DocLink, "section">[] }[] = [
  {
    section: "Getting started",
    items: [
      { href: "/docs", title: "Introduction" },
      { href: "/docs/quickstart", title: "Quickstart" },
      { href: "/docs/architecture", title: "Architecture" },
    ],
  },
  {
    section: "Run AI",
    items: [
      { href: "/docs/servers", title: "Servers" },
      { href: "/docs/templates", title: "One-click deploy" },
      { href: "/docs/models", title: "Deploy models" },
      { href: "/docs/hosted-models", title: "Hosted models" },
      { href: "/docs/gateway", title: "Gateway & API keys" },
      { href: "/docs/agents", title: "Agents & MCP tools" },
    ],
  },
  {
    section: "Operate",
    items: [
      { href: "/docs/dashboard", title: "Dashboard & roles" },
      { href: "/docs/configuration", title: "Configuration" },
    ],
  },
];

export const docsNav: { section: string; items: DocLink[] }[] = nav.map((s) => ({
  section: s.section,
  items: s.items.map((i) => ({ ...i, section: s.section })),
}));

export const docsFlat: DocLink[] = docsNav.flatMap((s) => s.items);
