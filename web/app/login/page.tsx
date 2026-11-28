import { Logo } from "@/components/Brand";
import { SignInForm } from "@/components/auth/SignInForm";

export const metadata = { title: "Sign in · Byrgi" };

export default function LoginPage() {
  return (
    <div className="grid min-h-screen place-items-center bg-subtle px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <Logo className="size-9" />
          <span className="text-xl font-semibold tracking-tight">Byrgi</span>
        </div>
        <div className="rounded-lg border border-border bg-surface p-6 shadow-card">
          <SignInForm />
        </div>
        <p className="mt-4 text-center text-xs text-fg-subtle">Accounts are created by an admin on the Users page.</p>
      </div>
    </div>
  );
}
