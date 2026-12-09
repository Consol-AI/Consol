"use client";

import { useActionState, useState } from "react";
import { FolderPlus } from "lucide-react";
import {
  createWorkspaceAction,
  type WorkspaceActionState,
} from "@/app/workspace-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const initial: WorkspaceActionState = {};

/** Circular "Project" tile on the New create shelf. */
export function CreateSpaceButton({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(
    createWorkspaceAction,
    initial,
  );

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "group flex w-[64px] flex-col items-center gap-2 text-center",
          className,
        )}
      >
        <span className="grid size-12 place-items-center rounded-full bg-zinc-800 text-white transition-transform group-hover:scale-[1.04]">
          <FolderPlus className="size-5" aria-hidden />
        </span>
        <span className="text-[12px] font-medium text-foreground">Project</span>
      </button>
    );
  }

  return (
    <form
      action={action}
      className="flex min-w-[180px] flex-col gap-1.5 rounded-xl border border-border bg-background p-2"
    >
      <Input
        name="name"
        placeholder="Project name"
        autoFocus
        maxLength={80}
        className="h-8"
      />
      <div className="flex gap-1">
        <Button type="submit" size="sm" disabled={pending} className="flex-1">
          {pending ? "Creating…" : "Create"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
      {state.error ? (
        <p className="text-[11px] text-destructive">{state.error}</p>
      ) : null}
    </form>
  );
}
