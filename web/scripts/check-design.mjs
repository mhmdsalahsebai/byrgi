#!/usr/bin/env node
// Enforces the Byrgi design system (see app/globals.css). Runs before every
// build (`prebuild`) and on its own with `npm run lint:design`.
//
//   1. Colors only from tokens: no hex / rgb() / hsl() literals in components.
//   2. No Tailwind arbitrary values (`w-[13px]`, `bg-[#fff]`, `[mask:...]`).
//   3. No inline `style={...}` outside components/ui.
//   4. No raw <button>, <input>, <select>, <textarea>, <table> outside the
//      primitives (components/ui) and the app chrome (components/shell).
//   5. No classes from the old stylesheet (card, stack, row, muted, ...).
//   6. No classes outside the token set: Tailwind's palette is removed, so a
//      class like `text-gray-500` would silently render nothing.
//   7. Shape and type only from the scales in app/globals.css, the same ones
//      the public site uses: radii (sm, md, lg, card, hero, full), shadows
//      (card, pop, float), font families (sans, display, mono) and weights
//      (light, normal, medium). Headings and big numbers use font-display at
//      a regular weight; nothing is bold.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const dirs = ["app", "components", "lib"];
const primitives = (f) => f.startsWith(`components${sep}ui${sep}`);
const chrome = (f) => f.startsWith(`components${sep}shell${sep}`);

const LEGACY = new Set(["card", "stack", "row", "muted", "hint", "notice", "badge", "grid2", "table-wrap", "num", "header", "tabs",
  "button", "secondary", "danger", "small", "spacer", "brand", "nav", "shell", "main", "stats", "stat", "bars", "bars-axis", "error", "check", "login"]);
const TOKENS = new Set(["bg", "shell", "surface", "line-dash", "primary-text", "ink", "ink-fg", "subtle", "border", "border-strong", "fg", "fg-muted", "fg-subtle", "primary", "primary-hover",
  "primary-fg", "primary-soft", "accent", "accent-hover", "accent-fg", "accent-soft", "accent-text", "success", "success-soft", "warning", "warning-soft", "danger", "danger-soft", "info", "info-soft", "ring",
  "transparent", "current", "inherit"]);
const COLOR_UTILS = ["bg", "text", "border", "border-t", "border-b", "border-l", "border-r", "border-x", "border-y", "ring", "outline",
  "fill", "stroke", "divide", "accent", "caret", "decoration", "placeholder", "from", "via", "to", "shadow", "ring-offset"];
// Non-color uses of the same prefixes (sizes, styles, alignment).
const NON_COLOR = /^((border|divide)-[trblxy]|divide-[xy]-reverse|bg-(linear|radial|conic)-to-[trbl]{1,2}|text-(xs|sm|base|lg|xl|[2-9]xl|left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip)|bg-(clip|origin|fixed|local|scroll|cover|contain|auto|center|repeat|no-repeat|none|linear|gradient|blend)|(border|ring|outline|divide|stroke|decoration|shadow|ring-offset)(-[trblxy])?-(\d+|solid|dashed|dotted|double|none|hidden|collapse|separate|inset|offset|sm|md|lg|xl|2xl|card|pop|float)|outline-offset-\d+|accent-auto|caret-auto)$/;

// Scales (rule 7). Utilities outside them either do not exist (the theme resets
// --radius-*, --shadow-* and --font-*) or break the look (bold weights).
const RADII = new Set(["none", "sm", "md", "lg", "card", "hero", "full"]);
const SHADOWS = new Set(["none", "card", "pop", "float"]);
const FAMILIES = new Set(["sans", "display", "mono"]);
const WEIGHTS = new Set(["light", "normal", "medium"]);
const FONT_WEIGHTS = new Set(["thin", "extralight", "light", "normal", "medium", "semibold", "bold", "extrabold", "black"]);

