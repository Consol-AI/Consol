import { sql } from "@/lib/db";
import { createId } from "@/lib/id";
import { documentId, KnowledgeError } from "@/lib/knowledge/base";
import { normalizeTags } from "@/lib/knowledge/markdown";
import type {
  KnowledgeDocument,
  KnowledgeSource,
  KnowledgeWriteInput,
} from "@/lib/knowledge/types";

export const NOTES_SOURCE_ID = "notes";
export const MAX_NOTE_TITLE = 200;
export const MAX_NOTE_BODY = 100_000;

type NoteRow = {
  id: string;
  title: string;
  body: string;
  tags: unknown;
  updated_at: string | Date;
};

function toDocument(row: NoteRow): KnowledgeDocument {
  const tags = Array.isArray(row.tags)
    ? normalizeTags(row.tags.map(String))
    : typeof row.tags === "string"
      ? normalizeTags(JSON.parse(row.tags) as string[])
      : [];
  return {
    id: documentId(NOTES_SOURCE_ID, row.id),
    sourceId: NOTES_SOURCE_ID,
    localId: row.id,
    title: row.title,
    body: row.body,
    tags,
    updatedAt: new Date(row.updated_at).toISOString(),
    sourceUri: `/app/knowledge/${row.id}`,
  };
}

/** Markdown notes stored in Postgres, scoped to one workspace. */
export function notesSource(organizationId: string): KnowledgeSource {
  return {
    id: NOTES_SOURCE_ID,
    name: "Workspace notes",
    capabilities: { write: true },

    async list() {
      const rows = await sql<NoteRow>(
        `select id, title, body, tags, updated_at from knowledge_notes
         where organization_id = $1 order by updated_at desc`,
        [organizationId],
      );
      return rows.map(toDocument);
    },

    async read(localId) {
      const [row] = await sql<NoteRow>(
        `select id, title, body, tags, updated_at from knowledge_notes
         where organization_id = $1 and id = $2`,
        [organizationId, localId],
      );
      return row ? toDocument(row) : null;
    },

    async write(input: KnowledgeWriteInput) {
      const title = input.title.trim().slice(0, MAX_NOTE_TITLE);
      if (!title) throw new KnowledgeError("A note needs a title.");
      if (input.body.length > MAX_NOTE_BODY) {
        throw new KnowledgeError(
          `Notes are limited to ${MAX_NOTE_BODY.toLocaleString()} characters.`,
        );
      }
      const tags = JSON.stringify(normalizeTags(input.tags));

      if (input.localId) {
        const [row] = await sql<NoteRow>(
          `update knowledge_notes
           set title = $3, body = $4, tags = $5::jsonb, updated_by = $6, updated_at = now()
           where organization_id = $1 and id = $2
           returning id, title, body, tags, updated_at`,
          [organizationId, input.localId, title, input.body, tags, input.actorSub],
        );
        if (!row) throw new KnowledgeError("Note not found.");
        return toDocument(row);
      }

      const [row] = await sql<NoteRow>(
        `insert into knowledge_notes (id, organization_id, title, body, tags, created_by, updated_by)
         values ($1, $2, $3, $4, $5::jsonb, $6, $6)
         returning id, title, body, tags, updated_at`,
        [createId("kbn"), organizationId, title, input.body, tags, input.actorSub],
      );
      return toDocument(row!);
    },

    async remove(localId) {
      const rows = await sql<{ id: string }>(
        `delete from knowledge_notes where organization_id = $1 and id = $2 returning id`,
        [organizationId, localId],
      );
      return rows.length > 0;
    },
  };
}
