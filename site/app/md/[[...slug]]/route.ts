import { docsFlat } from "@/lib/docs";
import { getDoc, renderForLlm, segmentsOf } from "@/lib/docs-source";

// Served at /docs/<page>.md (see the rewrites in next.config.ts), and at
// /docs/<page> itself when a client asks for markdown (see middleware.ts).
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return docsFlat.map((d) => ({ slug: segmentsOf(d.href) }));
}

export async function GET(_req: Request, { params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug = [] } = await params;
  const page = await getDoc(slug);
  if (!page) return new Response("Not found\n", { status: 404 });
  return new Response(renderForLlm(page), {
    headers: { "Content-Type": "text/markdown; charset=utf-8" },
  });
}
