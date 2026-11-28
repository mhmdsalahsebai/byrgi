import { Plus } from "lucide-react";
import { Brand } from "@/components/Brand";
import { MobileNav } from "@/components/shell/MobileNav";
import { SidebarNav, type NavGroup } from "@/components/shell/SidebarNav";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { UserMenu } from "@/components/shell/UserMenu";
import { ButtonLink, Notice } from "@/components/ui";
import { requireSession } from "@/lib/authz";
import { roleCan } from "@/lib/permissions";

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const { user } = session;
  const role = user.role ?? "viewer";
  const groups: NavGroup[] = [
    { title: "Workspace", items: [
      { href: "/", label: "Overview" }, { href: "/projects", label: "Projects" },
      { href: "/services", label: "Services" }, { href: "/models", label: "Models" },
    ] },
    { title: "AI", items: [
      { href: "/playground", label: "Playground" }, { href: "/mcp", label: "Tools" }, { href: "/usage", label: "Usage" },
    ] },
    { title: "Infrastructure", items: [{ href: "/servers", label: "Servers" }] },
    { title: "Account", items: [
      { href: "/account", label: "Settings" },
      ...(roleCan(role, { user: ["list"] }) ? [{ href: "/users", label: "Users" }] : []),
    ] },
  ];
  const impersonating = !!(session.session as { impersonatedBy?: string | null }).impersonatedBy;

  return (
    <div className="min-h-screen lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-border bg-surface lg:flex">
        <div className="flex h-16 items-center px-5"><Brand /></div>
        <div className="flex-1 overflow-y-auto px-3 py-4"><SidebarNav groups={groups} /></div>
        <div className="p-4"><ThemeToggle /></div>
      </aside>

      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-surface/90 px-4 backdrop-blur sm:px-6">
        <MobileNav groups={groups} footer={<ThemeToggle />} />
        <div className="lg:hidden"><Brand /></div>
        <div className="flex-1" />
        {roleCan(role, { service: ["deploy"] }) && (
          <ButtonLink href="/services/new" size="sm"><Plus className="size-3.5" aria-hidden /> Deploy</ButtonLink>
        )}
        <UserMenu name={user.name} email={user.email} role={role} impersonating={impersonating} />
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-8 pb-16 sm:px-6">
        {impersonating && <Notice tone="warning">You are signed in as {user.email} (impersonation). Use the user menu to go back.</Notice>}
        {children}
      </main>
    </div>
  );
}
