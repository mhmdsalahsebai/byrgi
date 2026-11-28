"use client";

import { Question } from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "./cn";

/**
 * Page title row, the same on every dashboard page: title, badge and a "?"
 * that opens a popover with the page description on the left; icon actions
 * (ActionLink, ActionButton, CreateButton) on the right, in the same row.
 */
export function PageHeader({ title, description, actions, badge }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; badge?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);

  return (
    <div className="mb-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="min-w-0 break-words">{title}</h1>
          {badge}
          {description && (
            <div ref={ref} className="relative">
              <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id}
                aria-label={open ? "Hide what this page is for" : "What is this page for?"}
                className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg-subtle transition-colors hover:bg-subtle hover:text-fg",
                  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", open && "bg-subtle text-fg")}>
                <Question className="size-5" weight={open ? "fill" : "regular"} aria-hidden />
              </button>
              {open && (
                <div id={id} role="tooltip"
                  className="absolute top-full left-1/2 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-card border border-border bg-surface p-4 text-sm leading-relaxed text-fg-muted shadow-pop sm:left-0 sm:translate-x-0">
                  <span aria-hidden className="absolute -top-1.5 left-1/2 size-3 -translate-x-1/2 rotate-45 border-t border-l border-border bg-surface sm:left-4 sm:translate-x-0" />
                  <p className="relative text-pretty">{description}</p>
                </div>
              )}
            </div>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
