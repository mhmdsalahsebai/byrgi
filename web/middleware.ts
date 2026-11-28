import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

// Optimistic gate: no session cookie, no dashboard. The real check (session
// in the database, role, ban) happens in the dashboard layout, in every
// server action and in every API route.
const PUBLIC = ["/login", "/api/auth", "/.well-known", "/api/mcp", "/api/chat"];

export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (PUBLIC.some((p) => path === p || path.startsWith(p + "/"))) return NextResponse.next();
  if (getSessionCookie(req, { cookiePrefix: "byrgi" })) return NextResponse.next();
  if (path.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = path === "/" ? "" : `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!_next/|favicon.ico|icon.svg).*)"] };
