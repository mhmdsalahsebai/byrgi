import { headers } from "next/headers";
import { AddUserButton, UsersAdmin, type UserRow } from "@/components/account/UsersAdmin";
import { PageHeader } from "@/components/ui";
import { auth } from "@/lib/auth";
import { requireAdminPage } from "@/lib/authz";

export const dynamic = "force-dynamic";
export const metadata = { title: "Users · Byrgi" };

export default async function UsersPage() {
  const session = await requireAdminPage();
  const res = await auth.api.listUsers({ headers: await headers(), query: { limit: 500, sortBy: "createdAt", sortDirection: "asc" } });
  const users: UserRow[] = res.users.map((u) => {
    const x = u as typeof u & { role?: string; banned?: boolean; banReason?: string | null; twoFactorEnabled?: boolean };
    return {
      id: x.id, name: x.name, email: x.email, role: x.role ?? "viewer", banned: !!x.banned, banReason: x.banReason ?? null,
      twoFactorEnabled: !!x.twoFactorEnabled, createdAt: new Date(x.createdAt).toISOString(),
    };
  });
  return (
    <>
      <PageHeader title="Users" description="Who can sign in to this dashboard and what their role lets them do. Admins manage users; operators deploy and operate; viewers can only look."
        actions={<AddUserButton />} />
      <UsersAdmin users={users} meId={session.user.id} />
    </>
  );
}
