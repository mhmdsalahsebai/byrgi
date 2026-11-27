// Single-admin dashboard session: a password from
// BYRGI_DASHBOARD_PASSWORD, exchanged for an HMAC-signed cookie.
// Users, OIDC and RBAC come with teams in a later milestone.
export const COOKIE = "byrgi_session";
const MAX_AGE = 60 * 60 * 12;

async function hmac(data: string): Promise<string> {
  const secret = (process.env.BYRGI_ADMIN_TOKEN ?? "") + "|" + (process.env.BYRGI_DASHBOARD_PASSWORD ?? "");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function issue(): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  return `${exp}.${await hmac(String(exp))}`;
}

export async function verify(value: string | undefined): Promise<boolean> {
  if (!value || !process.env.BYRGI_DASHBOARD_PASSWORD) return false;
  const [exp, sig] = value.split(".");
  if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const want = await hmac(exp);
  if (want.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

export const maxAge = MAX_AGE;
