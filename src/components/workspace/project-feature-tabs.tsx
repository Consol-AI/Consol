"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Briefcase,
  Cable,
  Crosshair,
  LayoutDashboard,
  Users,
  type LucideIcon,
} from "lucide-react";
import { NavPending } from "@/components/nav-pending";
import { cn } from "@/lib/utils";

export type ProjectFeatureTab = {
  href: string;
  label: string;
  icon: LucideIcon;
  match?: (pathname: string) => boolean;
};

/** Project-scoped features — shown as tabs in the project window, not a sidebar dropdown. */
export const PROJECT_FEATURE_TABS: ProjectFeatureTab[] = [
  {
    href: "/app/workspace",
    label: "Overview",
    icon: LayoutDashboard,
    match: (pathname) =>
      pathname === "/app/workspace" || pathname.startsWith("/app/workspace/"),
  },
  { href: "/app/targets", label: "Targets", icon: Crosshair },
  { href: "/app/work", label: "Work", icon: Briefcase },
  { href: "/app/connectors", label: "Connectors", icon: Cable },
  {
    href: "/app/personas",
    label: "Personas",
    icon: Users,
    match: (pathname) =>
      pathname === "/app/personas" ||
      pathname.startsWith("/app/personas/") ||
      pathname === "/app/teammates" ||
      pathname.startsWith("/app/teammates/"),
  },
  { href: "/app/knowledge", label: "Knowledge", icon: BookOpen },
];

export function isProjectFeaturePath(pathname: string): boolean {
  return PROJECT_FEATURE_TABS.some((tab) =>
    tab.match
      ? tab.match(pathname)
      : pathname === tab.href || pathname.startsWith(`${tab.href}/`),
  );
}

function tabActive(pathname: string, tab: ProjectFeatureTab) {
  if (tab.match) return tab.match(pathname);
  return pathname === tab.href || pathname.startsWith(`${tab.href}/`);
}

/** Segmented project feature tabs — quiet chip track, raised active state. */
export function ProjectFeatureTabs({ className }: { className?: string }) {
  const pathname = usePathname();

  if (!isProjectFeaturePath(pathname)) return null;

  return (
    <div
      className={cn(
        "sticky top-0 z-20 border-b border-border/70 bg-background/90 px-4 py-3 backdrop-blur-md md:px-6",
        className,
      )}
    >
      <div className="mx-auto flex w-full max-w-[720px] justify-center">
        <div
          role="tablist"
          aria-label="Project features"
          data-testid="project-feature-tabs"
          className="inline-flex max-w-full gap-0.5 overflow-x-auto rounded-xl bg-muted/70 p-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {PROJECT_FEATURE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = tabActive(pathname, tab);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                prefetch
                role="tab"
                aria-selected={active}
                data-testid={`project-tab-${tab.label.toLowerCase()}`}
                className={cn(
                  "relative inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] tracking-tight transition-[color,background-color,box-shadow] duration-150 sm:text-[13px]",
                  active
                    ? "bg-card font-medium text-foreground shadow-[var(--console-shadow)] ring-1 ring-border/70"
                    : "font-medium text-muted-foreground hover:bg-background/70 hover:text-foreground",
                )}
              >
                <Icon
                  className={cn(
                    "size-3.5 shrink-0",
                    active ? "opacity-90" : "opacity-60",
                  )}
                  aria-hidden
                />
                <span>{tab.label}</span>
                <NavPending className="pointer-events-none absolute right-1.5 top-1/2 ml-0 -translate-y-1/2" />
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
