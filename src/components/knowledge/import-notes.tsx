"use client";

import { useActionState } from "react";
import { Upload } from "lucide-react";
import { importNotesAction, type ImportNotesState } from "@/app/knowledge-actions";
import { Button } from "@/components/ui/button";

const INITIAL: ImportNotesState = { error: null, imported: 0, warnings: [] };

/** Upload existing `.md` files (e.g. an Obsidian folder) as notes. */
export function ImportNotes() {
  const [state, formAction, pending] = useActionState(importNotesAction, INITIAL);

  return (
    <form action={formAction} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="file"
          name="files"
          accept=".md,.markdown,.txt,text/markdown"
          multiple
          className="min-w-0 flex-1 text-[12px] text-[var(--console-muted)] file:mr-2 file:rounded-md file:border-0 file:bg-[var(--console-panel)] file:px-2 file:py-1 file:text-[12px] file:text-[var(--console-ink)]"
        />
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={pending}
          className="gap-1.5 text-[12px]"
        >
          <Upload className="size-3.5" />
          {pending ? "Importing…" : "Import"}
        </Button>
      </div>
      {state.error ? (
        <p role="alert" className="text-[12px] text-red-600">
          {state.error}
        </p>
      ) : state.imported > 0 || state.warnings.length > 0 ? (
        <div className="text-[12px] text-[var(--console-muted)]">
          <p>
            Imported {state.imported} note{state.imported === 1 ? "" : "s"}.
          </p>
          {state.warnings.length > 0 ? (
            <ul className="mt-1 list-disc pl-4 text-amber-700">
              {state.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}
