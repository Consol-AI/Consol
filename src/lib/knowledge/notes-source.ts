import { sql } from "@/lib/db";
import { createId } from "@/lib/id";
import {
  documentId,
  KnowledgeError,
  MAX_NOTE_BODY,
  MAX_NOTE_TITLE,
  validateNoteWrite,
} from "@/lib/knowledge/base";
import { normalizeTags } from "@/lib/knowledge/markdown";
import type {
  KnowledgeDocument,
  KnowledgeSource,
  KnowledgeWriteInput,
} from "@/lib/knowledge/types";

export const NOTES_SOURCE_ID = "notes";
export { MAX_NOTE_BODY, MAX_NOTE_TITLE };

type NoteRow = {
  id: string;
  title: string;
  body: string;
  tags: unknown;
  updated_at: string | Date;
  requested_by: string | null;
  requested_at: string | Date | null;
  origin: unknown;
  work_item_ids?: unknown;
};

const NOTE_COLUMNS =
  "id, title, body, tags, updated_at, requested_by, requested_at, origin";

function parseJson(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function stringRecord(raw: unknown): Record<string, string> {
  const value = parseJson(raw);
  const out: Record<string, string> = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === "string") out[key] = entry;
    }
  }
  return out;
}

function stringList(raw: unknown): string[] {
  const value = parseJson(raw);
  return Array.isArray(value) ? value.map(String) : [];
}

function toDocument(row: NoteRow): KnowledgeDocument {
  const doc: KnowledgeDocument = {
    id: documentId(NOTES_SOURCE_ID, row.id),
    sourceId: NOTES_SOURCE_ID,
    localId: row.id,
    title: row.title,
    body: row.body,
    tags: normalizeTags(stringList(row.tags)),
    updatedAt: new Date(row.updated_at).toISOString(),
    sourceUri: `/app/knowledge/${row.id}`,
  };
  if (row.requested_by && row.requested_at) {
    doc.provenance = {
      requestedBy: row.requested_by,
      requestedAt: new Date(row.requested_at).toISOString(),
      origin: stringRecord(row.origin),
    };
  }
  if (row.work_item_ids !== undefined) {
    doc.workItemIds = stringList(row.work_item_ids);
  }
  return doc;
}

/**
 * Replace a note's work item links inside the same statement as the note
 * write (data-modifying CTEs run atomically). Only live work items in the
 * note's workspace are linked. `$1` is the organization id; `idParam` holds
 * the JSON array of work item ids.
 */
function withLinks(noteCte: string, idParam: number): string {
  return `with note as (${noteCte}),
    wanted as (
      select wi.id from work_items wi
      join processes p on p.id = wi.process_id
      where wi.id in (select jsonb_array_elements_text($${idParam}::jsonb))
        and wi.deleted_at is null and p.organization_id = $1
    ),
    dropped as (
      delete from knowledge_note_links l using note
      where l.note_id = note.id and l.work_item_id not in (select id from wanted)
    ),
    added as (
      insert into knowledge_note_links (note_id, work_item_id)
      select note.id, wanted.id from note, wanted
      on conflict do nothing
    )
    select ${NOTE_COLUMNS} from note`;
}

/** Markdown notes stored in Postgres, scoped to one workspace. */
export function notesSource(organizationId: string): KnowledgeSource {
  return {
    id: NOTES_SOURCE_ID,
    name: "Workspace notes",
    capabilities: { write: true },

    async list() {
      const rows = await sql<NoteRow>(
        `select ${NOTE_COLUMNS} from knowledge_notes
         where organization_id = $1 order by updated_at desc`,
        [organizationId],
      );
      return rows.map(toDocument);
    },

    async read(localId) {
      const [row] = await sql<NoteRow>(
        `select ${NOTE_COLUMNS},
           coalesce((
             select jsonb_agg(l.work_item_id order by l.created_at, l.work_item_id)
             from knowledge_note_links l
             join work_items wi on wi.id = l.work_item_id and wi.deleted_at is null
             where l.note_id = n.id
           ), '[]'::jsonb) as work_item_ids
         from knowledge_notes n
         where organization_id = $1 and id = $2`,
        [organizationId, localId],
      );
      return row ? toDocument(row) : null;
    },

    async write(input: KnowledgeWriteInput) {
      const { title } = validateNoteWrite(input);
      const tags = JSON.stringify(normalizeTags(input.tags));
      const provenance = input.provenance ?? null;
      const links =
        input.workItemIds === undefined
          ? null
          : JSON.stringify([...new Set(input.workItemIds)]);

      // $1 org, $2 id, $3 title, $4 body, $5 tags, $6 actor,
      // $7 requested_by, $8 requested_at, $9 origin, ($10 link ids)
      const params: unknown[] = [
        organizationId,
        input.localId ?? createId("kbn"),
        title,
        input.body,
        tags,
        input.actorSub,
        provenance?.requestedBy ?? null,
        provenance?.requestedAt ?? null,
        provenance ? JSON.stringify(provenance.origin) : null,
      ];
      if (links !== null) params.push(links);

      // Provenance is only overwritten when the write carries one, so a
      // plain UI edit keeps the record of who asked for the entry.
      const noteCte = input.localId
        ? `update knowledge_notes
           set title = $3, body = $4, tags = $5::jsonb, updated_by = $6, updated_at = now(),
               requested_by = coalesce($7, requested_by),
               requested_at = coalesce($8::timestamptz, requested_at),
               origin = coalesce($9::jsonb, origin)
           where organization_id = $1 and id = $2
           returning ${NOTE_COLUMNS}`
        : `insert into knowledge_notes (
             id, organization_id, title, body, tags, created_by, updated_by,
             requested_by, requested_at, origin
           ) values ($2, $1, $3, $4, $5::jsonb, $6, $6, $7, $8::timestamptz, $9::jsonb)
           returning ${NOTE_COLUMNS}`;

      const text = links !== null ? withLinks(noteCte, 10) : noteCte;
      const [row] = await sql<NoteRow>(text, params);
      if (!row) throw new KnowledgeError("Note not found.", "not_found");
      return toDocument(row);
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
