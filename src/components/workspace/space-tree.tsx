"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Check, Plus } from "lucide-react";
import {
  createWorkspaceAction,
  switchWorkspaceAction,
  type WorkspaceActionState,
} from "@/app/workspace-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  SpaceAvatar,
  spaceHue,
} from "@/components/workspace/space-avatar";
import type { WorkspaceOption } from "@/components/workspace/workspace-switcher";
import { cn } from "@/lib/utils";

const initial: WorkspaceActionState = {};

/**
 * Flat project list — features live as tabs in the project window,
 * not as a nested dropdown under each project.
 */
export function ProjectTree({
  activeId,
  spaces,
}: {
  activeId: string | null;
  spaces: WorkspaceOption[];
}) {
  const [creating, setCreating] = useState(false);
  const [, switchAction, switching] = useActionState(
    switchWorkspaceAction,
    initial,
  );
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
        {list.map((space) => {
          const active = space.id === activeId;
          const hue = spaceHue(space.name);
          const setup = space.setupStatus !== "ready";

          if (active || !space.id || space.id === "draft") {
            return (
              <Link
                key={space.id}
                href={setup ? "/app/workspace/setup" : "/app/workspace"}
                prefetch
                data-testid={`project-row-${space.id || "draft"}`}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] font-medium transition-colors",
                  "bg-sidebar-accent text-sidebar-accent-foreground",
                )}
              >
                <SpaceAvatar name={space.name} hue={hue} />
                <span className="min-w-0 flex-1 truncate">{space.name}</span>
                {setup ? (
                  <span className="shrink-0 text-[10px] text-[var(--console-faint)]">
                    setup
                  </span>
                ) : (
                  <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
                )}
              </Link>
            );
          }

          return (
            <form key={space.id} action={switchAction}>
              <input type="hidden" name="workspaceId" value={space.id} />
              <button
                type="submit"
                disabled={switching}
                title={`Switch to ${space.name}`}
                data-testid={`switch-workspace-${space.id}`}
                className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-60"
              >
                <SpaceAvatar name={space.name} hue={hue} />
                <span className="min-w-0 flex-1 truncate">{space.name}</span>
                {setup ? (
                  <span className="shrink-0 text-[10px] text-[var(--console-faint)]">
                    setup
                  </span>
                ) : null}
              </button>
            </form>
          );
        })}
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
