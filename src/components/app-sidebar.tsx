"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Cable,
  Cpu,
  Home,
  MessagesSquare,
  Plus,
  Sparkles,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { NavPending } from "@/components/nav-pending";
import {
  SidebarSessions,
  type SessionNavItem,
} from "@/components/session-nav";
import { SignOutButton } from "@/components/sign-out-button";
import { Separator } from "@/components/ui/separator";
import { FavoritesNav } from "@/components/workspace/favorites-nav";
import {
  SpaceTree,
  type SpaceTreeCounts,
} from "@/components/workspace/space-tree";
import type { WorkspaceOption } from "@/components/workspace/workspace-switcher";
import { cn } from "@/lib/utils";

const RAIL: {
  href: string;
  label: string;
  icon: typeof Home;
  match: (pathname: string) => boolean;
}[] = [
  {
    href: "/app",
    label: "Home",
    icon: Home,
    match: (pathname) => pathname === "/app",
  },
  {
    href: "/app/new",
    label: "New",
    icon: Plus,
    match: (pathname) =>
      pathname === "/app/new" || pathname.startsWith("/app/new/"),
  },
  {
    href: "/app/sessions",
    label: "AI",
    icon: Sparkles,
    match: (pathname) => pathname.startsWith("/app/sessions"),
  },
  {
    href: "/app/connectors",
    label: "Connect",
    icon: Cable,
    match: (pathname) => pathname.startsWith("/app/connectors"),
  },
  {
    href: "/app/models",
    label: "Models",
    icon: Cpu,
    match: (pathname) => pathname.startsWith("/app/models"),
  },
];

const HOME_LINKS: {
  href: string;
  label: string;
  icon: typeof Home;
  exact?: boolean;
}[] = [
  { href: "/app/new", label: "New", icon: Plus },
  { href: "/app", label: "Home", icon: Home, exact: true },
  { href: "/app/sessions", label: "Sessions", icon: MessagesSquare },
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
  spaceCounts,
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
  spaceCounts?: SpaceTreeCounts;
}) {
  const pathname = usePathname();
  const initials = viewerName
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const spaces: WorkspaceOption[] =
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
    : spaces[0]?.id ?? null;

  return (
    <aside className="console-sidebar flex shrink-0">
      {/* ClickUp-style icon rail */}
      <div className="flex w-[52px] flex-col items-center gap-1 border-r border-border bg-[#2a2e37] py-3 text-white">
        <Link
          href="/app"
          prefetch
          aria-label="Consol"
          className="mb-2 grid size-9 place-items-center rounded-lg hover:bg-white/10"
        >
          <BrandMark className="size-7" />
        </Link>
        {RAIL.map((item) => {
          const Icon = item.icon;
          const active = item.match(pathname);
          return (
            <Link
              key={item.label}
              href={item.href}
              prefetch
              title={item.label}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "grid size-9 place-items-center rounded-lg transition-colors",
                active
                  ? "bg-white/15 text-white"
                  : "text-white/65 hover:bg-white/10 hover:text-white",
              )}
            >
              <Icon className="size-4" aria-hidden />
            </Link>
          );
        })}
        <div className="mt-auto flex flex-col items-center gap-1 px-1">
          <div
            className="grid size-8 place-items-center rounded-md bg-white/10 text-[10px] font-semibold text-white"
            title={viewerName}
          >
            {initials}
          </div>
          {canSignOut ? (
            <SignOutButton className="text-white/60 hover:bg-white/10 hover:text-white" />
          ) : null}
        </div>
      </div>

      {/* Contextual sidebar: Home shortcuts + AI + Spaces tree */}
      <div className="flex w-[248px] flex-col bg-sidebar text-sidebar-foreground">
        <div className="px-3 pb-2 pt-3.5">
          <p className="truncate px-1 text-[13px] font-semibold tracking-tight text-foreground">
            {orgName}
          </p>
          <p className="truncate px-1 text-[11px] text-muted-foreground">
            {activeWorkspace?.name
              ? `Active space · ${activeWorkspace.name}`
              : "Spaces hold work, knowledge, and targets"}
          </p>
        </div>

        <nav className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pb-3">
          <div className="flex flex-col gap-0.5">
            {HOME_LINKS.map((item) => {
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
                      active ? "text-primary" : "opacity-70",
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

          <FavoritesNav />

          <Separator className="mx-1" />

          <SpaceTree
            activeId={activeId}
            spaces={spaces}
            counts={spaceCounts}
          />
        </nav>
      </div>
    </aside>
  );
}
