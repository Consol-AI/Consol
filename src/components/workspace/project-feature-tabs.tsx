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
} from "lucide-react";
import { NavPending } from "@/components/nav-pending";
import { cn } from "@/lib/utils";

export type ProjectFeatureTab = {
  href: string;
  label: string;
  icon: typeof Briefcase;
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
  { href: "/app/teammates", label: "Agents", icon: Users },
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

/** Horizontal feature tabs for the project window (Targets, Work, …). */
export function ProjectFeatureTabs({ className }: { className?: string }) {
  const pathname = usePathname();

  if (!isProjectFeaturePath(pathname)) return null;

  return (
    <div
      role="tablist"
      aria-label="Project features"
      data-testid="project-feature-tabs"
      className={cn(
        "flex w-full flex-wrap items-end gap-1 border-b border-[var(--console-line)] bg-background px-4 pt-3 md:px-6",
        className,
      )}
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
              "relative -mb-px inline-flex max-w-full items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] transition-colors",
              active
                ? "border-[var(--console-ink)] font-semibold text-[var(--console-ink)]"
                : "border-transparent font-medium text-[var(--console-muted)] hover:text-[var(--console-ink)]",
            )}
          >
            <Icon className="size-3.5 shrink-0 opacity-70" aria-hidden />
            <span className="truncate">{tab.label}</span>
            <NavPending />
          </Link>
        );
      })}
    </div>
  );
}
