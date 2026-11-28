import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import { auth } from "@/lib/auth";
import { requireSession } from "@/lib/authz";
import { Logo } from "@/components/Brand";
import { ConsentButtons } from "@/components/auth/ConsentButtons";
import { Avatar, Notice } from "@/components/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Authorize · Byrgi" };

const SCOPES: Record<string, string> = {
  openid: "Confirm who you are",
  profile: "See your name",
  email: "See your email address",
  offline_access: "Stay connected when you are away",
  "byrgi:read": "Read services, models, servers and projects",
  "byrgi:chat": "Send prompts to models in the gateway (counts toward usage)",
};

export default async function ConsentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[]>> }) {
  const session = await requireSession();
  const raw = await searchParams;
  // Keep repeated keys (the signed query repeats ba_param).
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) for (const x of Array.isArray(v) ? v : [v]) params.append(k, x);
  const query = params.toString();
  const sp = Object.fromEntries(params.entries()) as Record<string, string>;
  const { secret } = await auth.$context;
  const valid = !!sp.client_id && (await verifyOAuthQueryParams(query, secret));
  if (!valid) redirect("/");

  let clientName = sp.client_id;
  let clientUri = "";
  try {
    const client = await auth.api.getOAuthClientPublic({ query: { client_id: sp.client_id }, headers: await headers() });
    clientName = client.client_name || client.client_id;
    clientUri = client.client_uri ?? "";
  } catch {
    // unknown clients fail at the consent endpoint; show the id
  }
  const scopes = (sp.scope ?? "").split(" ").filter(Boolean);

  return (
    <div className="grid min-h-screen place-items-center bg-subtle px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <Logo className="size-9" />
          <span className="text-xl font-semibold tracking-tight">Byrgi</span>
        </div>
        <div className="flex flex-col gap-5 rounded-lg border border-border bg-surface p-6 shadow-card">
          <div>
            <h1><span className="text-primary-text">{clientName}</span> wants to access Byrgi</h1>
            {clientUri && <p className="mt-1 text-sm text-fg-muted">{clientUri}</p>}
          </div>
          <div className="flex items-center gap-3 rounded-md border border-border p-3">
            <Avatar name={session.user.name || session.user.email} />
            <div className="min-w-0">
              <div className="font-medium">{session.user.name}</div>
              <div className="truncate text-sm text-fg-muted">{session.user.email} · {session.user.role}</div>
            </div>
          </div>
          <div>
            <h3 className="mb-2">It will be able to</h3>
            <ul className="flex flex-col gap-2 text-sm">
              {scopes.map((s) => (
                <li key={s} className="flex items-start gap-2">
                  <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                  <span>{SCOPES[s] ?? s}</span>
                </li>
              ))}
            </ul>
          </div>
          <Notice tone="info" className="mb-0">
            It acts as you, with your role&apos;s permissions. You can revoke access on the Account page.
          </Notice>
          <ConsentButtons />
        </div>
      </div>
    </div>
  );
}
