import { RocketLaunch } from "@phosphor-icons/react/ssr";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { Brand } from "@/components/Brand";
import { MobileNav } from "@/components/shell/MobileNav";
import { ProjectSwitcher, SidebarNav, type NavGroup, type NavProject } from "@/components/shell/SidebarNav";
import { ThemeToggle } from "@/components/shell/ThemeToggle";
import { UserMenu } from "@/components/shell/UserMenu";
import { Notice } from "@/components/ui";
import { EnvSelect } from "@/components/shell/EnvSelect";
import { IconLink } from "@/components/shell/IconButton";
import { Onboarding } from "@/components/shell/Onboarding";
import { PlaygroundLink } from "@/components/shell/PlaygroundLink";
import { api, type Project } from "@/lib/api";
import { requireSession } from "@/lib/authz";
import { roleCan } from "@/lib/permissions";
import { selectedProject } from "@/lib/project";

export default async function DashLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const { user } = session;
  const role = user.role ?? "viewer";
  const [projects, jar] = await Promise.all([api<Project[]>("/api/v1/projects"), cookies()]);
  // Workspace pages show the last project used, else the user's default.
  const lastProject = selectedProject(projects, { last: jar.get("byrgi_project")?.value, preferred: user.defaultProject })?.slug;
  const navProjects: NavProject[] = projects.map((p) => ({ slug: p.slug, name: p.name, environments: p.environments, isDefault: p.slug === user.defaultProject }));
  // Project pages (services, models, keys, usage, ...) come from the project
  // switcher; these are workspace-wide.
  const groups: NavGroup[] = [
    { title: "Workspace", items: [
      { href: "/projects", label: "All projects", icon: "projects", exact: true },
      { href: "/servers", label: "Servers", icon: "servers" },
    ] },
    { title: "Account", items: [
      { href: "/account", label: "Settings", icon: "account" },
      ...(roleCan(role, { user: ["list"] }) ? [{ href: "/users", label: "Users", icon: "users" as const }] : []),
    ] },
  ];
  const nav = {
    groups, projects: navProjects, lastProject,
    canChat: roleCan(role, { playground: ["chat"] }), canCreate: roleCan(role, { project: ["create"] }),
    canDeploy: roleCan(role, { service: ["deploy"] }),
  };
  const switcher = { projects: navProjects, lastProject, canCreate: nav.canCreate };
  const impersonating = !!(session.session as { impersonatedBy?: string | null }).impersonatedBy;
  // Welcome dialog until the user finishes or skips it: create the first
  // project, or pick the default one. Nothing to offer a viewer without projects.
  const onboarding = !user.onboarded && !impersonating && (projects.length > 0 || nav.canCreate);

  // Sidebar on the soft underlay (account menu at its foot), a hairline
  // between it and the content, and a hairline under the top bar.
  const userMenu = <UserMenu name={user.name} email={user.email} role={role} impersonating={impersonating} />;
  return (
    <div className="min-h-screen bg-bg lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-border bg-bg lg:flex">
        <div className="flex h-16 shrink-0 items-center gap-2 pr-3 pl-5">
          <Brand />
          <div className="flex-1" />
          <Suspense><ProjectSwitcher {...switcher} /></Suspense>
        </div>
        <div className="flex-1 overflow-y-auto px-4 pt-2 pb-4"><Suspense><SidebarNav {...nav} /></Suspense></div>
        <div className="border-t border-border p-3">{userMenu}</div>
      </aside>

      <div className="flex min-h-screen flex-col bg-bg">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-2 border-b border-border bg-bg/90 px-4 backdrop-blur-md sm:px-6">
          <Suspense><MobileNav nav={nav} footer={userMenu} /></Suspense>
          <div className="lg:hidden"><Brand /></div>
          <Suspense><EnvSelect projects={navProjects} lastProject={lastProject} /></Suspense>
          <div className="flex-1" />
          <ThemeToggle />
          {nav.canChat && <Suspense><PlaygroundLink projects={navProjects} lastProject={lastProject} /></Suspense>}
          {nav.canDeploy && (
            <IconLink href="/services/new" label="Deploy"><RocketLaunch className="size-5" aria-hidden /></IconLink>
          )}
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-8 pb-16 sm:px-8">
          {impersonating && <Notice tone="warning">You are signed in as {user.email} (impersonation). Use the account menu to go back.</Notice>}
          {children}
        </main>
        {onboarding && <Onboarding name={user.name} projects={navProjects} canCreate={nav.canCreate} canDeploy={nav.canDeploy} />}
      </div>
    </div>
  );
}
