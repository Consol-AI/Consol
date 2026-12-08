"use client";

import { useActionState } from "react";
import {
  createTargetAction,
  updateTargetAction,
  type TargetFormState,
} from "@/app/targets-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { WorkspaceTarget } from "@/lib/targets";

const INITIAL: TargetFormState = { error: null };

const LABEL =
  "text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]";
const SELECT =
  "mt-1 h-8 w-full rounded-lg border border-[var(--console-line)] bg-transparent px-2 text-[13px] text-[var(--console-ink)]";

export type FactOption = {
  id: string;
  key: string;
  name: string;
  unit: string;
  valueText: string | null;
};

export function TargetEditor({
  facts,
  target,
}: {
  facts: FactOption[];
  target?: WorkspaceTarget;
}) {
  const action = target ? updateTargetAction : createTargetAction;
  const [state, formAction, pending] = useActionState(action, INITIAL);

  return (
    <form action={formAction} className="space-y-4">
      {target ? (
        <input type="hidden" name="targetId" value={target.id} />
      ) : null}

      <div>
        <label className={LABEL} htmlFor="title">
          Title
        </label>
        <Input
          id="title"
          name="title"
          required
          defaultValue={target?.title ?? ""}
          placeholder="Get to 100 users"
          className="mt-1"
        />
      </div>

      <div>
        <label className={LABEL} htmlFor="description">
          Why this matters
        </label>
        <Textarea
          id="description"
          name="description"
          defaultValue={target?.description ?? ""}
          placeholder="North-star outcome the factory keeps moving toward."
          className="mt-1 min-h-[72px]"
        />
      </div>

      <div>
        <label className={LABEL} htmlFor="metricId">
          Fact to measure
        </label>
        {facts.length === 0 ? (
          <p className="mt-1 text-[13px] text-[var(--console-muted)]">
            Create a Fact first (e.g. monthly active users), then come back.
          </p>
        ) : (
          <select
            id="metricId"
            name="metricId"
            required
            className={SELECT}
            defaultValue={target?.metricId ?? facts[0]?.id}
          >
            {facts.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.key})
                {f.valueText ? ` — now ${f.valueText}` : ""}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={LABEL} htmlFor="comparator">
            Reach when
          </label>
          <select
            id="comparator"
            name="comparator"
            className={SELECT}
            defaultValue={target?.comparator ?? "gte"}
          >
            <option value="gte">At or above (≥)</option>
            <option value="lte">At or below (≤)</option>
            <option value="eq">Exactly (=)</option>
          </select>
        </div>
        <div>
          <label className={LABEL} htmlFor="targetValue">
            Target value
          </label>
          <Input
            id="targetValue"
            name="targetValue"
            required
            inputMode="decimal"
            defaultValue={
              target?.targetValue != null ? String(target.targetValue) : ""
            }
            placeholder="100"
            className="mt-1"
          />
        </div>
        <div>
          <label className={LABEL} htmlFor="deadline">
            Deadline (optional)
          </label>
          <Input
            id="deadline"
            name="deadline"
            type="date"
            defaultValue={target?.deadline ?? ""}
            className="mt-1"
          />
        </div>
      </div>

      {target ? (
        <div>
          <label className={LABEL} htmlFor="status">
            Status
          </label>
          <select
            id="status"
            name="status"
            className={SELECT}
            defaultValue={target.status}
          >
            <option value="active">Active</option>
            <option value="achieved">Achieved</option>
            <option value="paused">Paused</option>
            <option value="archived">Archived</option>
          </select>
        </div>
      ) : null}

      {state.error ? (
        <p className="text-[13px] text-red-600" role="alert">
          {state.error}
        </p>
      ) : null}

      <Button type="submit" disabled={pending || facts.length === 0}>
        {pending
          ? target
            ? "Saving…"
            : "Creating…"
          : target
            ? "Save target"
            : "Create target"}
      </Button>
    </form>
  );
}
