import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { NoteEditor } from "@/components/knowledge/note-editor";
import { getViewer } from "@/lib/auth";

export default async function NewNotePage() {
  const viewer = await getViewer();
  if (!viewer) notFound();

  return (
    <div className="mx-auto w-full max-w-[760px] space-y-5 px-5 py-6 md:px-8 md:py-8">
      <div>
        <Link
          href="/app/knowledge"
          className="inline-flex items-center gap-1.5 text-[12px] text-[var(--console-faint)] transition hover:text-[var(--console-accent)]"
        >
          <ArrowLeft className="size-3" />
          Knowledge
        </Link>
        <h1 className="mt-2 text-[22px] font-semibold tracking-tight text-[var(--console-ink)]">
          New note
        </h1>
      </div>
      <NoteEditor />
    </div>
  );
}
