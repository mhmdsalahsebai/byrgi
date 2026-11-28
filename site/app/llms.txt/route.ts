import { docsNav } from "@/lib/docs";
import { getDocs, markdownUrlOf } from "@/lib/docs-source";
import { site } from "@/lib/site";

export const dynamic = "force-static";

// https://llmstxt.org: an index an AI can read to find the right page.
export async function GET() {
  const docs = await getDocs();
  const lines = [`# ${site.name}`, "", `> ${site.description}`, ""];
  lines.push(`The full documentation as one file: ${site.url}/llms-full.txt`, "");
  for (const s of docsNav) {
    lines.push(`## ${s.section}`, "");
    for (const item of s.items) {
      const d = docs.find((x) => x.href === item.href)!;
      lines.push(`- [${d.title}](${site.url}${markdownUrlOf(d.href)})${d.description ? `: ${d.description}` : ""}`);
    }
    lines.push("");
  }
  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
