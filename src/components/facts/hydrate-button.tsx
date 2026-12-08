"use client";

import { useActionState } from "react";
import { RefreshCw } from "lucide-react";
import {
  hydrateAllFactsAction,
  hydrateFactAction,
  syncConnectorFactsAction,
  type HydrateFactState,
} from "@/app/facts-actions";
import { cn } from "@/lib/utils";

const INITIAL: HydrateFactState = { error: null, ok: false };

export function HydrateFactButton({
  metricId,
  className,
}: {
  metricId: string;
  className?: string;
}) {
  const [state, action, pending] = useActionState(hydrateFactAction, INITIAL);
  return (
    <form action={action} className={cn("inline-flex flex-col items-end gap-1", className)}>
      <input type="hidden" name="metricId" value={metricId} />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--console-panel)] px-2.5 text-[12px] font-medium text-[var(--console-ink)] ring-1 ring-[var(--console-line)] transition hover:bg-white disabled:opacity-60"
      >
        <RefreshCw className={cn("size-3.5", pending && "animate-spin")} />
        {pending ? "Refreshing…" : "Refresh now"}
      </button>
      {state.error ? (
        <p className="max-w-[220px] text-right text-[11px] text-red-600">{state.error}</p>
      ) : state.ok ? (
        <p className="text-[11px] text-[var(--console-muted)]">Updated</p>
      ) : null}
    </form>
  );
}

/** One "Sync now" for a connector's whole group of facts. */
export function SyncConnectorButton({
  connectorKey,
  className,
}: {
  connectorKey: string;
  className?: string;
}) {
  const [state, action, pending] = useActionState(syncConnectorFactsAction, INITIAL);
  return (
    <form action={action} className={cn("inline-flex flex-col items-end gap-1", className)}>
      <input type="hidden" name="connectorKey" value={connectorKey} />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--console-panel)] px-2.5 text-[12px] font-medium text-[var(--console-ink)] ring-1 ring-[var(--console-line)] transition hover:bg-white disabled:opacity-60"
      >
        <RefreshCw className={cn("size-3.5", pending && "animate-spin")} />
        {pending ? "Queuing…" : "Sync now"}
      </button>
      {state.error ? (
        <p className="max-w-[220px] text-right text-[11px] text-red-600">{state.error}</p>
      ) : state.ok ? (
        <p className="text-[11px] text-[var(--console-muted)]">Sync queued</p>
      ) : null}
    </form>
  );
}

async function hydrateAllAction(
  ..._args: [HydrateFactState, FormData]
): Promise<HydrateFactState> {
  void _args;
  return hydrateAllFactsAction();
}

export function HydrateAllFactsButton() {
  const [state, action, pending] = useActionState(hydrateAllAction, INITIAL);
  return (
    <form action={action} className="inline-flex flex-col items-end gap-1">
      <button
        type="submit"
        disabled={pending}
        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--console-panel)] px-2.5 text-[12px] font-medium text-[var(--console-ink)] ring-1 ring-[var(--console-line)] transition hover:bg-white disabled:opacity-60"
      >
        <RefreshCw className={cn("size-3.5", pending && "animate-spin")} />
        {pending ? "Refreshing…" : "Refresh all"}
      </button>
      {state.error ? (
        <p className="max-w-[260px] text-right text-[11px] text-red-600">{state.error}</p>
      ) : state.ok ? (
        <p className="text-[11px] text-[var(--console-muted)]">All sources refreshed</p>
      ) : null}
    </form>
  );
}
