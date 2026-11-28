import "server-only";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth, type Session } from "@/lib/auth";
import { roleCan, type Permission } from "@/lib/permissions";

/** The signed-in user's session, verified against the database (once per request). */
export const getSession = cache(async (): Promise<Session | null> => {
  return auth.api.getSession({ headers: await headers() });
});

/** For pages and layouts: the session, or a redirect to the sign-in page. */
export async function requireSession(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  return session;
}

export class ForbiddenError extends Error {
  constructor(message = "You do not have permission to do this.") {
    super(message);
  }
}

/**
 * For server actions and route handlers: throws unless the signed-in user's
 * role grants the permission. Every mutating action calls this first; hiding
 * a button in the UI is never the check.
 */
export async function requirePermission(permission: Permission): Promise<Session> {
  const session = await getSession();
  if (!session) throw new ForbiddenError("Your session has expired. Sign in again.");
  if (!roleCan(session.user.role, permission)) throw new ForbiddenError();
  return session;
}

/** For pages: render a 403 state instead of throwing. */
export async function can(permission: Permission): Promise<boolean> {
  const session = await getSession();
  return !!session && roleCan(session.user.role, permission);
}

/** For admin-only pages. */
export async function requireAdminPage(): Promise<Session> {
  const session = await requireSession();
  if (!roleCan(session.user.role, { user: ["list"] })) redirect("/");
  return session;
}
