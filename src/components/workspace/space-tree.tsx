"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useState } from "react";
import {
  BookOpen,
  Briefcase,
  Cable,
  ChevronDown,
  ChevronRight,
  Crosshair,
  LayoutDashboard,
  Plus,
  Users,
} from "lucide-react";
import {
  createWorkspaceAction,
  switchWorkspaceAction,
  type WorkspaceActionState,
} from "@/app/workspace-actions";
import { NavPending } from "@/components/nav-pending";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  SpaceAvatar,
  spaceHue,
} from "@/components/workspace/space-avatar";
import type { WorkspaceOption } from "@/components/workspace/workspace-switcher";
import { cn } from "@/lib/utils";

const initial: WorkspaceActionState = {};

type ProjectLeaf = {
  href: string;
  label: string;
  icon: typeof Briefcase;
  match?: (pathname: string) => boolean;
};

/** Flat project contents — Claude Projects calm, not nested ClickUp folders. */
const PROJECT_LEAVES: ProjectLeaf[] = [
  {
    href: "/app/workspace",
    label: "Project",
    icon: LayoutDashboard,
    match: (pathname) =>
      pathname === "/app/workspace" || pathname.startsWith("/app/workspace/"),
  },
  { href: "/app/targets", label: "Targets", icon: Crosshair },
  { href: "/app/connectors", label: "Connectors", icon: Cable },
  { href: "/app/personas", label: "Personas", icon: Users },
  { href: "/app/knowledge", label: "Knowledge", icon: BookOpen },
  { href: "/app/work", label: "Work", icon: Briefcase },
];

function leafActive(pathname: string, leaf: ProjectLeaf) {
  if (leaf.match) return leaf.match(pathname);
  return pathname === leaf.href || pathname.startsWith(`${leaf.href}/`);
}

function TreeLink({
  href,
  label,
  icon: Icon,
  active,
}: {
  href: string;
  label: string;
  icon: typeof Briefcase;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      prefetch
      className={cn(
        "flex items-center gap-2 rounded-md py-[6px] pl-7 pr-2 text-[12.5px] transition-colors",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon
        className={cn(
          "size-3.5 shrink-0",
          active ? "text-foreground" : "opacity-70",
        )}
        aria-hidden
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <NavPending />
    </Link>
  );
}

function ProjectBranch({
  space,
  active,
  defaultOpen,
}: {
  space: WorkspaceOption;
  active: boolean;
  defaultOpen: boolean;
}) {
  const pathname = usePathname();
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? (active || defaultOpen);
  const [, switchAction, switching] = useActionState(
    switchWorkspaceAction,
    initial,
  );

  const hue = spaceHue(space.name);
  function toggleOpen() {
    setUserOpen(!open);
  }

  return (
    <div className="flex flex-col gap-0.5">
      <div className="group flex items-center gap-0.5">
        <button
          type="button"
          aria-expanded={open}
          onClick={toggleOpen}
          className="flex size-6 shrink-0 items-center justify-center rounded text-[var(--console-faint)] hover:bg-muted hover:text-foreground"
        >
          {open ? (
            <ChevronDown className="size-3.5" aria-hidden />
          ) : (
            <ChevronRight className="size-3.5" aria-hidden />
          )}
        </button>
        {active || !space.id || space.id === "draft" ? (
          <button
            type="button"
            onClick={toggleOpen}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-[12.5px] font-medium transition-colors",
              "text-foreground hover:bg-muted",
            )}
          >
            <SpaceAvatar name={space.name} hue={hue} />
            <span className="min-w-0 flex-1 truncate">{space.name}</span>
            {space.setupStatus !== "ready" ? (
              <span className="shrink-0 text-[10px] text-[var(--console-faint)]">
                setup
              </span>
            ) : null}
          </button>
        ) : (
          <form action={switchAction} className="min-w-0 flex-1">
            <input type="hidden" name="workspaceId" value={space.id} />
            <button
              type="submit"
              disabled={switching}
              title={`Switch to ${space.name}`}
              className="flex w-full min-w-0 items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-[12.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-60"
            >
              <SpaceAvatar name={space.name} hue={hue} />
              <span className="min-w-0 flex-1 truncate">{space.name}</span>
              {space.setupStatus !== "ready" ? (
                <span className="shrink-0 text-[10px] text-[var(--console-faint)]">
                  setup
                </span>
              ) : null}
            </button>
          </form>
        )}
      </div>

      {open ? (
        <div className="mb-1 ml-[11px] border-l border-border pl-1">
          {!active && space.id && space.id !== "draft" ? (
            <p className="px-2 py-1 text-[11px] text-[var(--console-faint)]">
              Switch into this project to browse it.
            </p>
          ) : space.setupStatus !== "ready" ? (
            <TreeLink
              href="/app/workspace/setup"
              label="Finish setup"
              icon={LayoutDashboard}
              active={pathname.startsWith("/app/workspace/setup")}
            />
          ) : (
            PROJECT_LEAVES.map((leaf) => (
              <TreeLink
                key={leaf.href}
                href={leaf.href}
                label={leaf.label}
                icon={leaf.icon}
                active={leafActive(pathname, leaf)}
              />
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

export function ProjectTree({
  activeId,
  spaces,
}: {
  activeId: string | null;
  spaces: WorkspaceOption[];
}) {
  const [creating, setCreating] = useState(false);
  const [createState, createAction, createPending] = useActionState(
    createWorkspaceAction,
    initial,
  );

  const list =
    spaces.length > 0
      ? spaces
      : activeId
        ? [{ id: activeId, name: "Project", setupStatus: "ready" }]
        : [];

  return (
    <div className="flex min-h-0 flex-col gap-1">
      <div className="mb-0.5 flex items-center justify-between px-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--console-faint)]">
          Projects
        </p>
        <button
          type="button"
          aria-label="New project"
          onClick={() => setCreating(true)}
          className="flex size-5 items-center justify-center rounded text-[var(--console-faint)] hover:bg-muted hover:text-foreground"
        >
          <Plus className="size-3.5" aria-hidden />
        </button>
      </div>

      <div className="flex flex-col gap-0.5">
        {list.map((space) => (
          <ProjectBranch
            key={space.id}
            space={space}
            active={space.id === activeId}
            defaultOpen={space.id === activeId}
          />
        ))}
      </div>

      {creating ? (
        <form
          action={createAction}
          className="mt-1 flex flex-col gap-1.5 rounded-md border border-border bg-card p-2"
        >
          <Input
            name="name"
            placeholder="Project name"
            autoFocus
            maxLength={80}
            className="h-8"
          />
          <div className="flex gap-1.5">
            <Button
              type="submit"
              size="sm"
              disabled={createPending}
              className="flex-1"
            >
              {createPending ? "Creating…" : "Create project"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setCreating(false)}
            >
              Cancel
            </Button>
          </div>
          {createState.error ? (
            <p className="text-[11px] text-destructive">{createState.error}</p>
          ) : null}
        </form>
      ) : (
        <button
          type="button"
          data-testid="create-workspace"
          onClick={() => setCreating(true)}
          className="mt-0.5 flex items-center gap-2 rounded-md px-2 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Plus className="size-3.5" aria-hidden />
          New project
        </button>
      )}
    </div>
  );
}

/** @deprecated Prefer ProjectTree — kept for any lingering imports. */
export const SpaceTree = ProjectTree;
