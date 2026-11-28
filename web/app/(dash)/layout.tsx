import { Plus } from "lucide-react";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Brand } from "@/components/Brand";
import { MobileNav } from "@/components/shell/MobileNav";
import { SidebarNav, type NavGroup, type NavProject } from "@/components/shell/SidebarNav";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { UserMenu } from "@/components/shell/UserMenu";
import { ButtonLink, Notice } from "@/components/ui";
import { api, type Project } from "@/lib/api";
import { requireSession } from "@/lib/authz";
import { roleCan } from "@/lib/permissions";

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const { user } = session;
  const role = user.role ?? "viewer";
  const [projects, jar] = await Promise.all([api<Project[]>("/api/v1/projects"), cookies()]);
  const lastProject = jar.get("byrgi_project")?.value;
  const navProjects: NavProject[] = projects.map((p) => ({ slug: p.slug, name: p.name, environments: p.environments }));
  // Project pages (services, models, keys, ...) come from the project switcher;
  // these are workspace-wide.
  const groups: NavGroup[] = [
    { title: "Workspace", items: [
      { href: "/", label: "Overview", icon: "overview" },
      { href: "/projects", label: "All projects", icon: "projects", exact: true },
      { href: "/servers", label: "Servers", icon: "servers" },
      { href: "/usage", label: "Usage", icon: "usage" },
    ] },
    { title: "Account", items: [
      { href: "/account", label: "Settings", icon: "account" },
      ...(roleCan(role, { user: ["list"] }) ? [{ href: "/users", label: "Users", icon: "users" as const }] : []),
    ] },
  ];
  const nav = {
    groups, projects: navProjects, lastProject,
    canChat: roleCan(role, { playground: ["chat"] }), canCreate: roleCan(role, { project: ["create"] }),
  };
  const impersonating = !!(session.session as { impersonatedBy?: string | null }).impersonatedBy;

  return (
    <div className="min-h-screen bg-shell lg:h-screen lg:py-2 lg:pr-2 lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col lg:flex">
        <div className="flex h-16 items-center px-6"><Brand /></div>
        <div className="flex-1 overflow-y-auto px-4 pt-2 pb-4"><Suspense><SidebarNav {...nav} /></Suspense></div>
        <div className="px-4 pb-4"><ThemeToggle /></div>
      </aside>

      <div className="flex min-h-screen flex-col bg-bg lg:h-full lg:min-h-0 lg:overflow-y-auto lg:rounded-card lg:border lg:border-border lg:shadow-card">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-border bg-bg/85 px-4 backdrop-blur-md sm:px-8">
          <Suspense><MobileNav nav={nav} footer={<ThemeToggle />} /></Suspense>
          <div className="lg:hidden"><Brand /></div>
          <div className="flex-1" />
          {roleCan(role, { service: ["deploy"] }) && (
            <ButtonLink href="/services/new" size="sm"><Plus className="size-3.5" aria-hidden /> Deploy</ButtonLink>
          )}
          <UserMenu name={user.name} email={user.email} role={role} impersonating={impersonating} />
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-10 pb-16 sm:px-8">
          {impersonating && <Notice tone="warning">You are signed in as {user.email} (impersonation). Use the user menu to go back.</Notice>}
          {children}
        </main>
      </div>
    </div>
  );
}
