import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE, issue, maxAge } from "@/lib/session";

async function login(formData: FormData) {
  "use server";
  const expected = process.env.BYRGI_DASHBOARD_PASSWORD;
  if (!expected || formData.get("password") !== expected) redirect("/login?error=1");
  (await cookies()).set(COOKIE, await issue(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.BYRGI_INSECURE_COOKIE !== "1",
    maxAge,
    path: "/",
  });
  redirect("/");
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <div className="login">
      <form action={login} className="card stack">
        <h1>Byrgi</h1>
        <p className="muted">Sign in to manage your AI infrastructure.</p>
        <label>
          Dashboard password
          <input type="password" name="password" autoFocus required />
        </label>
        {error && <p className="error">Wrong password.</p>}
        <button type="submit">Sign in</button>
      </form>
    </div>
  );
}
