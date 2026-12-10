"use client";

import { useActionState, useState } from "react";
import { Plus } from "lucide-react";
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

/**
 * Project tabs for the project window — switch or create without a dropdown.
 */
export function WorkspaceSwitcher({
  activeId,
  workspaces,
}: {
  activeId: string;
  /** @deprecated Kept for call-site compatibility; tabs show each project name. */
  activeName?: string;
  workspaces: WorkspaceOption[];
  compact?: boolean;
  avatarHue?: number;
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

  return (
    <div className="w-full" data-testid="workspace-switcher">
      <div
        role="tablist"
        aria-label="Projects"
        className="flex flex-wrap items-end gap-1 border-b border-[var(--console-line)]"
      >
        {workspaces.map((ws) => {
          const isActive = ws.id === activeId;
          return (
            <form key={ws.id} action={switchAction} className="min-w-0">
              <input type="hidden" name="workspaceId" value={ws.id} />
              <button
                type="submit"
                role="tab"
                aria-selected={isActive}
                disabled={switching || isActive}
                data-testid={`switch-workspace-${ws.id}`}
                className={cn(
                  "relative -mb-px max-w-[12rem] truncate border-b-2 px-3 py-2 text-[13px] transition-colors",
                  isActive
                    ? "border-[var(--console-ink)] font-semibold text-[var(--console-ink)]"
                    : "border-transparent font-medium text-[var(--console-muted)] hover:text-[var(--console-ink)]",
                  switching && !isActive && "opacity-70",
                )}
              >
                <span className="truncate">{ws.name}</span>
                {ws.setupStatus !== "ready" ? (
                  <span className="ml-1.5 text-[10px] font-normal text-[var(--console-faint)]">
                    setup
                  </span>
                ) : null}
              </button>
            </form>
          );
        })}

        {!creating ? (
          <button
            type="button"
            data-testid="create-workspace"
            onClick={() => setCreating(true)}
            className="-mb-px inline-flex items-center gap-1 border-b-2 border-transparent px-2.5 py-2 text-[12px] text-[var(--console-muted)] transition-colors hover:text-[var(--console-ink)]"
          >
            <Plus className="size-3.5" aria-hidden />
            New
          </button>
        ) : null}
      </div>

      {creating ? (
        <form
          action={createAction}
          className="mt-3 flex flex-col gap-1.5 rounded-md border border-[var(--console-line)] bg-white p-2 sm:max-w-sm"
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
            <p className="text-[11px] text-destructive">{createState.error}</p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
