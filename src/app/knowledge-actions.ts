"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import {
  KnowledgeError,
  knowledgeBaseForOrg,
  NOTES_SOURCE_ID,
} from "@/lib/knowledge";
import { normalizeTags, parseMarkdownNote } from "@/lib/knowledge/markdown";

const MAX_IMPORT_FILES = 50;
const MAX_IMPORT_BYTES = 200_000;

async function viewerKnowledgeBase() {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    throw new Error("Forbidden");
  }
  return { viewer, kb: knowledgeBaseForOrg(org.id) };
}

export type NoteFormState = { error: string | null };

/**
 * Create or update a note. Pasted markdown may carry frontmatter: its
 * title / tags fill in whatever the form left empty.
 */
export async function saveNoteAction(
  _prev: NoteFormState,
  formData: FormData,
): Promise<NoteFormState> {
  const { viewer, kb } = await viewerKnowledgeBase();
  const noteId = String(formData.get("noteId") ?? "").trim() || undefined;
  const parsed = parseMarkdownNote(String(formData.get("body") ?? ""));
  const formTitle = String(formData.get("title") ?? "").trim();
  const formTags = normalizeTags(String(formData.get("tags") ?? ""));

  let savedId: string;
  try {
    const doc = await kb.write(NOTES_SOURCE_ID, {
      localId: noteId,
      title: formTitle || parsed.title,
      body: parsed.body,
      tags: [...formTags, ...parsed.tags],
      actorSub: viewer.sub,
    });
    savedId = doc.localId;
  } catch (error) {
    if (error instanceof KnowledgeError) return { error: error.message };
    throw error;
  }

  revalidatePath("/app/knowledge");
  revalidatePath(`/app/knowledge/${savedId}`);
  redirect(`/app/knowledge/${savedId}?saved=1`);
}

export async function deleteNoteAction(formData: FormData) {
  const { kb } = await viewerKnowledgeBase();
  const noteId = String(formData.get("noteId") ?? "").trim();
  if (noteId) await kb.remove(`${NOTES_SOURCE_ID}:${noteId}`);
  revalidatePath("/app/knowledge");
  redirect("/app/knowledge");
}

export type ImportNotesState = {
  error: string | null;
  imported: number;
  warnings: string[];
};

/** Upload `.md` files; each becomes a note (frontmatter title/tags respected). */
export async function importNotesAction(
  _prev: ImportNotesState,
  formData: FormData,
): Promise<ImportNotesState> {
  const { viewer, kb } = await viewerKnowledgeBase();
  const files = formData
    .getAll("files")
    .filter((f): f is File => typeof f === "object" && f !== null && "text" in f)
    .filter((f) => f.size > 0);
  if (files.length === 0) {
    return { error: "Choose one or more .md files.", imported: 0, warnings: [] };
  }
  if (files.length > MAX_IMPORT_FILES) {
    return {
      error: `Import up to ${MAX_IMPORT_FILES} files at a time.`,
      imported: 0,
      warnings: [],
    };
  }

  let imported = 0;
  const warnings: string[] = [];
  for (const file of files) {
    if (!/\.(md|markdown|txt)$/i.test(file.name)) {
      warnings.push(`${file.name}: skipped (not a markdown file).`);
      continue;
    }
    if (file.size > MAX_IMPORT_BYTES) {
      warnings.push(`${file.name}: skipped (larger than 200 KB).`);
      continue;
    }
    const parsed = parseMarkdownNote(await file.text(), { filename: file.name });
    for (const warning of parsed.warnings) {
      console.warn(`[knowledge] ${file.name}: ${warning}`);
      warnings.push(`${file.name}: ${warning}`);
    }
    try {
      await kb.write(NOTES_SOURCE_ID, {
        title: parsed.title,
        body: parsed.body,
        tags: parsed.tags,
        actorSub: viewer.sub,
      });
      imported += 1;
    } catch (error) {
      if (!(error instanceof KnowledgeError)) throw error;
      warnings.push(`${file.name}: ${error.message}`);
    }
  }

  revalidatePath("/app/knowledge");
  return { error: null, imported, warnings };
}
