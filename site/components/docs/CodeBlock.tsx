"use client";

import { Check, Copy } from "@phosphor-icons/react";
import { copyText } from "@/lib/clipboard";
import { useRef, useState, type ComponentProps } from "react";

// Fenced code blocks: a header with the language and a copy button.
export function CodeBlock({ lang, children, ...props }: ComponentProps<"pre"> & { lang?: string }) {
  const pre = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await copyText((pre.current?.textContent ?? "").replace(/\n$/, ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {}
  }

  return (
    <figure className="code-block">
      <figcaption>
        <span>{lang ?? "text"}</span>
        <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy code"}>
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </figcaption>
      <pre ref={pre} {...props}>
        {children}
      </pre>
    </figure>
  );
}
