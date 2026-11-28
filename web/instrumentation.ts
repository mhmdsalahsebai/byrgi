// Runs once when the Next.js server starts: creates the auth schema, applies
// better-auth migrations and creates the first admin account.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { bootstrapAuth } = await import("./lib/auth-bootstrap");
    await bootstrapAuth();
  }
}
