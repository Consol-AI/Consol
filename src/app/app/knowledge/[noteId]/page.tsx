import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { NoteEditor } from "@/components/knowledge/note-editor";
import { getViewer } from "@/lib/auth";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { formatRelativeTime } from "@/lib/issues/stage-meta";
import { knowledgeBaseForOrg, NOTES_SOURCE_ID } from "@/lib/knowledge";

export default async function NotePage({
  params,
  searchParams,
}: {
  params: Promise<{ noteId: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { noteId } = await params;
  const { saved } = await searchParams;
  const viewer = await getViewer();
  if (!viewer) notFound();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) notFound();

  // Scoped to the viewer's workspace: other workspaces' notes read as missing.
  const note = await knowledgeBaseForOrg(org.id).read(`${NOTES_SOURCE_ID}:${noteId}`);
  if (!note) notFound();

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
          {note.title}
        </h1>
        <p className="mt-1 text-[12px] text-[var(--console-faint)]">
          {saved === "1" ? "Saved · " : ""}updated {formatRelativeTime(note.updatedAt)} · id{" "}
          <code className="rounded bg-[var(--console-panel)] px-1">{note.id}</code>
        </p>
      </div>
      <NoteEditor
        key={note.updatedAt}
        note={{ id: note.localId, title: note.title, body: note.body, tags: note.tags }}
      />
    </div>
  );
}
