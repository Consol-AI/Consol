"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Save,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { Message } from "@/lib/factory";
import type {
  KnowledgeProposalAction,
  KnowledgeProposalView,
} from "@/lib/knowledge-proposals/types";
import { cn } from "@/lib/utils";

type Props = {
  proposal: KnowledgeProposalView;
  onChange: (proposal: KnowledgeProposalView) => void;
  /** Thread message the server posted once the entry was saved. */
  onMessage: (message: Message) => void;
};

type Latest = { title: string; body: string; updatedAt: string };

type ErrorPayload = {
  error?: string;
  proposal?: KnowledgeProposalView | null;
  latest?: Latest | null;
};

function tagText(tags: string[]): string {
  return tags.join(", ");
}

function parseTags(text: string): string[] {
  return text
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

export function KnowledgeProposalBlock({ proposal, onChange, onMessage }: Props) {
  const [action, setAction] = useState<KnowledgeProposalAction>(proposal.action);
  const [title, setTitle] = useState(proposal.title);
  const [body, setBody] = useState(proposal.body);
  const [tags, setTags] = useState(tagText(proposal.tags));
  const [itemIds, setItemIds] = useState(proposal.work_items.map((w) => w.id));
  const [baseUpdatedAt, setBaseUpdatedAt] = useState<string | null>(null);
  const [latest, setLatest] = useState<Latest | null>(null);
  const [busy, setBusy] = useState<"save" | "dismiss" | null>(null);
  const [error, setError] = useState<string | null>(proposal.error);

  const open = proposal.state === "proposed";
  const canSave = Boolean(title.trim() && body.trim());

  async function save() {
    if (!canSave || busy) return;
    setBusy("save");
    setError(null);
    try {
      const res = await fetch(`/api/knowledge-proposals/${proposal.id}/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          title,
          body,
          tags: parseTags(tags),
          workItemIds: itemIds,
          baseUpdatedAt,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (ErrorPayload & { message?: Message | null })
        | null;
      if (!res.ok) {
        if (data?.proposal) onChange(data.proposal);
        setLatest(data?.latest ?? null);
        throw new Error(data?.error || `Save failed (${res.status})`);
      }
      setLatest(null);
      if (data?.proposal) onChange(data.proposal);
      if (data?.message) onMessage(data.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the entry");
    } finally {
      setBusy(null);
    }
  }

  async function dismiss() {
    if (busy) return;
    setBusy("dismiss");
    setError(null);
    try {
      const res = await fetch(`/api/knowledge-proposals/${proposal.id}/dismiss`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => null)) as ErrorPayload | null;
      if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
      if (data?.proposal) onChange(data.proposal);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not dismiss");
    } finally {
      setBusy(null);
    }
  }

  /** After a conflict: show the entry as it is now; the user re-applies. */
  function reloadLatest() {
    if (!latest) return;
    setTitle(latest.title);
    setBody(latest.body);
    setBaseUpdatedAt(latest.updatedAt);
    setLatest(null);
    setError(null);
  }

  if (proposal.state === "dismissed" || proposal.state === "superseded") {
    return (
      <div className="mr-8 flex items-center gap-2 rounded-lg border border-dashed border-[var(--console-line)] px-3.5 py-2 text-[12px] text-[var(--console-faint)]">
        <X className="size-3.5" aria-hidden />
        <span className="min-w-0 truncate">
          {proposal.state === "dismissed"
            ? "Knowledge base draft dismissed"
            : "Replaced by a newer draft"}{" "}
          · {proposal.title || "Untitled"}
        </span>
      </div>
    );
  }

  const shownAction = open ? action : proposal.action;
  const badge =
    shownAction === "update" && proposal.target
      ? `Update “${proposal.target.title}”`
      : "Create";
  const shownItems = proposal.work_items.filter(
    (item) => !open || itemIds.includes(item.id),
  );

  return (
    <section
      aria-label="Knowledge base entry"
      className="mr-8 rounded-xl bg-[var(--console-surface)] ring-1 ring-[var(--console-accent)]/40"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--console-line)] px-3.5 py-2.5">
        <p className="flex min-w-0 items-center gap-2 text-[12px] font-semibold text-[var(--console-ink)]">
          <BookOpen
            className="size-3.5 shrink-0 text-[var(--console-accent)]"
            aria-hidden
          />
          <span className="truncate">Knowledge base</span>
          <span className="truncate rounded bg-[var(--console-panel)] px-1.5 py-0.5 text-[11px] font-medium">
            {badge}
          </span>
        </p>
        {open && proposal.target ? (
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => setAction(action === "update" ? "create" : "update")}
            className="text-[11px] font-medium text-[var(--console-accent)] hover:text-[var(--console-accent-hover)] disabled:opacity-50"
          >
            {action === "update" ? "Create new instead" : `Update “${proposal.target.title}” instead`}
          </button>
        ) : null}
      </header>

      <div className="space-y-3 px-3.5 py-3">
        {open ? (
          <>
            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium text-[var(--console-ink)]">
                Title
              </span>
              <Input
                value={title}
                maxLength={200}
                onChange={(e) => setTitle(e.target.value)}
                className="h-9 border-[var(--console-line)] bg-white text-[13px]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium text-[var(--console-ink)]">
                Body <span className="font-normal text-[var(--console-faint)]">(markdown)</span>
              </span>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                className="min-h-48 border-[var(--console-line)] bg-white font-mono text-[12px]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-[12px] font-medium text-[var(--console-ink)]">
                Tags <span className="font-normal text-[var(--console-faint)]">(comma-separated)</span>
              </span>
              <Input
                value={tags}
                onChange={(e) => setTags(e.target.value)}
                className="h-9 border-[var(--console-line)] bg-white text-[13px]"
              />
            </label>
          </>
        ) : (
          <div>
            <p className="text-[13px] font-medium text-[var(--console-ink)]">
              {proposal.title}
            </p>
            <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-[12px] text-[var(--console-muted)]">
              {proposal.body}
            </p>
          </div>
        )}

        {shownItems.length ? (
          <div>
            <p className="text-[10px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
              Linked work items
            </p>
            <ul className="mt-1 flex flex-wrap gap-1.5">
              {shownItems.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center gap-1 rounded-md bg-[var(--console-panel)] px-2 py-1 text-[11px] text-[var(--console-ink)]"
                >
                  <Link href={item.href} className="max-w-[220px] truncate hover:underline">
                    {item.title}
                  </Link>
                  {open ? (
                    <button
                      type="button"
                      aria-label={`Unlink ${item.title}`}
                      disabled={Boolean(busy)}
                      onClick={() => setItemIds((prev) => prev.filter((id) => id !== item.id))}
                      className="text-[var(--console-faint)] hover:text-[var(--console-ink)]"
                    >
                      <X className="size-3" aria-hidden />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-red-50 px-2.5 py-1.5 text-[12px] text-red-700"
          >
            <span className="min-w-0">{error}</span>
            {open && latest ? (
              <span className="flex gap-2">
                <button type="button" onClick={reloadLatest} className="font-medium underline">
                  Reload entry
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAction("create");
                    setLatest(null);
                    setError(null);
                  }}
                  className="font-medium underline"
                >
                  Save as new entry
                </button>
              </span>
            ) : null}
          </div>
        ) : null}

        {open ? (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 border-[var(--console-line)] text-[12px]"
              onClick={dismiss}
              disabled={Boolean(busy)}
            >
              {busy === "dismiss" ? (
                <Loader2 className="size-3 animate-spin" aria-hidden />
              ) : (
                <X className="size-3" aria-hidden />
              )}
              Dismiss
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1 bg-primary text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
              onClick={save}
              disabled={!canSave || Boolean(busy)}
              title={canSave ? undefined : "Add a title and body first"}
            >
              {busy === "save" ? (
                <Loader2 className="size-3 animate-spin" aria-hidden />
              ) : error ? (
                <RefreshCw className="size-3" aria-hidden />
              ) : (
                <Save className="size-3" aria-hidden />
              )}
              {error ? "Retry" : "Save to knowledge base"}
            </Button>
          </div>
        ) : null}

        {proposal.state === "writing" ? (
          <p className="flex items-center gap-2 text-[12px] text-[var(--console-muted)]">
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            Saving…
          </p>
        ) : null}

        {proposal.state === "confirmed" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--console-panel)] px-3 py-2">
            <p className="flex min-w-0 items-center gap-2 text-[12px] text-[var(--console-ink)]">
              <CheckCircle2
                className="size-3.5 shrink-0 text-[var(--console-accent)]"
                aria-hidden
              />
              <span className="truncate">
                {proposal.action === "update" ? "Updated" : "Saved"} in the knowledge base
              </span>
            </p>
            {proposal.note ? (
              <Link
                href={proposal.note.href}
                className={cn(
                  "inline-flex items-center gap-0.5 text-[12px] font-medium",
                  "text-[var(--console-accent)] hover:text-[var(--console-accent-hover)]",
                )}
              >
                Open entry
                <ArrowUpRight className="size-3" aria-hidden />
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
