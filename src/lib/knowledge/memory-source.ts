import { documentId, KnowledgeError, validateNoteWrite } from "@/lib/knowledge/base";
import { normalizeTags } from "@/lib/knowledge/markdown";
import type {
  KnowledgeDocument,
  KnowledgeProvenance,
  KnowledgeSource,
  KnowledgeWriteInput,
} from "@/lib/knowledge/types";

type MemoryDoc = {
  localId: string;
  title: string;
  body: string;
  tags?: string[];
  updatedAt?: string;
  provenance?: KnowledgeProvenance;
  workItemIds?: string[];
};

/**
 * In-memory source: the reference implementation of `KnowledgeSource` and
 * the stub used in tests. Pass `write: false` to model a read-only connector.
 * Writes follow the notes source: same validation, same error codes, and
 * provenance / links are only replaced when the write carries them.
 */
export function memorySource(input: {
  id: string;
  name?: string;
  write?: boolean;
  documents?: MemoryDoc[];
}): KnowledgeSource {
  const docs = new Map<string, KnowledgeDocument>();
  let counter = 0;
  const put = (doc: MemoryDoc): KnowledgeDocument => {
    const stored: KnowledgeDocument = {
      id: documentId(input.id, doc.localId),
      sourceId: input.id,
      localId: doc.localId,
      title: doc.title,
      body: doc.body,
      tags: normalizeTags(doc.tags ?? []),
      updatedAt: doc.updatedAt ?? new Date().toISOString(),
      ...(doc.provenance ? { provenance: doc.provenance } : {}),
      workItemIds: doc.workItemIds ?? [],
    };
    docs.set(doc.localId, stored);
    return stored;
  };
  for (const doc of input.documents ?? []) put(doc);

  const writable = input.write ?? true;
  return {
    id: input.id,
    name: input.name ?? input.id,
    capabilities: { write: writable },
    async list() {
      return [...docs.values()];
    },
    async read(localId) {
      return docs.get(localId) ?? null;
    },
    ...(writable
      ? {
          async write(write: KnowledgeWriteInput) {
            const { title } = validateNoteWrite(write);
            const existing = write.localId ? docs.get(write.localId) : undefined;
            if (write.localId && !existing) {
              throw new KnowledgeError("Note not found.", "not_found");
            }
            return put({
              localId: write.localId ?? `m${++counter}`,
              title,
              body: write.body,
              tags: write.tags,
              provenance: write.provenance ?? existing?.provenance,
              workItemIds: write.workItemIds
                ? [...new Set(write.workItemIds)]
                : existing?.workItemIds,
            });
          },
          async remove(localId: string) {
            return docs.delete(localId);
          },
        }
      : {}),
  };
}
