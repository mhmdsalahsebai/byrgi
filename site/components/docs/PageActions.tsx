"use client";

import { ArrowSquareOut, CaretDown, Check, Copy, GithubLogo, MarkdownLogo, OpenAiLogo, Sparkle } from "@phosphor-icons/react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { site } from "@/lib/site";

const cache = new Map<string, Promise<string>>();
function fetchMarkdown(url: string): Promise<string> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${r.status}`);
      return r.text();
    });
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

// Next to each page title: copy the page as markdown, or hand it to an AI.
export function PageActions() {
  const path = usePathname().replace(/\/$/, "") || "/docs";
  const mdUrl = `${path}.md`;
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!menu.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function copy() {
    const text = fetchMarkdown(mdUrl);
    try {
      // Passing the promise keeps the user gesture alive in Safari while the file loads.
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) }),
        ]);
      } else {
        await navigator.clipboard.writeText(await text);
      }
      setState("copied");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 1800);
  }

  const absolute = typeof window === "undefined" ? `${site.url}${mdUrl}` : `${window.location.origin}${mdUrl}`;
  const prompt = encodeURIComponent(`Read ${absolute}, I want to ask questions about it.`);
  const sourcePath = ["site/app/docs", ...path.replace(/^\/docs\/?/, "").split("/").filter(Boolean), "page.mdx"].join("/");

  const items = [
    { label: "View as Markdown", hint: "Plain text for LLMs", href: mdUrl, icon: MarkdownLogo },
    { label: "Open in ChatGPT", hint: "Ask about this page", href: `https://chatgpt.com/?hints=search&q=${prompt}`, icon: OpenAiLogo },
    { label: "Open in Claude", hint: "Ask about this page", href: `https://claude.ai/new?q=${prompt}`, icon: Sparkle },
    { label: "Edit on GitHub", hint: "Suggest a change", href: `${site.github}/blob/${site.branch}/${sourcePath}`, icon: GithubLogo },
  ];

  const btn =
    "inline-flex h-8 items-center gap-1.5 border border-border bg-surface px-3 text-[13px] font-medium text-muted transition hover:bg-subtle hover:text-fg";

  return (
    <div className="not-prose flex flex-wrap items-center gap-2 !mt-5 pb-2">
      <div ref={menu} className="relative inline-flex">
        <button type="button" onClick={copy} className={`${btn} rounded-l-[10px]`} aria-live="polite">
          {state === "copied" ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
          {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy page"}
        </button>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="More page actions"
          className={`${btn} -ml-px rounded-r-[10px] px-2`}
        >
          <CaretDown className={`size-3.5 transition ${open ? "rotate-180" : ""}`} />
        </button>
        {open && (
          <div
            role="menu"
            className="absolute left-0 top-full z-30 mt-2 w-64 rounded-[14px] border border-border bg-surface p-1.5 shadow-float"
          >
            {items.map(({ label, hint, href, icon: Icon }) => (
              <a
                key={label}
                role="menuitem"
                href={href}
                target="_blank"
                rel="noreferrer"
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-[10px] px-2.5 py-2 text-fg transition hover:bg-subtle"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-bg">
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium leading-tight">{label}</span>
                  <span className="block text-[12px] leading-tight text-faint">{hint}</span>
                </span>
                <ArrowSquareOut className="size-3.5 text-faint" />
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
