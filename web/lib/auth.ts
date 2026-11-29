import "server-only";

import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { admin, jwt, twoFactor } from "better-auth/plugins";
import { apiKey } from "@better-auth/api-key";
import { mcp } from "@better-auth/mcp";
import { Pool } from "pg";
import { ac, roles } from "@/lib/permissions";

// Dashboard authentication (better-auth). Accounts, sessions, 2FA secrets,
// API keys and OAuth clients live in the "auth" schema of the Byrgi database,
// separate from the control plane's tables.
export const AUTH_SCHEMA = "auth";
export const COOKIE_PREFIX = "byrgi";

const baseURL = (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, "");
export const MCP_RESOURCE = `${baseURL}/api/mcp`;

const globalForPool = globalThis as unknown as { byrgiAuthPool?: Pool };
export const pool =
  globalForPool.byrgiAuthPool ??
  new Pool({
    connectionString: process.env.BYRGI_AUTH_DATABASE_URL,
    options: `-c search_path=${AUTH_SCHEMA}`,
    max: 10,
  });
if (process.env.NODE_ENV !== "production") globalForPool.byrgiAuthPool = pool;

export const auth = betterAuth({
  appName: "Byrgi",
  baseURL,
  // `next build` evaluates this module without runtime env; the placeholder never signs anything.
  secret: process.env.BETTER_AUTH_SECRET ?? (process.env.NEXT_PHASE === "phase-production-build" ? "build-only-placeholder-secret-0123456789" : undefined),
  database: pool,
  trustedOrigins: (process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  // The JWT plugin's /token route would mint session JWTs signed with the
  // same key as OAuth access tokens; MCP clients must use the OAuth flow.
  disabledPaths: ["/token"],

  emailAndPassword: {
    enabled: true,
    disableSignUp: true, // admins create accounts on the Users page
    minPasswordLength: 12,
    maxPasswordLength: 128,
    revokeSessionsOnPasswordReset: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
    freshAge: 60 * 15, // sensitive changes need a sign-in within 15 minutes
    cookieCache: { enabled: true, maxAge: 60 },
  },
  user: {
    changeEmail: { enabled: false },
    deleteUser: { enabled: false },
    // Dashboard preferences: the project opened on sign-in, and whether the
    // welcome dialog was finished or skipped.
    additionalFields: {
      defaultProject: { type: "string", required: false, input: true },
      onboarded: { type: "boolean", required: false, defaultValue: false, input: true },
    },
  },
  rateLimit: {
    enabled: true,
    storage: "database",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 5 },
      "/two-factor/verify-totp": { window: 60, max: 5 },
      "/two-factor/verify-backup-code": { window: 60, max: 5 },
      "/change-password": { window: 60, max: 5 },
    },
  },
  advanced: {
    cookiePrefix: COOKIE_PREFIX,
    useSecureCookies: baseURL.startsWith("https://"),
    // Client IP for rate limits. Next.js fills X-Forwarded-For from the socket
    // only when the request has none, and the bundled proxy (Caddy) replaces
    // whatever a client sends, so the header holds the real address. A proxy
    // that passes client headers through would let callers pick their IP.
    // X-Real-IP is not used: proxies forward it from clients unchanged.
    ipAddress: { ipAddressHeaders: ["x-forwarded-for"] },
  },

  plugins: [
    // Roles and permissions (lib/permissions.ts), bans, impersonation, session control.
    admin({ ac, roles, defaultRole: "viewer", adminRoles: ["admin"], impersonationSessionDuration: 60 * 30 }),
    // TOTP two-step verification with backup codes.
    twoFactor({ issuer: "Byrgi" }),
    // Personal API keys for the dashboard API (/api/chat), scoped by permissions.
    apiKey({
      defaultPrefix: "byrgi_",
      enableMetadata: true,
      apiKeyHeaders: ["x-api-key"],
      rateLimit: { enabled: true, timeWindow: 60_000, maxRequests: 60 },
      permissions: { defaultPermissions: { playground: ["chat"] } },
    }),
    // OAuth 2.1 authorization server for MCP clients connecting to /api/mcp.
    jwt({ disableSettingJwtHeader: true }),
    mcp({
      loginPage: "/login",
      consentPage: "/consent",
      resource: MCP_RESOURCE,
      scopes: ["openid", "profile", "email", "offline_access", "byrgi:read", "byrgi:chat"],
      // MCP clients register themselves (RFC 7591). Every token still needs
      // a signed-in user and their explicit consent.
      allowDynamicClientRegistration: true,
      allowUnauthenticatedClientRegistration: true,
      // CLI clients (Claude Code, Cursor, ...) register http://localhost callbacks
      // without declaring themselves "native"; loopback never leaves the machine.
      allowInsecureRedirectUri: (url) => ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname),
    }),
    nextCookies(), // must be last: lets server actions set auth cookies
  ],
});

export type Session = typeof auth.$Infer.Session;
