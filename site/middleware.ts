import { NextResponse, type NextRequest } from "next/server";

// Content negotiation: an agent that asks for markdown (Accept: text/markdown)
// gets the page source instead of HTML, at the same URL.
function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  const types = accept.split(",").map((part) => {
    const [type, ...params] = part.trim().split(";");
    const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
    return { type: type.trim().toLowerCase(), q: q ? Number(q.slice(2)) || 0 : 1 };
  });
  const best = (names: string[]) => Math.max(0, ...types.filter((t) => names.includes(t.type)).map((t) => t.q));
  const md = best(["text/markdown", "text/x-markdown", "text/plain"]);
  return md > 0 && md > best(["text/html", "application/xhtml+xml"]);
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (/\.\w+$/.test(pathname) || !prefersMarkdown(req.headers.get("accept"))) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = pathname.replace(/^\/docs/, "/md").replace(/\/$/, "");
  return NextResponse.rewrite(url, { headers: { Vary: "Accept" } });
}

export const config = { matcher: ["/docs", "/docs/:path*"] };
