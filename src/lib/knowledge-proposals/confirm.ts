/**
 * Confirm / dismiss for knowledge base proposals. Storage and the knowledge
 * base are parameters so the rules (claiming, conflict detection, error
 * mapping, crash recovery) are tested without Postgres.
 */
import {
  KnowledgeError,
  knowledgeErrorStatus,
  parseDocumentId,
  type KnowledgeBase,
} from "@/lib/knowledge/base";
import { normalizeTags } from "@/lib/knowledge/markdown";
import {
  knowledgeHref,
  type KnowledgeDraft,
  type KnowledgeProposalAction,
  type KnowledgeProposalState,
} from "@/lib/knowledge-proposals/types";

/** Source new entries are written to. Mirrors `NOTES_SOURCE_ID`. */
export const DEFAULT_WRITE_SOURCE = "notes";

/** A claim older than this with no written entry is treated as crashed. */
export const STALE_WRITING_MS = 60_000;

export const CONFLICT_ERROR =
  "This entry changed since Forge drafted the update. Reload it to see the latest text, or save your draft as a new entry.";

export type KnowledgeProposalRecord = {
  id: string;
  organization_id: string;
  session_id: string | null;
  message_id: string | null;
  action: KnowledgeProposalAction;
  target_note_id: string | null;
  target_title: string | null;
  base_updated_at: string | null;
  title: string;
  body: string;
  tags: string[];
  work_item_ids: string[];
  state: KnowledgeProposalState;
  error: string | null;
  note_id: string | null;
  created_by: string;
  /** When the user asked (the source message's time). */
  requested_at: string;
  created_at: string;
  updated_at: string;
};

type Failure = { ok: false; status: number; error: string };

export interface KnowledgeProposalStore {
  get(id: string): Promise<KnowledgeProposalRecord | null>;
  /** Workspace membership (403) and session access (404). */
  checkAccess(
    record: KnowledgeProposalRecord,
    viewerSub: string,
  ): Promise<{ ok: true } | Failure>;
  /** proposed → writing with the user's final draft; false if not `proposed`. */
  claim(id: string, draft: KnowledgeDraft, viewerSub: string): Promise<boolean>;
  markConfirmed(id: string, noteId: string): Promise<void>;
  /** writing → proposed, keeping `error` for the block (survives reloads). */
  release(id: string, error: string): Promise<void>;
  /** proposed → dismissed; false if it wasn't open. */
  dismiss(id: string): Promise<boolean>;
  /** Entry already written for this proposal (crash mid-confirm). */
  findWrittenNoteId(proposalId: string): Promise<string | null>;
  /** Post Forge's follow-up in the proposal's chat session. */
  postMessage(record: KnowledgeProposalRecord, content: string): Promise<unknown>;
}

export type ConfirmInput = {
  id: string;
  viewerSub: string;
  action: KnowledgeProposalAction;
  title: string;
  body: string;
  tags: string[];
  workItemIds: string[];
  /** The target version the user's body is based on (after a reload). */
  baseUpdatedAt?: string | null;
};

export type LatestEntry = { title: string; body: string; updatedAt: string };

export type KnowledgeActionResult =
  | { ok: true; record: KnowledgeProposalRecord; message?: unknown }
  | (Failure & { record?: KnowledgeProposalRecord; latest?: LatestEntry });

class ConflictError extends Error {
  constructor(readonly latest: LatestEntry) {
    super(CONFLICT_ERROR);
  }
}

function sameInstant(a: string, b: string): boolean {
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  return Number.isFinite(ta) && Number.isFinite(tb) ? ta === tb : a === b;
}

function statusFor(error: unknown): number {
  if (error instanceof ConflictError) return 409;
  if (error instanceof KnowledgeError) return knowledgeErrorStatus(error.code);
  return 500;
}

function messageFor(error: unknown): string {
  if (error instanceof ConflictError || error instanceof KnowledgeError) {
    return error.message;
  }
  const detail = error instanceof Error ? error.message : String(error);
  return `Couldn't save to the knowledge base: ${detail || "unknown error"}`;
}

async function load(
  store: KnowledgeProposalStore,
  id: string,
  viewerSub: string,
): Promise<{ ok: true; record: KnowledgeProposalRecord } | Failure> {
  const record = await store.get(id);
  if (!record) return { ok: false, status: 404, error: "Proposal not found" };
  const access = await store.checkAccess(record, viewerSub);
  if (!access.ok) return access;
  return { ok: true, record };
}

export async function getKnowledgeProposalFor(
  store: KnowledgeProposalStore,
  id: string,
  viewerSub: string,
): Promise<KnowledgeActionResult> {
  return load(store, id, viewerSub);
}

export async function dismissKnowledgeProposalWith(
  store: KnowledgeProposalStore,
  id: string,
  viewerSub: string,
): Promise<KnowledgeActionResult> {
  const loaded = await load(store, id, viewerSub);
  if (!loaded.ok) return loaded;
  const dismissed = await store.dismiss(id);
  const record = (await store.get(id))!;
  if (!dismissed) {
    return {
      ok: false,
      status: 409,
      error: `Proposal is already ${record.state}`,
      record,
    };
  }
  return { ok: true, record };
}

