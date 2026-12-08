"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useState } from "react";
import {
  BookOpen,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Database,
  Folder,
  GitBranch,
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

type SpaceLeaf = {
  href: string;
  label: string;
  icon: typeof Briefcase;
  match?: (pathname: string) => boolean;
};

type SpaceFolder = {
  id: string;
  label: string;
  children: SpaceLeaf[];
};

/** Content that lives inside a Space — ClickUp-style folders + lists. */
const SPACE_FOLDERS: SpaceFolder[] = [
  {
    id: "delivery",
    label: "Delivery",
    children: [
      { href: "/app/work", label: "Work", icon: Briefcase },
      { href: "/app/flows", label: "Flows", icon: GitBranch },
    ],
  },
  {
    id: "strategy",
    label: "Strategy",
    children: [
      { href: "/app/targets", label: "Targets", icon: Crosshair },
      { href: "/app/facts", label: "Facts", icon: Database },
    ],
  },
];

const SPACE_ROOT_LEAVES: SpaceLeaf[] = [
  {
    href: "/app/workspace",
    label: "Overview",
    icon: LayoutDashboard,
    match: (pathname) =>
      pathname === "/app/workspace" || pathname.startsWith("/app/workspace/"),
  },
  { href: "/app/knowledge", label: "Knowledge", icon: BookOpen },
  { href: "/app/teammates", label: "Teammates", icon: Users },
];

function leafActive(pathname: string, leaf: SpaceLeaf) {
  if (leaf.match) return leaf.match(pathname);
  return pathname === leaf.href || pathname.startsWith(`${leaf.href}/`);
}

function TreeLink({
  href,
  label,
  icon: Icon,
  active,
  depth = 0,
}: {
  href: string;
  label: string;
  icon: typeof Briefcase;
  active: boolean;
  depth?: number;
}) {
  return (
    <Link
      href={href}
      prefetch
      className={cn(
        "flex items-center gap-2 rounded-md py-[6px] pr-2 text-[12.5px] transition-colors",
        depth === 0 && "pl-2",
        depth === 1 && "pl-7",
        depth === 2 && "pl-10",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon
        className={cn(
          "size-3.5 shrink-0",
          active ? "text-primary" : "opacity-70",
        )}
        aria-hidden
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <NavPending />
    </Link>
  );
}

function SpaceBranch({
  space,
  active,
  defaultOpen,
}: {
  space: WorkspaceOption;
  active: boolean;
  defaultOpen: boolean;
}) {
  const pathname = usePathname();
  // null = follow active/defaultOpen; once the user toggles, keep their choice.
  const [userOpen, setUserOpen] = useState<boolean | null>(null);
  const open = userOpen ?? (active || defaultOpen);
  const [foldersOpen, setFoldersOpen] = useState<Record<string, boolean>>({
    delivery: true,
    strategy: true,
  });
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
              Switch into this space to browse its lists.
            </p>
          ) : (
            <>
              {space.setupStatus !== "ready" ? (
                <TreeLink
                  href="/app/workspace/setup"
                  label="Finish setup"
                  icon={LayoutDashboard}
                  active={pathname.startsWith("/app/workspace/setup")}
                  depth={1}
                />
              ) : (
                SPACE_ROOT_LEAVES.slice(0, 1).map((leaf) => (
                  <TreeLink
                    key={leaf.href}
                    href={leaf.href}
                    label={leaf.label}
                    icon={leaf.icon}
                    active={leafActive(pathname, leaf)}
                    depth={1}
                  />
                ))
              )}
              {SPACE_FOLDERS.map((folder) => {
                const folderOpen = foldersOpen[folder.id] ?? true;
                const childActive = folder.children.some((c) =>
                  leafActive(pathname, c),
                );
                return (
                  <div key={folder.id} className="flex flex-col gap-0.5">
                    <button
                      type="button"
                      aria-expanded={folderOpen}
                      onClick={() =>
                        setFoldersOpen((prev) => ({
                          ...prev,
                          [folder.id]: !folderOpen,
                        }))
                      }
                      className={cn(
                        "flex items-center gap-2 rounded-md py-[6px] pl-7 pr-2 text-[12.5px] transition-colors",
                        childActive
                          ? "text-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {folderOpen ? (
                        <ChevronDown
                          className="size-3 shrink-0 opacity-70"
                          aria-hidden
                        />
                      ) : (
                        <ChevronRight
                          className="size-3 shrink-0 opacity-70"
                          aria-hidden
                        />
                      )}
                      <Folder
                        className="size-3.5 shrink-0 opacity-70"
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1 truncate text-left">
                        {folder.label}
                      </span>
                    </button>
                    {folderOpen
                      ? folder.children.map((leaf) => (
                          <TreeLink
                            key={leaf.href}
                            href={leaf.href}
                            label={leaf.label}
                            icon={leaf.icon}
                            active={leafActive(pathname, leaf)}
                            depth={2}
                          />
                        ))
                      : null}
                  </div>
                );
              })}
              {SPACE_ROOT_LEAVES.slice(1).map((leaf) => (
                <TreeLink
                  key={leaf.href}
                  href={leaf.href}
                  label={leaf.label}
                  icon={leaf.icon}
                  active={leafActive(pathname, leaf)}
                  depth={1}
                />
              ))}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

export function SpaceTree({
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
        ? [{ id: activeId, name: "Space", setupStatus: "ready" }]
        : [];

  return (
    <div className="flex min-h-0 flex-col gap-1">
      <div className="mb-0.5 flex items-center justify-between px-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--console-faint)]">
          Spaces
        </p>
        <button
          type="button"
          aria-label="New space"
          onClick={() => setCreating(true)}
          className="flex size-5 items-center justify-center rounded text-[var(--console-faint)] hover:bg-muted hover:text-foreground"
        >
          <Plus className="size-3.5" aria-hidden />
        </button>
      </div>

      <div className="flex flex-col gap-0.5">
        {list.map((space) => (
          <SpaceBranch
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
            placeholder="Space name"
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
              {createPending ? "Creating…" : "Create space"}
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
          New Space
        </button>
      )}
    </div>
  );
}
