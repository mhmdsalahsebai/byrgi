import { ArrowRight, Cloud, Cube, Info, Package } from "@phosphor-icons/react/dist/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/Footer";
import { ModelCatalog, type CatalogItem } from "@/components/ModelCatalog";
import { Nav } from "@/components/Nav";
import { GROUP_LABEL, GROUP_ORDER, TEMPLATES, TIER_LABEL, cliCommand, sourceOf } from "@/lib/templates";

export const metadata: Metadata = {
  title: "One-click models",
  description: "Every open model and app you can deploy in one click from the Byrgi dashboard, with the hardware each one needs.",
};

const byo = [
  {
    icon: Cube,
    title: "Any open model",
    body: "Any vLLM-compatible model from Hugging Face, ModelScope, S3 / MinIO or a folder on the server, with your own context length, GPU count and vLLM flags.",
    path: "Deploy → Model (vLLM)",
    href: "/docs/models",
    cta: "Deploy models",
  },
  {
    icon: Package,
    title: "Any container",
    body: "Run an existing image (an embedding server, a reranker, your own API) next to your models, optionally on a public domain with HTTPS.",
    path: "Deploy → App (container)",
  },
  {
    icon: Cloud,
    title: "Hosted APIs",
    body: "Put OpenAI, Anthropic, Gemini, Groq and others behind the same gateway, keys, limits and usage tracking as your own models.",
    path: "Deploy → Hosted model (API)",
    href: "/docs/hosted-models",
    cta: "Add hosted models",
  },
];

export default function ModelsPage() {
  const items: CatalogItem[] = TEMPLATES.map((t) => ({
    id: t.id,
    group: t.group,
    name: t.name,
    publisher: t.publisher,
    summary: t.summary,
    note: t.note,
    tier: TIER_LABEL[t.tier],
    gpu: t.minVramGiB > 0,
    hardware: t.hardware,
    disk: t.minDiskGiB,
    license: t.license,
    gated: !!t.gated,
    kind: t.kind,
    service: t.service,
    source: sourceOf(t),
    cli: cliCommand(t),
  }));
  const groups = GROUP_ORDER.map((g) => ({ id: g, ...GROUP_LABEL[g] }));
  const cpuCount = TEMPLATES.filter((t) => t.minVramGiB === 0).length;

  return (
    <>
      <Nav />
      <main className="px-4 pb-24 sm:px-6">
        <header className="mx-auto max-w-6xl pt-14 sm:pt-20">
          <p className="text-[12.5px] font-medium uppercase tracking-[0.14em] text-accent">One-click deploy</p>
          <h1 className="mt-4 max-w-3xl font-display text-[40px] font-normal leading-[1.04] tracking-[-0.035em] text-fg sm:text-[60px]">
            {TEMPLATES.length} models, <span className="text-faint">ready to deploy</span>
          </h1>
          <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-muted">
            Each one is a tested preset in the dashboard&apos;s <strong className="font-medium text-fg">Deploy → Quick start</strong> tab.
            Pick a project and a server, click Deploy, and it is live in the gateway once the weights land.{" "}
            {cpuCount} of them need no GPU at all.
          </p>
          <p className="mt-4 flex max-w-xl gap-2.5 rounded-[12px] border border-border bg-subtle px-3.5 py-3 text-[13.5px] leading-relaxed text-muted">
            <Info weight="fill" className="mt-0.5 size-4 shrink-0 text-accent" />
            <span>
              This list is only the one-click shortcuts. You are not limited to it: any open model, container image or hosted API
              deploys from the regular form.{" "}
              <a href="#bring-your-own" className="font-medium text-fg underline decoration-border-strong underline-offset-4 hover:decoration-fg">
                Bring your own
              </a>
            </span>
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-3">
            <Link
              href="/docs/quickstart"
              className="rounded-pill bg-ink px-4 py-2.5 text-[13.5px] font-medium text-ink-fg shadow-soft transition hover:opacity-85"
            >
              Get started
            </Link>
            <Link
              href="/docs/templates"
              className="inline-flex items-center gap-1.5 rounded-pill px-3.5 py-2 text-[13.5px] font-medium text-fg transition hover:bg-subtle"
            >
              How one-click deploy works <ArrowRight className="size-3.5" />
            </Link>
          </div>
        </header>

        <div className="mx-auto mt-12 max-w-6xl">
          <ModelCatalog items={items} groups={groups} />
        </div>

        <section id="bring-your-own" aria-labelledby="byo-title" className="mx-auto mt-20 max-w-6xl scroll-mt-24 border-t border-border pt-12">
          <p className="text-[12.5px] font-medium uppercase tracking-[0.14em] text-accent">Beyond the templates</p>
          <h2 id="byo-title" className="mt-3 font-display text-[30px] font-normal tracking-[-0.025em] text-fg sm:text-[36px]">
            Not on the list? <span className="text-faint">Deploy it anyway.</span>
          </h2>
          <p className="mt-3 max-w-2xl text-[14.5px] leading-relaxed text-muted">
            Templates are presets for the regular deploy form, nothing more. Everything they do, the form does too, for any model or
            image you choose. Open the matching tab under <strong className="font-medium text-fg">Deploy</strong> in the dashboard.
          </p>
          <ul className="mt-8 grid gap-4 md:grid-cols-3">
            {byo.map((b) => (
              <li key={b.title} className="flex flex-col rounded-card border border-border bg-surface p-5">
                <span className="grid size-10 place-items-center rounded-[11px] bg-subtle text-fg">
                  <b.icon className="size-5" />
                </span>
                <h3 className="mt-4 text-[15px] font-medium text-fg">{b.title}</h3>
                <p className="mt-1.5 flex-1 text-[13.5px] leading-relaxed text-muted">{b.body}</p>
                <p className="mt-4 font-mono text-[11.5px] text-faint">{b.path}</p>
                {b.href && (
                  <Link href={b.href} className="mt-3 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-fg transition-all hover:gap-2.5">
                    {b.cta} <ArrowRight className="size-3.5" />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      </main>
      <Footer />
    </>
  );
}