/**
 * Write the user's final draft. Nothing touches the knowledge base before
 * this succeeds its claim; a double click or retry returns the same entry.
 */
export async function confirmKnowledgeProposalWith(
  deps: { store: KnowledgeProposalStore; kb: KnowledgeBase; now?: () => number },
  input: ConfirmInput,
): Promise<KnowledgeActionResult> {
  const { store, kb } = deps;
  const now = deps.now ?? Date.now;
  const loaded = await load(store, input.id, input.viewerSub);
  if (!loaded.ok) return loaded;
  let record = loaded.record;

  if (record.state === "confirmed") return { ok: true, record };
  if (record.state === "writing") {
    const noteId = await store.findWrittenNoteId(record.id);
    if (noteId) {
      await store.markConfirmed(record.id, noteId);
      return { ok: true, record: (await store.get(record.id))! };
    }
    if (now() - Date.parse(record.updated_at) < STALE_WRITING_MS) {
      return { ok: false, status: 409, error: "Already saving this entry", record };
    }
    // The last attempt died before writing anything: reopen and retry.
    await store.release(
      record.id,
      "The previous save didn't finish. Nothing was written.",
    );
    record = (await store.get(record.id))!;
  }
  if (record.state !== "proposed") {
    return { ok: false, status: 409, error: `Proposal is ${record.state}`, record };
  }

  // Only the proposal's own target and work items are allowed; the user can
  // switch an update to a create and drop links, never add arbitrary ones.
  const allowedItems = new Set(record.work_item_ids);
  const draft: KnowledgeDraft = {
    action: input.action === "update" ? "update" : "create",
    targetId: input.action === "update" ? record.target_note_id : null,
    title: input.title,
    body: input.body,
    tags: normalizeTags(input.tags),
    workItemIds: [...new Set(input.workItemIds)].filter((id) => allowedItems.has(id)),
  };

  if (!(await store.claim(record.id, draft, input.viewerSub))) {
    // Lost a race with another confirm/dismiss; answer from the new state.
    return confirmKnowledgeProposalWith(deps, input);
  }

  try {
    let sourceId = DEFAULT_WRITE_SOURCE;
    let localId: string | undefined;
    if (draft.action === "update") {
      const parsed = draft.targetId ? parseDocumentId(draft.targetId) : null;
      if (!parsed) {
        throw new KnowledgeError("This proposal has no entry to update.", "invalid");
      }
      sourceId = parsed.sourceId;
      localId = parsed.localId;
      const current = await kb.read(draft.targetId!);
      if (!current) {
        throw new KnowledgeError(
          `“${record.target_title ?? "That entry"}” no longer exists. Save it as a new entry instead.`,
          "not_found",
        );
      }
      const base = input.baseUpdatedAt ?? record.base_updated_at;
      if (base && !sameInstant(current.updatedAt, base)) {
        throw new ConflictError({
          title: current.title,
          body: current.body,
          updatedAt: current.updatedAt,
        });
      }
    }

    const doc = await kb.write(sourceId, {
      localId,
      title: draft.title,
      body: draft.body,
      tags: draft.tags,
      actorSub: input.viewerSub,
      provenance: {
        requestedBy: record.created_by,
        requestedAt: record.requested_at,
        origin: {
          type: "forge-chat",
          proposal_id: record.id,
          ...(record.session_id ? { session_id: record.session_id } : {}),
          ...(record.message_id ? { message_id: record.message_id } : {}),
          confirmed_by: input.viewerSub,
        },
      },
      workItemIds: draft.workItemIds,
    });
    await store.markConfirmed(record.id, doc.id);

    const href = doc.sourceUri ?? knowledgeHref(doc.id);
    const verb = draft.action === "update" ? "Updated" : "Saved";
    const preposition = draft.action === "update" ? "in" : "to";
    let message: unknown = null;
    try {
      message = await store.postMessage(
        record,
        `${verb} **${doc.title}** ${preposition} the knowledge base → [Open entry](${href})`,
      );
    } catch (error) {
      // The entry is saved; a missing follow-up message isn't worth failing for.
      console.warn("[knowledge-proposals] could not post confirmation", error);
    }
    return { ok: true, record: (await store.get(record.id))!, message };
  } catch (error) {
    // The entry may exist even though a later step failed; link it rather
    // than reopening the proposal, so a retry can't write a duplicate.
    const written = await store.findWrittenNoteId(record.id).catch(() => null);
    if (written) {
      await store.markConfirmed(record.id, written);
      return { ok: true, record: (await store.get(record.id))! };
    }
    const status = statusFor(error);
    const detail = messageFor(error);
    await store.release(record.id, detail);
    return {
      ok: false,
      status,
      error: detail,
      record: (await store.get(record.id)) ?? undefined,
      ...(error instanceof ConflictError ? { latest: error.latest } : {}),
    };
  }
}
