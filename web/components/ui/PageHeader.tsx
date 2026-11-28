"use client";

import { Question } from "@phosphor-icons/react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "./cn";

/**
 * Page title row, the same on every dashboard page: title, badge and a "?"
 * that reveals the page description on the left; icon actions (ActionLink,
 * ActionButton, CreateButton) on the right, in the same row.
 */
export function PageHeader({ title, description, actions, badge }: {
  title: ReactNode; description?: ReactNode; actions?: ReactNode; badge?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="mb-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="min-w-0 break-words">{title}</h1>
          {badge}
          {description && (
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={id}
              aria-label={open ? "Hide what this page is for" : "What is this page for?"} title={open ? "Hide description" : "About this page"}
              className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full text-fg-subtle transition-colors hover:bg-subtle hover:text-fg",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring", open && "bg-subtle text-fg")}>
              <Question className="size-5" weight={open ? "fill" : "regular"} aria-hidden />
            </button>
          )}
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {description && (
        <p id={id} hidden={!open} className="mt-3 max-w-2xl text-base leading-relaxed text-balance text-fg-muted">{description}</p>
      )}
    </div>
  );
}
