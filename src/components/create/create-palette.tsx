import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  BookOpen,
  Bot,
  Briefcase,
  CheckSquare,
  Crosshair,
  Database,
  GitBranch,
  LayoutDashboard,
  MessageSquare,
  MoreHorizontal,
  Users,
} from "lucide-react";
import { CreateSpaceButton } from "@/components/create/create-space-button";
import { cn } from "@/lib/utils";

type CreateItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  tone: string;
};

type CreateGroup = {
  label: string;
  items: CreateItem[];
  /** Extra Organize tile for creating a Space (needs a form). */
  includeSpace?: boolean;
};

/** ClickUp-style create shelf, mapped onto Consol surfaces. */
export const CREATE_GROUPS: CreateGroup[] = [
  {
    label: "Collaborate",
    items: [
      {
        href: "/app/work/new",
        label: "Work",
        icon: CheckSquare,
        tone: "bg-zinc-900 text-white",
      },
      {
        href: "/app/meetings/new",
        label: "Meeting",
        icon: Users,
        tone: "bg-teal-700 text-white",
      },
      {
        href: "/app/sessions/new",
        label: "Session",
        icon: MessageSquare,
        tone: "bg-sky-500 text-white",
      },
    ],
  },
  {
    label: "Organize",
    includeSpace: true,
    items: [
      {
        href: "/app/workspace",
        label: "Overview",
        icon: LayoutDashboard,
        tone: "bg-slate-500 text-white",
      },
      {
        href: "/app/targets/new",
        label: "Target",
        icon: Crosshair,
        tone: "bg-violet-500 text-white",
      },
    ],
  },
  {
    label: "Create",
    items: [
      {
        href: "/app/knowledge/new",
        label: "Note",
        icon: BookOpen,
        tone: "bg-blue-500 text-white",
      },
      {
        href: "/app/facts/new",
        label: "Fact",
        icon: Database,
        tone: "bg-emerald-500 text-white",
      },
      {
        href: "/app/flows",
        label: "Flow",
        icon: GitBranch,
        tone: "bg-orange-500 text-white",
      },
      {
        href: "/app/teammates/new",
        label: "Agent",
        icon: Bot,
        tone: "bg-pink-500 text-white",
      },
      {
        href: "/app/work",
        label: "Jobs",
        icon: Briefcase,
        tone: "bg-indigo-500 text-white",
      },
      {
        href: "/app/connectors",
        label: "More",
        icon: MoreHorizontal,
        tone: "bg-muted text-foreground",
      },
    ],
  },
];

export function CreatePalette({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-border bg-card px-5 py-5 shadow-sm",
        className,
      )}
      data-testid="create-palette"
    >
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between lg:gap-8">
        {CREATE_GROUPS.map((group) => (
          <div key={group.label} className="min-w-0 flex-1">
            <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--console-faint)]">
              {group.label}
            </p>
            <ul className="flex flex-wrap items-start gap-x-4 gap-y-4">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={`${group.label}-${item.label}`}>
                    <Link
                      href={item.href}
                      prefetch
                      className="group flex w-[64px] flex-col items-center gap-2 text-center"
                    >
                      <span
                        className={cn(
                          "grid size-12 place-items-center rounded-full transition-transform group-hover:scale-[1.04]",
                          item.tone,
                        )}
                      >
                        <Icon className="size-5" aria-hidden />
                      </span>
                      <span className="text-[12px] font-medium text-foreground">
                        {item.label}
                      </span>
                    </Link>
                  </li>
                );
              })}
              {group.includeSpace ? (
                <li>
                  <CreateSpaceButton />
                </li>
              ) : null}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
