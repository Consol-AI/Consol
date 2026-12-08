"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Briefcase,
  Cable,
  Crosshair,
  Cpu,
  Database,
  GitBranch,
  Home,
  LayoutDashboard,
  Plus,
  Users,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { NavPending } from "@/components/nav-pending";
import {
  SidebarSessions,
  type SessionNavItem,
} from "@/components/session-nav";
import { SignOutButton } from "@/components/sign-out-button";
import { buttonVariants } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  WorkspaceSwitcher,
  type WorkspaceOption,
} from "@/components/workspace/workspace-switcher";
import { cn } from "@/lib/utils";

const NAV: {
  href: string;
  label: string;
  icon: typeof Home;
  exact?: boolean;
}[] = [
  { href: "/app", label: "Home", icon: Home, exact: true },
  { href: "/app/workspace", label: "Workspace", icon: LayoutDashboard },
  { href: "/app/targets", label: "Targets", icon: Crosshair },
  { href: "/app/work", label: "Work", icon: Briefcase },
  { href: "/app/flows", label: "Flows", icon: GitBranch },
  { href: "/app/knowledge", label: "Knowledge", icon: BookOpen },
  { href: "/app/facts", label: "Facts", icon: Database },
  { href: "/app/models", label: "Models", icon: Cpu },
  { href: "/app/connectors", label: "Connectors", icon: Cable },
  { href: "/app/teammates", label: "Teammates", icon: Users },
];

function workspaceHue(name: string) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return 210 + (hash % 120);
}

export function AppSidebar({
  orgName,
  viewerName,
  canSignOut = false,
  sessions = [],
  activeWorkspace,
  workspaces = [],
}: {
  orgName: string;
  viewerName: string;
  canSignOut?: boolean;
  sessions?: SessionNavItem[];
  activeWorkspace?: { id: string; name: string } | null;
  workspaces?: WorkspaceOption[];
}) {
  const pathname = usePathname();
  const initials = viewerName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const workspaceName = activeWorkspace?.name ?? orgName;
  const hue = workspaceHue(workspaceName);

  return (
    <aside className="console-sidebar flex w-[248px] shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex flex-col gap-3 px-3 pb-3 pt-3.5">
        <div className="flex items-center gap-2 px-1">
          <Link
            href="/app"
            prefetch
            className="group flex min-w-0 flex-1 items-center gap-2.5"
          >
            <BrandMark className="size-7 transition group-hover:opacity-90" />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold tracking-tight text-foreground">
                Consol
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {orgName}
              </span>
            </span>
          </Link>
          <Link
            href="/app/work/new"
            prefetch
            aria-label="Start flow"
            className={cn(buttonVariants({ size: "icon-sm" }), "shrink-0")}
          >
            <Plus className="size-3.5" aria-hidden />
          </Link>
        </div>

        {activeWorkspace ? (
          <WorkspaceSwitcher
            compact
            activeId={activeWorkspace.id}
            activeName={activeWorkspace.name}
            workspaces={
              workspaces.length > 0
                ? workspaces
                : [
                    {
                      id: activeWorkspace.id,
                      name: activeWorkspace.name,
                      setupStatus: "ready",
                    },
                  ]
            }
            avatarHue={hue}
          />
        ) : null}
      </div>

      <Separator />

      <nav className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2.5 py-3">
        <div className="flex flex-col gap-0.5">
          <p className="mb-1 px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--console-faint)]">
            Space
          </p>
          {NAV.map((item) => {
            const isHome = Boolean(item.exact) && pathname === "/app";
            const isActive =
              isHome ||
              (!item.exact &&
                item.href.startsWith("/app/") &&
                (pathname === item.href ||
                  pathname.startsWith(`${item.href}/`)));
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                prefetch
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13px] transition-colors",
                  isActive
                    ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "size-[15px] shrink-0",
                    isActive ? "text-primary" : "opacity-70",
                  )}
                  aria-hidden
                />
                {item.label}
                <NavPending />
              </Link>
            );
          })}
        </div>

        <SidebarSessions sessions={sessions} />
      </nav>

      <Separator />

      <div className="px-2.5 py-2.5">
        <div className="flex items-center gap-2.5 rounded-md px-2 py-1.5">
          <div className="flex size-7 items-center justify-center rounded-md bg-muted text-[10px] font-semibold text-foreground">
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12px] font-medium text-foreground">
              {viewerName}
            </p>
            <p className="truncate text-[11px] text-muted-foreground">
              Signed in
            </p>
          </div>
          {canSignOut ? <SignOutButton /> : null}
        </div>
      </div>
    </aside>
  );
}
