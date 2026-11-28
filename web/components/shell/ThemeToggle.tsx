"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/components/ui";

type Theme = "light" | "dark";

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);
  useEffect(() => {
    const el = document.documentElement;
    setTheme(el.classList.contains("dark") ? "dark" : el.classList.contains("light") ? "light"
      : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  }, []);
  function pick(t: Theme) {
    const el = document.documentElement;
    el.classList.remove("light", "dark");
    el.classList.add(t);
    document.cookie = `theme=${t}; path=/; max-age=31536000; samesite=lax`;
    setTheme(t);
  }
  const item = (t: Theme, Icon: typeof Sun, label: string) => (
    <button type="button" onClick={() => pick(t)} aria-pressed={theme === t}
      className={cn("flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold text-fg-muted transition-colors hover:text-fg",
        theme === t && "bg-subtle text-fg")}>
      <Icon className="size-3.5" aria-hidden /> {label}
    </button>
  );
  return (
    <div className="flex gap-1 rounded-lg border border-border bg-surface p-1" role="group" aria-label="Color theme">
      {item("light", Sun, "Light")}
      {item("dark", Moon, "Dark")}
    </div>
  );
}
