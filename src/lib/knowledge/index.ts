import { KnowledgeBase } from "@/lib/knowledge/base";
import {
  buildKnowledgeContext,
  contextQuery,
  type KnowledgeContext,
} from "@/lib/knowledge/context";
import { notesSource } from "@/lib/knowledge/notes-source";

export type * from "@/lib/knowledge/types";
export {
  KnowledgeBase,
  KnowledgeError,
  knowledgeErrorStatus,
  parseDocumentId,
  type KnowledgeErrorCode,
} from "@/lib/knowledge/base";
export { PINNED_TAG } from "@/lib/knowledge/context";
export { NOTES_SOURCE_ID } from "@/lib/knowledge/notes-source";

/**
 * The workspace knowledge base. Register future connector sources here
 * (e.g. `kb.register(notionSource(orgId))`) — search, agent context and the
 * UI pick them up without changes.
 */
export function knowledgeBaseForOrg(organizationId: string): KnowledgeBase {
  return new KnowledgeBase([notesSource(organizationId)]);
}

/**
 * Relevant notes for an agent prompt. Never throws: a knowledge-base
 * failure must not fail the agent stage or chat turn.
 */
export async function knowledgeContextFor(
  organizationId: string | null | undefined,
  queryParts: (string | undefined | null)[],
): Promise<KnowledgeContext> {
  const empty = { text: "", documents: [] };
  if (!organizationId) return empty;
  try {
    const documents = await knowledgeBaseForOrg(organizationId).list();
    return buildKnowledgeContext(documents, contextQuery(queryParts));
  } catch (error) {
    console.warn("[knowledge] could not load context", error);
    return empty;
  }
}
