// Reads the docs' MDX sources as markdown, for the .md views, llms.txt and
// the search index. Only used by statically rendered routes, so the files are
// read once at build time.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { docsFlat, type DocLink } from "./docs";
import { site } from "./site";
import { slugify, stripInline } from "./slug";

const root = path.join(process.cwd(), "app", "docs");

export type DocPage = DocLink & { markdown: string; description: string };

/** "/docs/gateway" -> ["gateway"], "/docs" -> []. */
export function segmentsOf(href: string): string[] {
  return href.replace(/^\/docs\/?/, "").split("/").filter(Boolean);
}

/** The path, relative to the repository, of a page's source file. */
export function sourcePathOf(href: string): string {
  return ["site/app/docs", ...segmentsOf(href), "page.mdx"].join("/");
}

/** Where a page's markdown is served. */
export function markdownUrlOf(href: string): string {
  return `${href}.md`;
}

// Drop MDX-only lines (metadata exports, imports) so what is left is plain markdown.
function toMarkdown(src: string): string {
  return src
    .replace(/^export\s+const\s+\w+\s*=\s*\{[\s\S]*?\};?\s*$/gm, "")
    .replace(/^(import|export)\s.*$/gm, "")
    .replace(/^\s+/, "")
    .trimEnd()
    .concat("\n");
}

// The first sentence of the first paragraph after the title.
function describe(markdown: string): string {
  const paragraph = markdown
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .find((b) => b && !/^(#|-|\*|>|\||```|\d+\.)/.test(b));
  if (!paragraph) return "";
  const text = stripInline(paragraph.replace(/\s+/g, " "));
  const sentence = text.match(/^.*?[.!?](\s|$)/)?.[0].trim() ?? text;
  return sentence.length > 200 ? `${sentence.slice(0, 197)}…` : sentence;
}

async function load(link: DocLink): Promise<DocPage> {
  const src = await readFile(path.join(root, ...segmentsOf(link.href), "page.mdx"), "utf8");
  const markdown = toMarkdown(src);
  return { ...link, markdown, description: describe(markdown) };
}

let cache: Promise<DocPage[]> | undefined;
export function getDocs(): Promise<DocPage[]> {
  cache ??= Promise.all(docsFlat.map(load));
  return cache;
}

export async function getDoc(segments: string[]): Promise<DocPage | undefined> {
  const href = ["/docs", ...segments].join("/");
  return (await getDocs()).find((d) => d.href === href);
}

/** A page as an AI reads it: the title with its URL, then the body. */
export function renderForLlm(page: DocPage): string {
  const body = page.markdown.replace(/^#\s+.*\n+/, "");
  return `# ${page.title} (${site.url}${page.href})\n\n${body}`;
}

export type SearchEntry = {
  href: string; // with #anchor for sections
  page: string;
  section: string;
  heading?: string;
  text: string;
};

/** One entry per page intro and per h2/h3 section. */
export function searchEntries(page: DocPage): SearchEntry[] {
  const out: SearchEntry[] = [];
  let heading: string | undefined;
  let buf: string[] = [];
  let fenced = false;

  const flush = () => {
    const text = stripInline(buf.join(" ").replace(/\s+/g, " "));
    if (text || heading) {
      out.push({
        href: heading ? `${page.href}#${slugify(heading)}` : page.href,
        page: page.title,
        section: page.section,
        heading: heading ? stripInline(heading) : undefined,
        text,
      });
    }
    buf = [];
  };

  for (const line of page.markdown.split("\n")) {
    if (line.trimStart().startsWith("```")) {
      fenced = !fenced;
      continue;
    }
    const h = !fenced && line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      if (h[1] === "#") continue; // the page title
      flush();
      heading = h[2];
      continue;
    }
    buf.push(line.replace(/^\s*([-*>|]|\d+\.)\s*/, "").replace(/\|/g, " "));
  }
  flush();
  return out;
}
