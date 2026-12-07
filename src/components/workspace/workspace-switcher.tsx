"use client";

import { useActionState, useState } from "react";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import {
  createWorkspaceAction,
  switchWorkspaceAction,
  type WorkspaceActionState,
} from "@/app/workspace-actions";
import { cn } from "@/lib/utils";

export type WorkspaceOption = {
  id: string;
  name: string;
  setupStatus: string;
};

const initial: WorkspaceActionState = {};

export function WorkspaceSwitcher({
  activeId,
  activeName,
  workspaces,
  compact = false,
}: {
  activeId: string;
  activeName: string;
  workspaces: WorkspaceOption[];
  /** Sidebar-sized control under the brand. */
  compact?: boolean;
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
    <div className={cn("relative", compact ? "px-2.5" : "")}>
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        data-testid="workspace-switcher"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex w-full items-center gap-1.5 rounded-md text-left transition",
          compact
            ? "px-2.5 py-1.5 text-[12px] text-[var(--console-muted)] hover:bg-white/70 hover:text-[var(--console-ink)]"
            : "h-9 bg-white px-3 text-[13px] text-[var(--console-ink)] ring-1 ring-[var(--console-line)] hover:bg-[var(--console-hover)]",
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          <span className="block text-[10px] uppercase tracking-[0.06em] text-[var(--console-faint)]">
            Workspace
          </span>
          <span
            className="block truncate font-medium text-[var(--console-ink)]"
            data-testid="active-workspace-name"
          >
            {activeName}
          </span>
        </span>
        <ChevronsUpDown
          className="size-3.5 shrink-0 opacity-60"
          aria-hidden
        />
      </button>

      {open ? (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-40 mt-1 overflow-hidden rounded-md bg-white shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
        >
          <ul className="max-h-56 overflow-y-auto py-1">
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
                        "flex w-full items-center gap-2 px-3 py-2 text-left text-[12px] transition",
                        isActive
                          ? "bg-[var(--console-hover)] font-medium text-[var(--console-ink)]"
                          : "text-[var(--console-muted)] hover:bg-[var(--console-hover)] hover:text-[var(--console-ink)]",
                      )}
                      onClick={() => {
                        if (isActive) setOpen(false);
                      }}
                    >
                      <span className="min-w-0 flex-1 truncate">{ws.name}</span>
                      {ws.setupStatus !== "ready" ? (
                        <span className="shrink-0 text-[10px] text-[var(--console-faint)]">
                          setup
                        </span>
                      ) : null}
                      {isActive ? (
                        <Check
                          className="size-3.5 shrink-0 text-[var(--console-accent)]"
                          aria-hidden
                        />
                      ) : null}
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-[var(--console-line)] p-2">
            {creating ? (
              <form
                action={createAction}
                className="flex flex-col gap-1.5"
                onSubmit={() => setOpen(false)}
              >
                <input
                  name="name"
                  placeholder="Workspace name"
                  autoFocus
                  maxLength={80}
                  className="h-8 rounded-md bg-[var(--console-hover)] px-2 text-[12px] text-[var(--console-ink)] outline-none ring-1 ring-[var(--console-line)] focus:ring-[var(--console-accent)]"
                />
                <div className="flex gap-1.5">
                  <button
                    type="submit"
                    disabled={createPending}
                    className="inline-flex h-7 flex-1 items-center justify-center rounded-md bg-[var(--console-ink)] px-2 text-[11px] text-white hover:bg-[var(--console-accent)] disabled:opacity-70"
                  >
                    {createPending ? "Creating…" : "Create"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreating(false)}
                    className="inline-flex h-7 items-center rounded-md px-2 text-[11px] text-[var(--console-muted)] hover:bg-[var(--console-hover)]"
                  >
                    Cancel
                  </button>
                </div>
                {createState.error ? (
                  <p className="text-[11px] text-red-600">{createState.error}</p>
                ) : null}
              </form>
            ) : (
              <button
                type="button"
                data-testid="create-workspace"
                onClick={() => setCreating(true)}
                className="flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-[12px] text-[var(--console-muted)] hover:bg-[var(--console-hover)] hover:text-[var(--console-ink)]"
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
