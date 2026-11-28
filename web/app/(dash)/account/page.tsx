import { AccountSettings } from "@/components/account/AccountSettings";
import { PageHeader } from "@/components/ui";
import { requireSession } from "@/lib/authz";

export const dynamic = "force-dynamic";
export const metadata = { title: "Account · Byrgi" };

export default async function AccountPage() {
  const { user } = await requireSession();
  return (
    <>
      <PageHeader title="Account settings" description="Your profile, password, two-step authentication, API keys and signed-in devices." />
      <AccountSettings me={{
        id: user.id, name: user.name, email: user.email, emailVerified: user.emailVerified, role: user.role ?? "viewer",
        twoFactorEnabled: !!user.twoFactorEnabled, createdAt: new Date(user.createdAt).toISOString(),
      }} />
    </>
  );
}
