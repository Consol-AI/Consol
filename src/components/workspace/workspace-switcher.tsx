"use client";

import { useActionState, useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import {
  createWorkspaceAction,
  switchWorkspaceAction,
  type WorkspaceActionState,
} from "@/app/workspace-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type WorkspaceOption = {
  id: string;
  name: string;
  setupStatus: string;
};

const initial: WorkspaceActionState = {};

function WorkspaceAvatar({
  name,
  hue,
  className,
}: {
  name: string;
  hue: number;
  className?: string;
}) {
  const letter = (name.trim()[0] || "W").toUpperCase();
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-md text-[11px] font-semibold text-white",
        className,
      )}
      style={{
        background: `linear-gradient(145deg, hsl(${hue} 72% 62%), hsl(${(hue + 28) % 360} 68% 48%))`,
      }}
    >
      {letter}
    </span>
  );
}

export function WorkspaceSwitcher({
  activeId,
  activeName,
  workspaces,
  compact = false,
  avatarHue = 262,
}: {
  activeId: string;
  activeName: string;
  workspaces: WorkspaceOption[];
  /** Sidebar-sized control under the brand. */
  compact?: boolean;
  avatarHue?: number;
}) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [, switchAction, switching] = useActionState(
    switchWorkspaceAction,
    initial,
  );
  const [createState, createAction, createPending] = useActionState(
    createWorkspaceAction,
    initial,
  );

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        data-testid="workspace-switcher"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex w-full items-center gap-2 rounded-md text-left transition-colors",
          compact
            ? "border border-border bg-card px-2 py-1.5 hover:bg-muted"
            : "h-9 border border-border bg-card px-2.5 hover:bg-muted",
        )}
      >
        <WorkspaceAvatar name={activeName} hue={avatarHue} />
        <span className="min-w-0 flex-1 truncate">
          <span className="block text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
            Workspace
          </span>
          <span
            className="block truncate text-[12px] font-semibold text-foreground"
            data-testid="active-workspace-name"
          >
            {activeName}
          </span>
        </span>
        <ChevronsUpDown
          className="size-3.5 shrink-0 text-muted-foreground"
          aria-hidden
        />
      </button>

      {open ? (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-40 mt-1 overflow-hidden rounded-md border border-border bg-popover p-1 shadow-md"
        >
          <ul className="max-h-56 overflow-y-auto">
            {workspaces.map((ws) => {
              const isActive = ws.id === activeId;
              return (
                <li key={ws.id}>
                  <form action={switchAction}>
                    <input type="hidden" name="workspaceId" value={ws.id} />
                    <button
                      type="submit"
                      disabled={switching || isActive}
                      role="option"
                      aria-selected={isActive}
                      data-testid={`switch-workspace-${ws.id}`}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors",
                        isActive
                          ? "bg-accent font-medium text-accent-foreground"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                      onClick={() => {
                        if (isActive) setOpen(false);
                      }}
                    >
                      <WorkspaceAvatar
                        name={ws.name}
                        hue={avatarHue}
                        className="size-5 text-[10px]"
                      />
                      <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                      {ws.setupStatus !== "ready" ? (
                        <span className="shrink-0 text-[10px] text-[var(--console-faint)]">
                          setup
                        </span>
                      ) : null}
                      {isActive ? (
                        <Check
                          className="size-3.5 shrink-0 text-primary"
                          aria-hidden
                        />
                      ) : null}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
          <div className="mt-1 border-t border-border p-1 pt-1.5">
            {creating ? (
              <form
                action={createAction}
                className="flex flex-col gap-1.5 p-1"
                onSubmit={() => setOpen(false)}
              >
                <Input
                  name="name"
                  placeholder="Workspace name"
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
                    {createPending ? "Creating…" : "Create"}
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
                  <p className="text-[11px] text-destructive">
                    {createState.error}
                  </p>
                ) : null}
              </form>
            ) : (
              <button
                type="button"
                data-testid="create-workspace"
                onClick={() => setCreating(true)}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Plus className="size-3.5" aria-hidden />
                New workspace
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
