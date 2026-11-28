"use client";

import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { Button, Checkbox, ErrorText, Field, Input } from "@/components/ui";

type Step = "password" | "totp" | "backup";

function safeNext(): string {
  const next = new URLSearchParams(window.location.search).get("next") ?? "/";
  // Only same-origin paths; never "//evil.com" or "https://...".
  return next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

// Follows the OAuth redirect when signing in for an MCP client, else goes to ?next.
function finish(data: unknown) {
  const d = data as { redirect?: boolean; url?: string } | null;
  window.location.href = d?.redirect && d.url ? d.url : safeNext();
}

export function SignInForm() {
  const [step, setStep] = useState<Step>("password");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function run(fn: () => Promise<{ data: unknown; error: { message?: string; status?: number } | null }>) {
    setPending(true);
    setError("");
    const { data, error } = await fn();
    setPending(false);
    if (error) {
      setError(error.status === 429 ? "Too many attempts. Wait a minute and try again." : error.message || "Sign-in failed.");
      return;
    }
    if ((data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
      setStep("totp");
      return;
    }
    finish(data);
  }

  if (step !== "password") {
    return (
      <form className="flex flex-col gap-5" onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const code = String(f.get("code") ?? "").trim();
        const trustDevice = f.get("trust") === "on";
        run(() => step === "totp"
          ? authClient.twoFactor.verifyTotp({ code, trustDevice })
          : authClient.twoFactor.verifyBackupCode({ code, trustDevice }));
      }}>
        <div>
          <h1>Two-step verification</h1>
          <p className="mt-3 mb-2 text-base text-fg-muted">
            {step === "totp" ? "Enter the 6-digit code from your authenticator app." : "Enter one of your backup codes. Each code works once."}
          </p>
        </div>
        <Field label={step === "totp" ? "Authentication code" : "Backup code"}>
          <Input name="code" autoFocus required autoComplete="one-time-code"
            inputMode={step === "totp" ? "numeric" : "text"} pattern={step === "totp" ? "[0-9]{6}" : undefined} placeholder={step === "totp" ? "123456" : ""} />
        </Field>
        <Checkbox name="trust" label="Trust this device for 30 days" />
        <ErrorText>{error}</ErrorText>
        <Button disabled={pending}>{pending ? "Verifying…" : "Verify"}</Button>
        <Button type="button" variant="ghost" onClick={() => { setError(""); setStep(step === "totp" ? "backup" : "totp"); }}>
          {step === "totp" ? "Use a backup code instead" : "Use the authenticator app instead"}
        </Button>
      </form>
    );
  }

  return (
    <form className="flex flex-col gap-5" onSubmit={(e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      run(() => authClient.signIn.email({
        email: String(f.get("email") ?? "").trim(),
        password: String(f.get("password") ?? ""),
        rememberMe: f.get("remember") === "on",
      }));
    }}>
      <div>
        <h1>Sign in</h1>
        <p className="mt-3 mb-2 text-base text-fg-muted">Manage models, agents and tools on your own servers.</p>
      </div>
      <Field label="Email">
        <Input name="email" type="email" autoComplete="username" autoFocus required placeholder="you@example.com" />
      </Field>
      <Field label="Password">
        <Input name="password" type="password" autoComplete="current-password" required />
      </Field>
      <Checkbox name="remember" label="Keep me signed in" defaultChecked />
      <ErrorText>{error}</ErrorText>
      <Button disabled={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
    </form>
  );
}
