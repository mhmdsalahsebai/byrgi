// Roles and permissions for the dashboard, shared by the server (better-auth
// admin plugin, server actions, API routes) and the browser (hiding controls).
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, userAc } from "better-auth/plugins/admin/access";

export const statement = {
  ...defaultStatements,
  service: ["deploy", "manage"], // manage = redeploy, stop, delete
  server: ["add", "purge"],
  project: ["create", "secrets", "keys"],
  tools: ["allow"],
  playground: ["chat"],
} as const;

export const ac = createAccessControl(statement);

const operatorStatements = {
  service: ["deploy", "manage"],
  server: ["add", "purge"],
  project: ["create", "secrets", "keys"],
  tools: ["allow"],
  playground: ["chat"],
} as const;

/** Read-only access to the dashboard. */
export const viewer = ac.newRole({ ...userAc.statements });
/** Deploys and operates services; cannot manage users. */
export const operator = ac.newRole({ ...userAc.statements, ...operatorStatements });
/** Everything, including users, roles, bans and sessions. */
export const admin = ac.newRole({ ...adminAc.statements, ...operatorStatements });

export const roles = { admin, operator, viewer };
export type Role = keyof typeof roles;
export const ROLES: { value: Role; label: string; about: string }[] = [
  { value: "admin", label: "Admin", about: "Everything, including users and roles" },
  { value: "operator", label: "Operator", about: "Deploy and operate services, keys, secrets and tools" },
  { value: "viewer", label: "Viewer", about: "Read-only" },
];

export type Permission = { [K in keyof typeof operatorStatements]?: (typeof operatorStatements)[K][number][] } & {
  user?: (typeof statement.user)[number][];
};

/** Synchronous check against the static role table (no DB round trip). */
export function roleCan(role: string | null | undefined, permission: Permission): boolean {
  const names = (role ?? "viewer").split(",").map((r) => r.trim()) as Role[];
  return names.some((r) => roles[r]?.authorize(permission as never).success);
}
