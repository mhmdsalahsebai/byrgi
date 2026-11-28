import { Logo } from "@/components/Brand";
import { SignInForm } from "@/components/auth/SignInForm";

export const metadata = { title: "Sign in · Byrgi" };

export default function LoginPage() {
  return (
    <div className="grid min-h-screen place-items-center bg-shell px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <Logo className="size-9" />
          <span className="font-display text-2xl font-extrabold tracking-tight">Byrgi</span>
        </div>
        <div className="ds-frame relative rounded-card border border-border bg-surface p-8 shadow-card">
          <SignInForm />
        </div>
        <p className="mt-4 text-center text-xs text-fg-subtle">Accounts are created by an admin on the Users page.</p>
      </div>
    </div>
  );
}