function scaleProblem(base) {
  let m = base.match(/^rounded(?:-(?:[trblse]|tl|tr|bl|br|ss|se|es|ee))?(?:-(.+))?$/);
  if (m) {
    const v = m[1] ?? "";
    if (!RADII.has(v)) return `"${base}": radius must be one of ${[...RADII].join(", ")}`;
    return null;
  }
  m = base.match(/^shadow(?:-(.+))?$/);
  if (m && !/^shadow-(\d+|inner)/.test(base)) {
    const v = (m[1] ?? "").replace(/\/\d+$/, "");
    if (!SHADOWS.has(v)) return `"${base}": shadow must be one of ${[...SHADOWS].join(", ")}`;
    return null;
  }
  m = base.match(/^font-(.+)$/);
  if (m) {
    if (FONT_WEIGHTS.has(m[1]) && !WEIGHTS.has(m[1])) return `"${base}": use font-normal or font-medium (light for display); the system has no bold`;
    if (!FONT_WEIGHTS.has(m[1]) && !FAMILIES.has(m[1])) return `"${base}": font family must be one of ${[...FAMILIES].join(", ")}`;
  }
  return null;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(tsx|ts)$/.test(name) && !name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

// Pulls static class strings out of className="..." / className={cn("...", ...)} and buttonClass(...).
function classStrings(src) {
  const out = [];
  const re = /className=(?:"([^"]*)"|\{([^}]*(?:\{[^}]*\}[^}]*)*)\})|(?:cn|buttonClass)\(([^)]*)\)/g;
  for (const m of src.matchAll(re)) {
    const chunk = m[1] ?? m[2] ?? m[3] ?? "";
    if (m[1] !== undefined) out.push({ text: m[1], index: m.index });
    else for (const s of chunk.matchAll(/"([^"]*)"|'([^']*)'|`([^`$]*)`/g)) out.push({ text: s[1] ?? s[2] ?? s[3], index: m.index });
  }
  return out;
}

const problems = [];
for (const d of dirs) {
  for (const file of walk(join(root, d))) {
    const rel = relative(root, file);
    const src = readFileSync(file, "utf8");
    const line = (i) => src.slice(0, i).split("\n").length;
    const report = (i, msg) => problems.push(`${rel}:${line(i)}  ${msg}`);
    const isUi = primitives(rel);

    if (!isUi) {
      for (const m of src.matchAll(/#[0-9a-fA-F]{3,8}\b(?=["'`;)\s,])|\b(rgba?|hsla?|oklch)\(/g)) {
        // allow hex inside URLs/anchors and JSX entities
        const before = src.slice(Math.max(0, m.index - 30), m.index);
        if (/href=|https?:\/\/[^\s"]*$|&$/.test(before)) continue;
        report(m.index, `color literal "${m[0]}": use a token (bg-primary, text-fg-muted, ...)`);
      }
      for (const m of src.matchAll(/\bstyle=\{/g)) report(m.index, "inline style: add or extend a primitive in components/ui");
    }
    if (!isUi && !chrome(rel)) {
      for (const m of src.matchAll(/<(button|select|textarea|table)\b/g)) report(m.index, `raw <${m[1]}>: use the primitive from components/ui`);
      for (const m of src.matchAll(/<input\b(?![^>]*type="hidden")/g)) report(m.index, "raw <input>: use Input, Checkbox or Hidden from components/ui");
    }
    for (const { text, index } of classStrings(src)) {
      for (const cls of text.split(/\s+/).filter(Boolean)) {
        const base = cls.split(":").pop().replace(/^!/, "");
        if (/\[.*\]/.test(base)) report(index, `arbitrary value "${cls}": use the scale or add a token`);
        const scale = scaleProblem(base);
        if (scale) report(index, scale);
        if (LEGACY.has(base)) report(index, `legacy class "${cls}": the old stylesheet is gone; use primitives`);
        const util = COLOR_UTILS.find((u) => base.startsWith(u + "-"));
        if (util && !NON_COLOR.test(base)) {
          const color = base.slice(util.length + 1).replace(/\/\d+$/, "");
          if (!/^\d/.test(color) && !TOKENS.has(color) && !/^(none|auto|inset|offset)/.test(color)) {
            report(index, `"${cls}" is not a design token color (allowed: ${[...TOKENS].join(", ")})`);
          }
        }
      }
    }
  }
}

if (problems.length) {
  console.error(`Design system check failed (${problems.length}):\n` + problems.map((p) => "  " + p).join("\n"));
  process.exit(1);
}
console.log("Design system check passed.");
