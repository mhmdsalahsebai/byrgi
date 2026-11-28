import { getMigrations } from "better-auth/db/migration";
import { AUTH_SCHEMA, auth, pool } from "@/lib/auth";

export async function bootstrapAuth() {
  if (!process.env.BYRGI_AUTH_DATABASE_URL) {
    console.error("[auth] BYRGI_AUTH_DATABASE_URL is not set; sign-in will not work.");
    return;
  }
  if (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32) {
    console.error("[auth] BETTER_AUTH_SECRET must be at least 32 characters.");
  }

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
  if (!password) {
    console.error("[auth] no users exist and BYRGI_DASHBOARD_PASSWORD is not set; cannot create the first admin.");
    return;
  }
  await auth.api.createUser({ body: { email, password, name: "Admin", role: "admin" } });
  console.log(`[auth] created the first admin: ${email} (password: BYRGI_DASHBOARD_PASSWORD). Change it on the Account page.`);
}
