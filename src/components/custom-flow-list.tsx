"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Copy, Plus, Search, Trash2, Workflow } from "lucide-react";
import {
  createCustomFlowAction,
  deleteCustomFlowAction,
  duplicateCustomFlowAction,
} from "@/app/flow-actions";
import { Button } from "@/components/ui/button";
import type { CustomFlowSummary } from "@/lib/flows/custom";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { cn } from "@/lib/utils";

export function CustomFlowList({ flows }: { flows: CustomFlowSummary[] }) {
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return flows;
    return flows.filter(
      (flow) =>
        flow.name.toLowerCase().includes(q) ||
        flow.description.toLowerCase().includes(q),
    );
  }, [flows, query]);

  return (
    <section className="animate-rise mx-auto max-w-[720px] overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--console-line)] px-4 py-3">
        <div>
          <h2 className="text-[13px] font-semibold text-[var(--console-ink)]">
            Your flows
          </h2>
          <p className="mt-0.5 text-[12px] text-[var(--console-muted)]">
            Build on a canvas or describe a flow and let Consol draft it.
          </p>
        </div>
        <form action={createCustomFlowAction}>
          <Button
            type="submit"
            className="h-8 gap-1.5 bg-primary text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
          >
            <Plus className="size-3.5" />
            New flow
          </Button>
        </form>
      </header>

      {flows.length > 3 ? (
        <div className="border-b border-[var(--console-line)] px-4 py-2">
          <label className="flex items-center gap-2 text-[12px] text-[var(--console-muted)]">
            <Search className="size-3.5 text-[var(--console-faint)]" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search flows"
              className="h-7 w-full bg-transparent outline-none placeholder:text-[var(--console-faint)]"
            />
          </label>
        </div>
      ) : null}

      {flows.length === 0 ? (
        <div className="px-6 py-10 text-center">
          <Workflow className="mx-auto size-7 text-[var(--console-faint)]" aria-hidden />
          <p className="mt-3 text-[13px] font-medium text-[var(--console-ink)]">
            No flows yet
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[12px] text-[var(--console-muted)]">
            Create one from scratch, or customize a template below.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <p className="px-4 py-6 text-center text-[12px] text-[var(--console-muted)]">
          No flows match “{query}”.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--console-line)]">
          {visible.map((flow) => (
            <li key={flow.id} className="flex items-start gap-2 px-4 py-3 transition hover:bg-[var(--console-hover)]">
              <Link href={`/app/flows/edit/${flow.id}`} className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[14px] font-semibold tracking-tight text-[var(--console-ink)]">
                    {flow.name}
                  </h3>
                  <span
                    className={cn(
                      "rounded-md px-1.5 py-0.5 text-[10px] font-medium",
                      flow.status === "active"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-[var(--console-panel)] text-[var(--console-muted)]",
                    )}
                  >
                    {flow.status === "active" ? "Active" : "Draft"}
                  </span>
                </div>
                {flow.description ? (
                  <p className="mt-0.5 line-clamp-2 max-w-xl text-[12px] text-[var(--console-muted)]">
                    {flow.description}
                  </p>
                ) : null}
                <p className="mt-1 text-[11px] text-[var(--console-faint)]">
                  {flow.stepCount} step{flow.stepCount === 1 ? "" : "s"} · v
                  {flow.versionNumber} · updated {formatRelativeTime(flow.updatedAt)}
                </p>
              </Link>
              <form action={duplicateCustomFlowAction}>
                <input type="hidden" name="flowId" value={flow.id} />
                <Button
                  type="submit"
                  variant="ghost"
                  size="icon-sm"
                  title="Duplicate"
                  aria-label={`Duplicate ${flow.name}`}
                >
                  <Copy className="size-3.5" />
                </Button>
              </form>
              <form
                action={deleteCustomFlowAction}
                onSubmit={(event) => {
                  if (!window.confirm(`Delete “${flow.name}”?`)) event.preventDefault();
                }}
              >
                <input type="hidden" name="flowId" value={flow.id} />
                <Button
                  type="submit"
                  variant="ghost"
                  size="icon-sm"
                  title="Delete"
                  aria-label={`Delete ${flow.name}`}
                  className="text-[var(--console-faint)] hover:text-red-600"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
