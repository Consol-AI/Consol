import { sql } from "@/lib/db";
import { addMessage, assertOrgAccess, type Message } from "@/lib/factory";
import { createId } from "@/lib/id";
import { knowledgeBaseForOrg, NOTES_SOURCE_ID } from "@/lib/knowledge";
import {
  confirmKnowledgeProposalWith,
  dismissKnowledgeProposalWith,
  getKnowledgeProposalFor,
  type ConfirmInput,
  type KnowledgeActionResult,
  type KnowledgeProposalRecord,
  type KnowledgeProposalStore,
  type LatestEntry,
} from "@/lib/knowledge-proposals/confirm";
import {
  extractWorkItemIds,
  type InferredKnowledgeDraft,
  type KnowledgeCandidate,
  type WorkItemContext,
} from "@/lib/knowledge-proposals/infer";
import {
  knowledgeHref,
  type KnowledgeProposalView,
} from "@/lib/knowledge-proposals/types";
import { listProposals } from "@/lib/proposals";
import { assertSessionAccess } from "@/lib/sessions";
import { workItemHref } from "@/lib/work-links";

export type * from "@/lib/knowledge-proposals/types";

type Row = Omit<
  KnowledgeProposalRecord,
  | "tags"
  | "work_item_ids"
  | "base_updated_at"
  | "requested_at"
  | "created_at"
  | "updated_at"
> & {
  tags: unknown;
  work_item_ids: unknown;
  base_updated_at: string | Date | null;
  requested_at: string | Date;
  created_at: string | Date;
  updated_at: string | Date;
};

const SELECT = `
  select kp.id, kp.organization_id, kp.session_id, kp.message_id, kp.action,
         kp.target_note_id, kp.target_title, kp.base_updated_at, kp.title, kp.body,
         kp.tags, kp.work_item_ids, kp.state, kp.error, kp.note_id, kp.created_by,
         coalesce(sm.created_at, kp.created_at) as requested_at,
         kp.created_at, kp.updated_at
  from knowledge_proposals kp
  left join messages sm on sm.id = kp.source_message_id`;

function iso(value: string | Date): string {
  return new Date(value).toISOString();
}

function list(raw: unknown): string[] {
  const value = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  return Array.isArray(value) ? value.map(String) : [];
}

function toRecord(row: Row): KnowledgeProposalRecord {
  return {
    ...row,
    tags: list(row.tags),
    work_item_ids: list(row.work_item_ids),
    base_updated_at: row.base_updated_at ? iso(row.base_updated_at) : null,
    requested_at: iso(row.requested_at),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
  };
}

async function getRecord(id: string): Promise<KnowledgeProposalRecord | null> {
  const [row] = await sql<Row>(`${SELECT} where kp.id = $1`, [id]);
  return row ? toRecord(row) : null;
}

async function workItemTitles(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await sql<{ id: string; title: string }>(
    `select id, title from work_items
     where id in (select jsonb_array_elements_text($1::jsonb)) and deleted_at is null`,
    [JSON.stringify([...new Set(ids)])],
  );
  return new Map(rows.map((row) => [row.id, row.title]));
}

function toView(
  record: KnowledgeProposalRecord,
  titles: Map<string, string>,
): KnowledgeProposalView {
  return {
    id: record.id,
    message_id: record.message_id,
    action: record.action,
    target: record.target_note_id
      ? { id: record.target_note_id, title: record.target_title ?? "Existing entry" }
      : null,
    title: record.title,
    body: record.body,
    tags: record.tags,
    work_items: record.work_item_ids
      .filter((id) => titles.has(id))
      .map((id) => ({ id, title: titles.get(id)!, href: workItemHref({ id }) })),
    state: record.state,
    error: record.error,
    note: record.note_id
      ? { id: record.note_id, href: knowledgeHref(record.note_id) }
      : null,
    created_at: record.created_at,
  };
}

async function viewOf(record: KnowledgeProposalRecord): Promise<KnowledgeProposalView> {
  return toView(record, await workItemTitles(record.work_item_ids));
}

