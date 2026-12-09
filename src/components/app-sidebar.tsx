"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Cable,
  Cpu,
  Home,
  MessagesSquare,
  Plus,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { NavPending } from "@/components/nav-pending";
import {
  SidebarSessions,
  type SessionNavItem,
} from "@/components/session-nav";
import { SignOutButton } from "@/components/sign-out-button";
import { Separator } from "@/components/ui/separator";
import { ProjectTree } from "@/components/workspace/space-tree";
import type { WorkspaceOption } from "@/components/workspace/workspace-switcher";
import { cn } from "@/lib/utils";

const TOP_LINKS: {
  href: string;
  label: string;
  icon: typeof Home;
  exact?: boolean;
}[] = [
  { href: "/app", label: "Home", icon: Home, exact: true },
  { href: "/app/sessions", label: "Sessions", icon: MessagesSquare },
  { href: "/app/new", label: "New", icon: Plus },
];

const FOOTER_LINKS: {
  href: string;
  label: string;
  icon: typeof Cable;
}[] = [
  { href: "/app/connectors", label: "Connectors", icon: Cable },
  { href: "/app/models", label: "Models", icon: Cpu },
];

function linkActive(pathname: string, href: string, exact?: boolean) {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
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
  activeWorkspace?: {
    id: string;
    name: string;
    setupStatus?: string;
  } | null;
  workspaces?: WorkspaceOption[];
}) {
  const pathname = usePathname();
  const initials = viewerName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const projects: WorkspaceOption[] =
    workspaces.length > 0
      ? workspaces
      : activeWorkspace
        ? [
            {
              id: activeWorkspace.id || "draft",
              name: activeWorkspace.name,
              setupStatus: activeWorkspace.setupStatus || "none",
            },
          ]
        : [
            {
              id: "draft",
              name: orgName,
              setupStatus: "none",
            },
          ];

  const activeId = activeWorkspace?.id
    ? activeWorkspace.id
    : projects[0]?.id ?? null;

  return (
    <aside className="console-sidebar flex w-[280px] shrink-0 flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2.5 px-4 pb-2 pt-4">
        <Link
          href="/app"
          prefetch
          aria-label="Consol"
          className="grid size-8 place-items-center rounded-lg hover:bg-muted"
        >
          <BrandMark className="size-7" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold tracking-tight text-foreground">
            {orgName}
          </p>
          <p className="truncate text-[11px] text-muted-foreground">
            {activeWorkspace?.name
              ? `Project · ${activeWorkspace.name}`
              : "Projects hold goals, connectors, and targets"}
          </p>
        </div>
      </div>

      <nav className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pb-3 pt-2">
        <div className="flex flex-col gap-0.5">
          {TOP_LINKS.map((item) => {
            const Icon = item.icon;
            const active = linkActive(pathname, item.href, item.exact);
            return (
              <Link
                key={item.label}
                href={item.href}
                prefetch
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13px] transition-colors",
                  active
                    ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "size-[15px] shrink-0",
                    active ? "text-foreground" : "opacity-70",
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

        <Separator className="mx-1" />

        <ProjectTree activeId={activeId} spaces={projects} />

        <div className="mt-auto flex flex-col gap-0.5 border-t border-border pt-3">
          {FOOTER_LINKS.map((item) => {
            const Icon = item.icon;
            const active = linkActive(pathname, item.href);
            return (
              <Link
                key={item.label}
                href={item.href}
                prefetch
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-[7px] text-[13px] transition-colors",
                  active
                    ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "size-[15px] shrink-0",
                    active ? "text-foreground" : "opacity-70",
                  )}
                  aria-hidden
                />
                {item.label}
                <NavPending />
              </Link>
            );
          })}
          <div className="mt-2 flex items-center gap-2 px-2.5 py-1.5">
            <div
              className="grid size-7 place-items-center rounded-full bg-zinc-900 text-[10px] font-semibold text-white"
              title={viewerName}
            >
              {initials}
            </div>
            <p className="min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
              {viewerName}
            </p>
            {canSignOut ? <SignOutButton /> : null}
          </div>
        </div>
      </nav>
    </aside>
  );
}
