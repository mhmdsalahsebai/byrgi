"use client";

import { ArrowElbowDownLeft, FileText, Hash, MagnifyingGlass } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { docsFlat } from "@/lib/docs";
import type { SearchEntry } from "@/lib/docs-source";

let index: Promise<SearchEntry[]> | undefined;
function loadIndex() {
  index ??= fetch("/search.json").then((r) => r.json());
  index.catch(() => (index = undefined));
  return index;
}

type Hit = SearchEntry & { score: number; snippet: string };

function search(entries: SearchEntry[], query: string): Hit[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const hits: Hit[] = [];
  for (const e of entries) {
    const page = e.page.toLowerCase();
    const heading = (e.heading ?? "").toLowerCase();
    const text = e.text.toLowerCase();
    let score = 0;
    let ok = true;
    for (const t of terms) {
      const s = (page.includes(t) ? 8 : 0) + (heading.includes(t) ? 5 : 0) + (text.includes(t) ? 1 : 0);
      if (!s) {
        ok = false;
        break;
      }
      score += s + (heading.startsWith(t) || page.startsWith(t) ? 2 : 0);
    }
    if (!ok) continue;
    // Snippet around the first match in the body.
    const at = Math.min(...terms.map((t) => text.indexOf(t)).filter((i) => i >= 0), Infinity);
    const start = Number.isFinite(at) ? Math.max(0, at - 40) : 0;
    const snippet = (start > 0 ? "…" : "") + e.text.slice(start, start + 140) + (e.text.length > start + 140 ? "…" : "");
    hits.push({ ...e, score, snippet });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12);
}

function Highlight({ text, query }: { text: string; query: string }) {
  const terms = query.split(/\s+/).filter(Boolean).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!terms.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${terms.join("|")})`, "gi"));
  return (
    <>
      {parts.map((p, i) =>
        i % 2 ? (
          <mark key={i} className="rounded-sm bg-accent-soft px-0.5 text-fg">
            {p}
          </mark>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

// ⌘K / Ctrl+K docs search over a static index of every page section.
export function Search({ compact = false, hotkey = false }: { compact?: boolean; hotkey?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<SearchEntry[]>([]);
  const [selected, setSelected] = useState(0);
  const [isMac, setIsMac] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => setIsMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);

  // Only one instance on the page owns the shortcut, or two dialogs would toggle.
  useEffect(() => {
    if (!hotkey) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hotkey]);

  useEffect(() => {
    if (!open) return;
    loadIndex().then(setEntries, () => {});
    setTimeout(() => input.current?.focus(), 0);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const results = useMemo((): Hit[] => {
    if (!query.trim()) {
      return docsFlat.map((d) => ({ href: d.href, page: d.title, section: d.section, text: "", score: 0, snippet: "" }));
    }
    return search(entries, query);
  }, [entries, query]);

  useEffect(() => setSelected(0), [query]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
  }, []);

  const go = useCallback(
    (href: string) => {
      close();
      router.push(href);
    },
    [close, router],
  );

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((s) => Math.min(s + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter" && results[selected]) {
      e.preventDefault();
      go(results[selected].href);
    } else if (e.key === "Escape") {
      close();
    }
  }

  const kbd = "rounded-md border border-border bg-subtle px-1.5 py-0.5 font-mono text-[11px] text-faint";

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Search docs"
          className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-subtle hover:text-fg"
        >
          <MagnifyingGlass className="size-[18px]" />
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-9 w-full items-center gap-2 rounded-[10px] border border-border bg-subtle/60 px-3 text-[13.5px] text-faint transition hover:border-border-strong hover:text-muted"
        >
          <MagnifyingGlass className="size-4" />
          <span className="flex-1 text-left">Search docs…</span>
          <kbd className={kbd}>{isMac ? "⌘" : "Ctrl"} K</kbd>
        </button>
      )}

      {open &&
        createPortal(
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Search docs"
            onMouseDown={(e) => e.stopPropagation()}
            className="w-full max-w-xl overflow-hidden rounded-[18px] border border-border bg-surface shadow-float"
          >
            <div className="flex items-center gap-3 border-b border-border px-4">
              <MagnifyingGlass className="size-[18px] shrink-0 text-faint" />
              <input
                ref={input}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder="Search the docs"
                aria-label="Search the docs"
                role="combobox"
                aria-expanded="true"
                aria-controls="docs-search-results"
                aria-activedescendant={results[selected] ? `docs-search-${selected}` : undefined}
                className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-faint"
              />
              <kbd className={kbd}>Esc</kbd>
            </div>

            <ul ref={list} id="docs-search-results" role="listbox" className="max-h-[min(60vh,440px)] overflow-y-auto p-2">
              {!query.trim() && <li className="px-3 pb-1 pt-2 text-[12px] font-medium uppercase tracking-[0.12em] text-faint">Pages</li>}
              {results.map((r, i) => (
                <li
                  key={r.href}
                  id={`docs-search-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === selected}
                  onMouseMove={() => setSelected(i)}
                  onClick={() => go(r.href)}
                  className={`flex cursor-pointer items-start gap-3 rounded-[12px] px-3 py-2.5 ${i === selected ? "bg-subtle" : ""}`}
                >
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border border-border bg-bg text-muted">
                    {r.heading ? <Hash className="size-3.5" /> : <FileText className="size-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-fg">
                      <Highlight text={r.heading ?? r.page} query={query} />
                    </span>
                    <span className="block truncate text-[12px] text-faint">
                      {r.section} · {r.page}
                    </span>
                    {r.snippet && (
                      <span className="mt-1 line-clamp-2 block text-[12.5px] leading-snug text-muted">
                        <Highlight text={r.snippet} query={query} />
                      </span>
                    )}
                  </span>
                  {i === selected && <ArrowElbowDownLeft className="mt-1.5 size-3.5 shrink-0 text-faint" />}
                </li>
              ))}
              {query.trim() && !results.length && (
                <li className="px-3 py-10 text-center text-[14px] text-muted">
                  No results for “{query}”.
                </li>
              )}
            </ul>

            <div className="flex items-center gap-4 border-t border-border px-4 py-2.5 text-[12px] text-faint">
              <span><kbd className={kbd}>↑↓</kbd> navigate</span>
              <span><kbd className={kbd}>↵</kbd> open</span>
              <a href="/llms-full.txt" target="_blank" rel="noreferrer" className="ml-auto transition hover:text-fg">
                All docs as text ↗
              </a>
            </div>
          </div>
        </div>,
          document.body,
        )}
    </>
  );
}
