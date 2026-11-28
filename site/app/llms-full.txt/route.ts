import { getDocs, renderForLlm } from "@/lib/docs-source";

export const dynamic = "force-static";

// Every docs page in reading order, for pasting into a model's context.
export async function GET() {
  const docs = await getDocs();
  return new Response(docs.map(renderForLlm).join("\n\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
