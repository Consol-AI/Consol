/** Client-safe types for knowledge base proposals in chat (no DB imports). */

/**
 * proposed → writing → confirmed, or proposed → dismissed. A newer
 * knowledge proposal in the same session supersedes an open one. A failed
 * write returns to `proposed` with `error` set so the user can retry.
 */
export type KnowledgeProposalState =
  | "proposed"
  | "writing"
  | "confirmed"
  | "dismissed"
  | "superseded";

export type KnowledgeProposalAction = "create" | "update";

/** What Forge proposes to write; the user may edit any of it before saving. */
export type KnowledgeDraft = {
  action: KnowledgeProposalAction;
  /** Global document id of the entry to update (null for create). */
  targetId: string | null;
  title: string;
  body: string;
  tags: string[];
  workItemIds: string[];
};

export type KnowledgeProposalView = {
  id: string;
  message_id: string | null;
  action: KnowledgeProposalAction;
  target: { id: string; title: string } | null;
  title: string;
  body: string;
  tags: string[];
  work_items: { id: string; title: string; href: string }[];
  state: KnowledgeProposalState;
  /** Last write failure, shown on the block so the user can retry. */
  error: string | null;
  /** Written entry once confirmed. */
  note: { id: string; href: string } | null;
  created_at: string;
};

/** In-app link for a global knowledge document id. */
export function knowledgeHref(documentId: string): string {
  const at = documentId.indexOf(":");
  const localId = at >= 0 ? documentId.slice(at + 1) : documentId;
  return `/app/knowledge/${localId}`;
}
