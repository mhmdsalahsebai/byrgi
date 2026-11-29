import { getMigrations } from "better-auth/db/migration";
import { AUTH_SCHEMA, auth, pool } from "@/lib/auth";

export async function bootstrapAuth() {
  if (!process.env.BYRGI_AUTH_DATABASE_URL) {
    console.error("[auth] BYRGI_AUTH_DATABASE_URL is not set; sign-in will not work.");
    return;
  }
  const secret = process.env.BETTER_AUTH_SECRET ?? "";
  if (secret.length < 32 || secret === "change-me") {
    // Sessions signed with a weak or missing secret can be forged; refuse to start.
    const msg = "[auth] BETTER_AUTH_SECRET must be a random value of at least 32 characters (openssl rand -base64 32).";
    if (process.env.NODE_ENV === "production") throw new Error(msg);
    console.error(msg);
  }
  console.log(`[auth] dashboard URL: ${process.env.BETTER_AUTH_URL ?? "http://localhost:3000"} (BYRGI_WEB_PUBLIC_URL); sign-in is accepted only from this origin.`);

  // Retry while Postgres starts.
  for (let attempt = 1; ; attempt++) {
    try {
      await pool.query(`CREATE SCHEMA IF NOT EXISTS ${AUTH_SCHEMA}`);
      break;
    } catch (e) {
      if (attempt >= 30) throw e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  const { toBeCreated, toBeAdded, runMigrations } = await getMigrations(auth.options);
  if (toBeCreated.length || toBeAdded.length) {
    console.log(`[auth] migrating: create ${toBeCreated.map((t) => t.table).join(", ") || "-"}; alter ${toBeAdded.map((t) => t.table).join(", ") || "-"}`);
    await runMigrations();
  }

  // First start: create the admin from BYRGI_ADMIN_EMAIL and BYRGI_DASHBOARD_PASSWORD.
  const { rows } = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM "user"`);
  if (Number(rows[0].n) > 0) return;
  const email = (process.env.BYRGI_ADMIN_EMAIL || "admin@byrgi.local").toLowerCase();
  const password = process.env.BYRGI_DASHBOARD_PASSWORD;
  if (!password || password === "change-me" || password.length < 12 || password.length > 128) {
    console.error("[auth] no users exist and BYRGI_DASHBOARD_PASSWORD is not set to a usable password (12-128 characters, not change-me); cannot create the first admin. Set it (scripts/setup-env.sh generates one) and restart.");
    return;
  }
  await auth.api.createUser({ body: { email, password, name: "Admin", role: "admin" } });
  console.log(`[auth] created the first admin: ${email} (password: BYRGI_DASHBOARD_PASSWORD). Change it and turn on two-step verification on the Account page.`);
}
