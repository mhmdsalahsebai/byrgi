"use client";

import { Check, Copy } from "@phosphor-icons/react";
import Link from "next/link";
import { copyText } from "@/lib/clipboard";
import { useState } from "react";

// Hero call to action: the command you would actually run, plus a way in.
export function CommandBar({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await copyText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  }
  return (
    <div className="mx-auto flex w-full max-w-[540px] items-center gap-2 rounded-[14px] border border-border-strong bg-surface p-1.5 pl-4 shadow-soft">
      <span className="select-none font-mono text-[13px] text-faint">$</span>
      <code className="min-w-0 flex-1 truncate text-left font-mono text-[13px] text-fg">{command}</code>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy command"}
        className="grid size-9 shrink-0 place-items-center rounded-[10px] text-muted transition hover:bg-subtle hover:text-fg"
      >
        {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      </button>
      <Link
        href="/docs/quickstart"
        className="shrink-0 rounded-[10px] bg-ink px-4 py-2.5 text-[13.5px] font-medium text-ink-fg transition hover:opacity-85"
      >
        Get started
      </Link>
    </div>
  );
}
