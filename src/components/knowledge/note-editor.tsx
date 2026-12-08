"use client";

import { useActionState, useState } from "react";
import { Eye, Pencil, Trash2 } from "lucide-react";
import {
  deleteNoteAction,
  saveNoteAction,
  type NoteFormState,
} from "@/app/knowledge-actions";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

const INITIAL: NoteFormState = { error: null };

export function NoteEditor({
  note,
}: {
  note?: { id: string; title: string; body: string; tags: string[] };
}) {
  const [state, formAction, pending] = useActionState(saveNoteAction, INITIAL);
  const [body, setBody] = useState(note?.body ?? "");
  const [preview, setPreview] = useState(false);

  return (
    <div className="space-y-3">
      <form
        action={formAction}
        className="overflow-hidden rounded-xl bg-[var(--console-surface)] shadow-[var(--console-shadow)] ring-1 ring-[var(--console-line)]"
      >
        {note ? <input type="hidden" name="noteId" value={note.id} /> : null}
        <div className="space-y-3 border-b border-[var(--console-line)] px-4 py-4">
          <label className="block">
            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
              Title
            </span>
            <Input
              name="title"
              defaultValue={note?.title ?? ""}
              placeholder="Defaults to the first # heading"
              maxLength={200}
              className="mt-1 text-[13px]"
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
              Tags
            </span>
            <Input
              name="tags"
              defaultValue={note?.tags.join(", ") ?? ""}
              placeholder="comma separated, e.g. runbook, api — tag “pinned” to include in every agent prompt"
              className="mt-1 text-[13px]"
            />
          </label>
        </div>

        <div className="flex items-center justify-between gap-2 px-4 pt-3">
          <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--console-faint)]">
            Markdown
          </span>
          <button
            type="button"
            onClick={() => setPreview((p) => !p)}
            className="inline-flex items-center gap-1 text-[12px] text-[var(--console-muted)] transition hover:text-[var(--console-accent)]"
          >
            {preview ? <Pencil className="size-3" /> : <Eye className="size-3" />}
            {preview ? "Edit" : "Preview"}
          </button>
        </div>
        <div className="px-4 pb-4 pt-2">
          <Textarea
            name="body"
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder={"# Deploy runbook\n\nSteps, decisions, conventions… Frontmatter (title, tags) is understood."}
            className={cn(
              "min-h-[320px] font-mono text-[12.5px] leading-relaxed",
              preview && "hidden",
            )}
          />
          {preview ? (
            <div className="min-h-[320px] rounded-lg border border-[var(--console-line)] px-3 py-2.5">
              {body.trim() ? (
                <Markdown>{body}</Markdown>
              ) : (
                <p className="text-[12px] text-[var(--console-faint)]">Nothing to preview.</p>
              )}
            </div>
          ) : null}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-[var(--console-line)] px-4 py-3">
          <p
            className={cn(
              "text-[12px]",
              state.error ? "text-red-600" : "text-[var(--console-faint)]",
            )}
            role={state.error ? "alert" : undefined}
          >
            {state.error ?? "Agents and Forge chat read relevant notes automatically."}
          </p>
          <Button
            type="submit"
            disabled={pending}
            className="h-8 bg-primary text-[12px] text-primary-foreground hover:bg-[var(--console-accent-hover)]"
          >
            {pending ? "Saving…" : note ? "Save note" : "Create note"}
          </Button>
        </footer>
      </form>

      {note ? (
        <form
          action={deleteNoteAction}
          onSubmit={(event) => {
            if (!window.confirm(`Delete “${note.title}”?`)) event.preventDefault();
          }}
          className="flex justify-end"
        >
          <input type="hidden" name="noteId" value={note.id} />
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="gap-1.5 text-[12px] text-[var(--console-faint)] hover:text-red-600"
          >
            <Trash2 className="size-3.5" />
            Delete note
          </Button>
        </form>
      ) : null}
    </div>
  );
}
