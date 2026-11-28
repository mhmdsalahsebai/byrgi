"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

/**
 * Cycles through a list of words in place. All words are stacked in one grid
 * cell; once mounted, the slot's width eases to fit the current word so the
 * rest of the sentence slides along instead of leaving a gap.
 * The first word is what renders on the server and for reduced-motion users.
 */
export function RotatingWord({
  words,
  interval = 2200,
  className = "",
}: {
  words: string[];
  interval?: number;
  className?: string;
}) {
  const [i, setI] = useState(0);
  const [width, setWidth] = useState<number>();
  const refs = useRef<(HTMLSpanElement | null)[]>([]);

  useLayoutEffect(() => {
    const measure = () => setWidth(refs.current[i]?.offsetWidth);
    measure();
    // Fonts load late and the heading resizes across breakpoints.
    window.addEventListener("resize", measure);
    document.fonts?.ready.then(measure);
    return () => window.removeEventListener("resize", measure);
  }, [i]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setI((n) => (n + 1) % words.length), interval);
    return () => clearInterval(id);
  }, [words.length, interval]);

  return (
    <span
      className={`relative inline-grid justify-items-start overflow-hidden align-bottom transition-[width] duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${className}`}
      style={{ width }}
    >
      {/* Screen readers get one stable phrase instead of a ticking word. */}
      <span className="sr-only">{words.join(", ")}</span>
      {words.map((w, n) => {
        const state = n === i ? "active" : n === (i - 1 + words.length) % words.length ? "leaving" : "waiting";
        return (
          <span
            key={w}
            ref={(el) => {
              refs.current[n] = el;
            }}
            aria-hidden
            className={`col-start-1 row-start-1 whitespace-nowrap transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${
              state === "active"
                ? "translate-y-0 opacity-100"
                : state === "leaving"
                  ? "-translate-y-full opacity-0"
                  : "translate-y-full opacity-0 transition-none"
            }`}
          >
            {w}
          </span>
        );
      })}
    </span>
  );
}
