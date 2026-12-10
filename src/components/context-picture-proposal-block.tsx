"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ContextPictureProposalView } from "@/lib/context-picture/types";
import type { Message } from "@/lib/factory";
import { cn } from "@/lib/utils";

function patchLines(proposal: ContextPictureProposalView): string[] {
  const { patch } = proposal;
  const lines: string[] = [];
  for (const g of patch.addGoals ?? []) lines.push(`Goal · ${g}`);
  for (const d of patch.addDecisions ?? []) lines.push(`Decision · ${d}`);
  for (const r of patch.addRequirements ?? []) lines.push(`Requirement · ${r}`);
  for (const q of patch.addOpenQuestions ?? []) {
    lines.push(`Open question · ${q}`);
  }
  for (const q of patch.resolveOpenQuestions ?? []) {
    lines.push(`Resolved · ${q}`);
  }
  if (patch.setNotes?.trim()) lines.push(`Notes · ${patch.setNotes.trim()}`);
  return lines;
}

/**
 * Confirmable Context Picture patch under a Forge reply — same trust model
 * as knowledge / work proposals.
 */
export function ContextPictureProposalBlock({
  proposal,
  onChange,
  onMessage,
}: {
  proposal: ContextPictureProposalView;
  onChange: (next: ContextPictureProposalView) => void;
  onMessage?: (message: Message) => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const lines = patchLines(proposal);
  const open = proposal.state === "proposed";

  function confirm() {
    startTransition(async () => {
      setError(null);
      const res = await fetch(
        `/api/context-picture-proposals/${proposal.id}/confirm`,
        { method: "POST" },
      );
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        setError(detail || "Could not confirm");
        return;
      }
      const data = (await res.json()) as {
        proposal: ContextPictureProposalView;
        message?: Message;
      };
      onChange(data.proposal);
      if (data.message) onMessage?.(data.message);
      router.refresh();
    });
  }

  function dismiss() {
    startTransition(async () => {
      setError(null);
      const res = await fetch(
        `/api/context-picture-proposals/${proposal.id}/dismiss`,
        { method: "POST" },
      );
      if (!res.ok) {
        const detail = await res.text().catch(() => "");
        setError(detail || "Could not dismiss");
        return;
      }
      const data = (await res.json()) as {
        proposal: ContextPictureProposalView;
      };
      onChange(data.proposal);
    });
  }

  if (lines.length === 0 && proposal.state === "dismissed") return null;

  return (
    <div
      className={cn(
        "rounded-xl border border-[var(--console-line)] bg-[var(--console-panel)]/50 px-3.5 py-3",
        proposal.state === "confirmed" && "opacity-80",
        proposal.state === "superseded" && "opacity-50",
      )}
      data-testid="context-picture-proposal"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] font-medium text-[var(--console-ink)]">
          Update Context Picture
        </p>
        <span className="rounded-md bg-[var(--console-panel)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[var(--console-muted)]">
          {proposal.state}
        </span>
      </div>
      <ul className="mt-2 space-y-1">
        {lines.map((line) => (
          <li
            key={line}
            className="text-[12.5px] leading-snug text-[var(--console-ink)]"
          >
            {line}
          </li>
        ))}
      </ul>
      {open ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            className="h-7 gap-1"
            disabled={pending}
            onClick={confirm}
          >
            <Check className="size-3.5" aria-hidden />
            Confirm
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1"
            disabled={pending}
            onClick={dismiss}
          >
            <X className="size-3.5" aria-hidden />
            Dismiss
          </Button>
        </div>
      ) : null}
      {error ? (
        <p className="mt-2 text-[11px] text-destructive">{error.slice(0, 200)}</p>
      ) : null}
    </div>
  );
}
