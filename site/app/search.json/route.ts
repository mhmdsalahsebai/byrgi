import { getDocs, searchEntries } from "@/lib/docs-source";

export const dynamic = "force-static";

// The docs search index, built once and loaded by the search dialog on first open.
export async function GET() {
  const docs = await getDocs();
  return Response.json(docs.flatMap(searchEntries));
}
