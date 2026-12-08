"use client";

import { useActionState } from "react";
import {
  confirmTargetObjectivesAction,
  dismissTargetObjectivesAction,
  proposeTargetObjectivesAction,
  type TargetFormState,
} from "@/app/targets-actions";
import { Button } from "@/components/ui/button";
import type { WorkspaceTarget } from "@/lib/targets";
import type { WorkspaceObjective } from "@/lib/workspace/types";

const INITIAL: TargetFormState = { error: null };

function ActionForm({
  targetId,
  action,
  label,
  pendingLabel,
  variant = "default",
}: {
  targetId: string;
  action: (
    prev: TargetFormState,
    formData: FormData,
  ) => Promise<TargetFormState>;
  label: string;
  pendingLabel: string;
  variant?: "default" | "outline" | "secondary";
}) {
  const [state, formAction, pending] = useActionState(action, INITIAL);
  return (
    <form action={formAction} className="inline-flex flex-col gap-1">
      <input type="hidden" name="targetId" value={targetId} />
      <Button type="submit" disabled={pending} variant={variant} size="sm">
        {pending ? pendingLabel : label}
      </Button>
      {state.error ? (
        <p className="text-[11px] text-red-600">{state.error}</p>
      ) : null}
    </form>
  );
}

export function TargetObjectivesPanel({
  target,
  workspaceObjectives,
}: {
  target: WorkspaceTarget;
  workspaceObjectives: WorkspaceObjective[];
}) {
  const proposed = target.proposedObjectives;

  return (
    <section className="space-y-3 rounded-xl bg-[var(--console-surface)] px-5 py-5 ring-1 ring-[var(--console-line)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--console-ink)]">
            Objectives toward this target
          </h2>
          <p className="mt-1 max-w-xl text-[12px] text-[var(--console-muted)]">
            AI drafts work themes that move the Fact. Confirm to update the
            workspace objectives — they can change as progress changes.
          </p>
        </div>
        <ActionForm
          targetId={target.id}
          action={proposeTargetObjectivesAction}
          label={proposed ? "Refresh proposal" : "Propose objectives"}
          pendingLabel="Drafting…"
        />
      </div>

      {proposed && proposed.length > 0 ? (
        <div className="space-y-3 rounded-md bg-white px-3 py-3 ring-1 ring-[var(--console-line)]">
          <p className="text-[12px] text-[var(--console-muted)]">
            {target.proposedRationale || "Review the draft below."}
          </p>
          <ol className="space-y-2">
            {proposed.map((o) => (
              <li key={o.id}>
                <p className="text-[13px] font-medium text-[var(--console-ink)]">
                  {o.priority}. {o.title}
                </p>
                {o.successSignal ? (
                  <p className="text-[12px] text-[var(--console-muted)]">
                    Success: {o.successSignal}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-2">
            <ActionForm
              targetId={target.id}
              action={confirmTargetObjectivesAction}
              label="Confirm & apply"
              pendingLabel="Applying…"
            />
            <ActionForm
              targetId={target.id}
              action={dismissTargetObjectivesAction}
              label="Dismiss"
              pendingLabel="…"
              variant="outline"
            />
          </div>
        </div>
      ) : null}

      <div>
        <h3 className="text-[12px] font-medium text-[var(--console-faint)]">
          Current workspace objectives
        </h3>
        {workspaceObjectives.length === 0 ? (
          <p className="mt-1 text-[12px] text-[var(--console-muted)]">
            None yet — propose some from this target.
          </p>
        ) : (
          <ol className="mt-2 space-y-1.5">
            {workspaceObjectives.map((o) => (
              <li
                key={o.id}
                className="text-[13px] text-[var(--console-ink)]"
              >
                <span className="font-medium">
                  {o.priority}. {o.title}
                </span>
                {target.linkedObjectiveIds.includes(o.id) ? (
                  <span className="ml-2 text-[11px] text-[var(--console-accent)]">
                    from this target
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
