import { documentId } from "@/lib/knowledge/base";
import { normalizeTags } from "@/lib/knowledge/markdown";
import type {
  KnowledgeDocument,
  KnowledgeSource,
  KnowledgeWriteInput,
} from "@/lib/knowledge/types";

/**
 * In-memory source: the reference implementation of `KnowledgeSource` and
 * the stub used in tests. Pass `write: false` to model a read-only connector.
 */
export function memorySource(input: {
  id: string;
  name?: string;
  write?: boolean;
  documents?: { localId: string; title: string; body: string; tags?: string[]; updatedAt?: string }[];
}): KnowledgeSource {
  const docs = new Map<string, KnowledgeDocument>();
  let counter = 0;
  const put = (doc: {
    localId: string;
    title: string;
    body: string;
    tags?: string[];
    updatedAt?: string;
  }): KnowledgeDocument => {
    const stored: KnowledgeDocument = {
      id: documentId(input.id, doc.localId),
      sourceId: input.id,
      localId: doc.localId,
      title: doc.title,
      body: doc.body,
      tags: normalizeTags(doc.tags ?? []),
      updatedAt: doc.updatedAt ?? new Date().toISOString(),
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
            if (write.localId && !docs.has(write.localId)) {
              throw new Error("Note not found.");
            }
            return put({
              localId: write.localId ?? `m${++counter}`,
              title: write.title,
              body: write.body,
              tags: write.tags,
            });
          },
          async remove(localId: string) {
            return docs.delete(localId);
          },
        }
      : {}),
  };
}