/** Postgres-backed store for the confirm logic in `confirm.ts`. */
export const knowledgeProposalStore: KnowledgeProposalStore = {
  get: getRecord,

  async checkAccess(record, viewerSub) {
    if (!(await assertOrgAccess(record.organization_id, viewerSub))) {
      return {
        ok: false,
        status: 403,
        error: "You're not a member of this workspace, so you can't write to its knowledge base.",
      };
    }
    if (record.session_id) {
      const access = await assertSessionAccess(record.session_id, viewerSub);
      if (!access.ok) return { ok: false, status: 404, error: "Proposal not found" };
    }
    return { ok: true };
  },

  async claim(id, draft, viewerSub) {
    const rows = await sql<{ id: string }>(
      `update knowledge_proposals
       set state = 'writing', action = $2, title = $3, body = $4, tags = $5::jsonb,
           work_item_ids = $6::jsonb, error = null, confirmed_by = $7, updated_at = now()
       where id = $1 and state = 'proposed'
       returning id`,
      [
        id,
        draft.action,
        draft.title,
        draft.body,
        JSON.stringify(draft.tags),
        JSON.stringify(draft.workItemIds),
        viewerSub,
      ],
    );
    return Boolean(rows[0]);
  },

  async markConfirmed(id, noteId) {
    await sql(
      `update knowledge_proposals
       set state = 'confirmed', note_id = $2, error = null, updated_at = now()
       where id = $1`,
      [id, noteId],
    );
  },

  async release(id, error) {
    await sql(
      `update knowledge_proposals
       set state = 'proposed', error = $2, updated_at = now()
       where id = $1 and state = 'writing'`,
      [id, error],
    );
  },

  async dismiss(id) {
    const rows = await sql<{ id: string }>(
      `update knowledge_proposals set state = 'dismissed', updated_at = now()
       where id = $1 and state = 'proposed' returning id`,
      [id],
    );
    return Boolean(rows[0]);
  },

  async findWrittenNoteId(proposalId) {
    const [row] = await sql<{ id: string }>(
      `select id from knowledge_notes
       where origin->>'proposal_id' = $1
       order by created_at asc limit 1`,
      [proposalId],
    );
    return row ? `${NOTES_SOURCE_ID}:${row.id}` : null;
  },

  async postMessage(record, content) {
    if (!record.session_id) return null;
    return addMessage({
      organizationId: record.organization_id,
      sessionId: record.session_id,
      role: "assistant",
      content,
      authorName: "Forge AI",
    });
  },
};

/** Knowledge proposals in one chat session, oldest first. */
export async function listKnowledgeProposals(
  organizationId: string,
  scope: { sessionId: string },
): Promise<KnowledgeProposalView[]> {
  const rows = await sql<Row>(
    `${SELECT}
     where kp.organization_id = $1 and kp.session_id = $2
     order by kp.created_at asc`,
    [organizationId, scope.sessionId],
  );
  const records = rows.map(toRecord);
  const titles = await workItemTitles(records.flatMap((r) => r.work_item_ids));
  return records.map((record) => toView(record, titles));
}

/** Record a draft; any open knowledge proposal in the session is superseded. */
export async function createKnowledgeProposal(input: {
  organizationId: string;
  sessionId: string;
  messageId: string;
  sourceMessageId: string | null;
  draft: InferredKnowledgeDraft;
  createdBy: string;
}): Promise<KnowledgeProposalView> {
  await sql(
    `update knowledge_proposals set state = 'superseded', updated_at = now()
     where organization_id = $1 and session_id = $2 and state = 'proposed'`,
    [input.organizationId, input.sessionId],
  );
  const id = createId("kbp");
  const { draft } = input;
  await sql(
    `insert into knowledge_proposals (
       id, organization_id, session_id, message_id, source_message_id,
       action, target_note_id, target_title, base_updated_at,
       title, body, tags, work_item_ids, created_by
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10, $11, $12::jsonb, $13::jsonb, $14)`,
    [
      id,
      input.organizationId,
      input.sessionId,
      input.messageId,
      input.sourceMessageId,
      draft.action,
      draft.targetId,
      draft.targetTitle,
      draft.baseUpdatedAt,
      draft.title,
      draft.body,
      JSON.stringify(draft.tags),
      JSON.stringify(draft.workItemIds),
      input.createdBy,
    ],
  );
  return viewOf((await getRecord(id))!);
}

/** Display details for an entry page: requester's name and linked work items. */
export async function describeEntryLinks(
  organizationId: string,
  doc: { provenance?: { requestedBy: string }; workItemIds?: string[] },
): Promise<{
  requesterName: string | null;
  workItems: { id: string; title: string; href: string }[];
}> {
  const [titles, members] = await Promise.all([
    workItemTitles(doc.workItemIds ?? []),
    doc.provenance
      ? sql<{ display_name: string }>(
          `select display_name from memberships
           where organization_id = $1 and user_sub = $2 limit 1`,
          [organizationId, doc.provenance.requestedBy],
        )
      : Promise.resolve([]),
  ]);
  return {
    requesterName: members[0]?.display_name || null,
    workItems: (doc.workItemIds ?? [])
      .filter((id) => titles.has(id))
      .map((id) => ({ id, title: titles.get(id)!, href: workItemHref({ id }) })),
  };
}

const MAX_CONTEXT_ITEMS = 15;

/**
 * What Forge needs to draft an entry: existing entries it might update and
 * the work items it may link — this session's started work, work items
 * linked in the conversation, and the workspace brief. Every work item is
 * checked to be live and in this workspace.
 */
