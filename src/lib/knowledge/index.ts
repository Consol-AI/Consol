import { connectorStatusContextFor } from "@/lib/connectors/context";
import { factsContextFor } from "@/lib/facts";
import { KnowledgeBase } from "@/lib/knowledge/base";
import {
  buildKnowledgeContext,
  contextQuery,
  type KnowledgeContext,
} from "@/lib/knowledge/context";
import { notesSource } from "@/lib/knowledge/notes-source";
import { targetsContextFor } from "@/lib/targets";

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
 * Relevant notes plus authoritative figures for an agent prompt. Never
 * throws: a knowledge/facts failure must not fail the agent stage or chat.
 */
export async function knowledgeContextFor(
  organizationId: string | null | undefined,
  queryParts: (string | undefined | null)[],
): Promise<KnowledgeContext> {
  const empty = { text: "", documents: [] };
  if (!organizationId) return empty;
  try {
    const [documents, facts, targets, dataSources] = await Promise.all([
      knowledgeBaseForOrg(organizationId).list(),
      factsContextFor(organizationId),
      targetsContextFor(organizationId),
      connectorStatusContextFor(organizationId),
    ]);
    const knowledge = buildKnowledgeContext(
      documents,
      contextQuery(queryParts),
    );
    const text = [targets.text, facts.text, dataSources, knowledge.text]
      .filter(Boolean)
      .join("\n\n");
    return { text, documents: knowledge.documents };
  } catch (error) {
    console.warn("[knowledge] could not load context", error);
    return empty;
  }
}
