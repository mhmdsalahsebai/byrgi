"use client";

import { ArrowUp, TextAlignLeft } from "@phosphor-icons/react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

type Item = { id: string; text: string; depth: 2 | 3 };

// "On this page": the current page's h2/h3, with the one being read highlighted.
export function Toc() {
  const path = usePathname();
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState<string>();

  useEffect(() => {
    const headings = Array.from(document.querySelectorAll<HTMLElement>("article.prose h2[id], article.prose h3[id]"));
    setItems(headings.map((h) => ({ id: h.id, text: h.textContent ?? "", depth: h.tagName === "H2" ? 2 : 3 })));
    setActive(headings[0]?.id);
    if (!headings.length) return;

    // The active heading is the last one scrolled past the top band of the viewport.
    const onScroll = () => {
      let current = headings[0].id;
      for (const h of headings) {
        if (h.getBoundingClientRect().top < 120) current = h.id;
        else break;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        current = headings[headings.length - 1].id;
      }
      setActive(current);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [path]);

  if (!items.length) return null;

  return (
    <nav aria-label="On this page" className="text-[13px]">
      <h4 className="mb-3 flex items-center gap-1.5 font-medium text-fg">
        <TextAlignLeft className="size-3.5" /> On this page
      </h4>
      <ul className="space-y-0.5 border-l border-border">
        {items.map((i) => (
          <li key={i.id}>
            <a
              href={`#${i.id}`}
              aria-current={active === i.id ? "location" : undefined}
              className={`-ml-px block border-l py-1 transition ${i.depth === 3 ? "pl-6" : "pl-3"} ${
                active === i.id ? "border-fg font-medium text-fg" : "border-transparent text-muted hover:text-fg"
              }`}
            >
              {i.text}
            </a>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        className="mt-6 inline-flex items-center gap-1.5 text-faint transition hover:text-fg"
      >
        <ArrowUp className="size-3.5" /> Back to top
      </button>
    </nav>
  );
}
