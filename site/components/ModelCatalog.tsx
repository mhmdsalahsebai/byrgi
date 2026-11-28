"use client";

import { ArrowSquareOut, Check, Copy, Cpu, GraphicsCard, Key, MagnifyingGlass, Package, TerminalWindow } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { Logo, type LogoName } from "@/components/Logos";
import { copyText } from "@/lib/clipboard";

export type CatalogItem = {
  id: string;
  group: string;
  name: string;
  publisher: string;
  summary: string;
  note?: string;
  tier: string;
  gpu: boolean;
  hardware: string;
  disk: number;
  license: string;
  gated: boolean;
  kind: "model" | "app";
  service: string;
  source: { label: string; href?: string } | null;
  cli: string | null;
};

type Group = { id: string; title: string; blurb: string };

export function ModelCatalog({ items, groups }: { items: CatalogItem[]; groups: Group[] }) {
  const [filter, setFilter] = useState<string>("all");
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter(
      (i) =>
        (filter === "all" || i.group === filter) &&
        (!q || [i.name, i.publisher, i.summary, i.license, i.hardware, i.source?.label ?? ""].some((s) => s.toLowerCase().includes(q))),
    );
  }, [items, filter, query]);

  const chips = [{ id: "all", title: "All", count: items.length }, ...groups.map((g) => ({ ...g, count: items.filter((i) => i.group === g.id).length }))];

  return (
    <div>
      <div className="sticky top-16 z-30 -mx-4 flex flex-col gap-3 border-b border-border bg-bg/85 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div role="tablist" aria-label="Filter by group" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5">
          {chips.map((c) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={filter === c.id}
              onClick={() => setFilter(c.id)}
              className={`shrink-0 rounded-pill border px-3 py-1.5 text-[13px] font-medium transition ${
                filter === c.id ? "border-ink bg-ink text-ink-fg" : "border-border bg-surface text-muted hover:border-border-strong hover:text-fg"
              }`}
            >
              {c.title} <span className={filter === c.id ? "opacity-70" : "text-faint"}>{c.count}</span>
            </button>
          ))}
        </div>
        <label className="relative block md:w-64">
          <span className="sr-only">Search models</span>
          <MagnifyingGlass className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search models, publishers, licenses"
            className="w-full rounded-pill border border-border bg-surface py-2 pl-9 pr-3 text-[13.5px] text-fg placeholder:text-faint focus:border-border-strong focus:outline-none"
          />
        </label>
      </div>

      {visible.length === 0 ? (
        <div className="mt-10 rounded-card border border-dashed border-border px-6 py-14 text-center">
          <p className="text-[15px] font-medium text-fg">No templates match “{query}”</p>
          <button
            onClick={() => {
              setQuery("");
              setFilter("all");
            }}
            className="mt-3 text-[13.5px] font-medium text-accent hover:underline"
          >
            Clear filters
          </button>
        </div>
      ) : (
        groups.map((g) => {
          const list = visible.filter((i) => i.group === g.id);
          if (list.length === 0) return null;
          return (
            <section key={g.id} aria-labelledby={`g-${g.id}`} className="mt-12 first:mt-10">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <h2 id={`g-${g.id}`} className="font-display text-[26px] font-normal tracking-[-0.02em] text-fg">
                  {g.title}
                </h2>
                <span className="text-[13px] text-faint">{list.length}</span>
              </div>
              <p className="mt-1.5 max-w-2xl text-[14px] text-muted">{g.blurb}</p>
              <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((i) => (
                  <Card key={i.id} item={i} />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );
}

function Card({ item: i }: { item: CatalogItem }) {
  const [showCli, setShowCli] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!i.cli) return;
    try {
      await copyText(i.cli);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  }

  return (
    <li className="flex flex-col rounded-card border border-border bg-surface p-5 shadow-soft">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-[11px] bg-subtle text-fg">
          <Logo name={i.publisher as LogoName} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-medium leading-snug text-fg">{i.name}</h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12.5px] text-muted">
            <span className="inline-flex items-center gap-1">
              {i.gpu ? <GraphicsCard className="size-3.5" /> : <Cpu className="size-3.5" />}
              {i.tier}
            </span>
            {i.kind === "app" && (
              <>
                <span className="text-faint">·</span>
                <span className="inline-flex items-center gap-1">
                  <Package className="size-3.5" /> App
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      <p className="mt-4 text-[13.5px] leading-relaxed text-muted">{i.summary}</p>
      {i.note && <p className="mt-2 text-[12.5px] leading-relaxed text-faint">{i.note}</p>}

      <div className="min-h-5 flex-1" />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-border pt-4 text-[12.5px] [&>dd]:min-w-0 [&>dd]:text-fg [&>dt]:text-faint">
        <dt>Hardware</dt>
        <dd>{i.hardware}</dd>
        <dt>Disk</dt>
        <dd>{i.disk >= 1000 ? `${(i.disk / 1000).toFixed(2)} TB` : `${i.disk} GB`} free</dd>
        <dt>License</dt>
        <dd className="flex flex-wrap items-center gap-1.5">
          {i.license}
          {i.gated && (
            <span title="Accept the license on Hugging Face and add an HF_TOKEN secret first" className="inline-flex items-center gap-1 rounded-pill bg-accent-soft px-1.5 py-px text-[11px] font-medium text-accent">
              <Key className="size-3" /> Gated
            </span>
          )}
        </dd>
        {i.source && (
          <>
            <dt>{i.kind === "model" ? "Weights" : "Image"}</dt>
            <dd className="truncate font-mono text-[11.5px]">
              {i.source.href ? (
                <a href={i.source.href} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 hover:text-accent">
                  <span className="truncate">{i.source.label}</span>
                  <ArrowSquareOut className="size-3 shrink-0" />
                </a>
              ) : (
                <span title={i.source.label}>{i.source.label}</span>
              )}
            </dd>
          </>
        )}
      </dl>

      {i.cli ? (
        <div className="mt-4">
          <button
            onClick={() => setShowCli((v) => !v)}
            aria-expanded={showCli}
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted transition hover:text-fg"
          >
            <TerminalWindow className="size-3.5" /> {showCli ? "Hide CLI command" : "Deploy from the CLI"}
          </button>
          {showCli && (
            <div className="relative mt-2 rounded-[10px] border border-border bg-subtle">
              <button
                onClick={copy}
                aria-label={copied ? "Copied" : "Copy command"}
                className="absolute right-1.5 top-1.5 grid size-7 place-items-center rounded-md text-muted transition hover:bg-surface hover:text-fg"
              >
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              </button>
              <pre className="overflow-x-auto p-3 pr-10 font-mono text-[11.5px] leading-relaxed text-fg">{i.cli}</pre>
            </div>
          )}
        </div>
      ) : (
        <p className="mt-4 text-[12.5px] text-faint">Dashboard only: it needs a volume the CLI can&apos;t set.</p>
      )}
    </li>
  );
}