export async function gatherKnowledgeContext(input: {
  organizationId: string;
  sessionId: string;
  message: string;
  history: { role: string; content: string }[];
  briefWorkItemIds: string[];
}): Promise<{ candidates: KnowledgeCandidate[]; workItems: WorkItemContext[] }> {
  const kb = knowledgeBaseForOrg(input.organizationId);
  const writable = new Set(
    kb.listSources().filter((s) => s.capabilities.write).map((s) => s.id),
  );
  const recent = input.history.slice(-6);
  const query = [
    input.message,
    ...recent.filter((m) => m.role === "user").map((m) => m.content.slice(0, 400)),
  ].join(" ");
  const hits = await kb.search(query, { limit: 5 }).catch((error: unknown) => {
    console.warn("[knowledge-proposals] candidate search failed", error);
    return [];
  });
  const candidates: KnowledgeCandidate[] = hits.map((hit) => ({
    id: hit.document.id,
    title: hit.document.title,
    snippet: hit.snippet,
    body: hit.document.body,
    updatedAt: hit.document.updatedAt,
    writable: writable.has(hit.document.sourceId),
  }));

  const sessionItemIds = (
    await listProposals(input.organizationId, { sessionId: input.sessionId })
  )
    .filter((p) => p.state === "confirmed" && p.work_item)
    .map((p) => p.work_item!.id);
  const linkedIds = extractWorkItemIds([
    ...recent.map((m) => m.content),
    input.message,
  ]);
  const ordered = [
    ...new Set([...input.briefWorkItemIds, ...linkedIds, ...sessionItemIds]),
  ].slice(-MAX_CONTEXT_ITEMS);
  if (!ordered.length) return { candidates, workItems: [] };

  const rows = await sql<{
    id: string;
    title: string;
    body: string;
    inputs: unknown;
  }>(
    `select wi.id, wi.title, wi.body, wi.inputs from work_items wi
     join processes p on p.id = wi.process_id
     where wi.id in (select jsonb_array_elements_text($1::jsonb))
       and wi.deleted_at is null and p.organization_id = $2`,
    [JSON.stringify(ordered), input.organizationId],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  const fromSession = new Set(sessionItemIds);
  const workItems: WorkItemContext[] = [];
  for (const id of ordered) {
    const row = byId.get(id);
    if (!row) continue;
    const raw =
      typeof row.inputs === "string" ? (JSON.parse(row.inputs) as unknown) : row.inputs;
    const inputs = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const text = (key: string) =>
      typeof inputs[key] === "string" ? (inputs[key] as string) : "";
    workItems.push({
      id: row.id,
      title: row.title,
      goal: text("goal") || row.body || "",
      acceptance: text("acceptance"),
      fromSession: fromSession.has(row.id),
    });
  }
  // Session-started work last, newest last, so the fallback picks it.
  workItems.sort(
    (a, b) =>
      Number(a.fromSession) - Number(b.fromSession) ||
      (a.fromSession
        ? sessionItemIds.indexOf(a.id) - sessionItemIds.indexOf(b.id)
        : 0),
  );
  return { candidates, workItems };
}

export type KnowledgeProposalResult =
  | { ok: true; proposal: KnowledgeProposalView; message?: Message | null }
  | {
      ok: false;
      status: number;
      error: string;
      proposal?: KnowledgeProposalView;
      latest?: LatestEntry;
    };

async function present(
  result: KnowledgeActionResult,
): Promise<KnowledgeProposalResult> {
  if (result.ok) {
    return {
      ok: true,
      proposal: await viewOf(result.record),
      message: (result.message as Message | null | undefined) ?? null,
    };
  }
  return {
    ok: false,
    status: result.status,
    error: result.error,
    ...(result.record ? { proposal: await viewOf(result.record) } : {}),
    ...(result.latest ? { latest: result.latest } : {}),
  };
}

export async function getKnowledgeProposalForViewer(
  id: string,
  viewerSub: string,
): Promise<KnowledgeProposalResult> {
  return present(
    await getKnowledgeProposalFor(knowledgeProposalStore, id, viewerSub),
  );
}

export async function dismissKnowledgeProposal(
  id: string,
  viewerSub: string,
): Promise<KnowledgeProposalResult> {
  return present(
    await dismissKnowledgeProposalWith(knowledgeProposalStore, id, viewerSub),
  );
}

export async function confirmKnowledgeProposal(
  input: ConfirmInput,
): Promise<KnowledgeProposalResult> {
  const record = await getRecord(input.id);
  // The knowledge base is resolved from the proposal's own workspace.
  const kb = knowledgeBaseForOrg(record?.organization_id ?? "");
  return present(
    await confirmKnowledgeProposalWith(
      { store: knowledgeProposalStore, kb },
      input,
    ),
  );
}
