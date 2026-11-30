import { searchDocuments } from "@/lib/knowledge/search";
import type {
  KnowledgeDocument,
  KnowledgeSearchHit,
  KnowledgeSearchOptions,
  KnowledgeSource,
  KnowledgeWriteInput,
} from "@/lib/knowledge/types";

export type KnowledgeErrorCode =
  | "invalid"
  | "not_found"
  | "read_only"
  | "unknown_source";

/** Expected knowledge-base failures; `code` maps to an HTTP status. */
export class KnowledgeError extends Error {
  readonly code: KnowledgeErrorCode;

  constructor(message: string, code: KnowledgeErrorCode = "invalid") {
    super(message);
    this.name = "KnowledgeError";
    this.code = code;
  }
}

export function knowledgeErrorStatus(code: KnowledgeErrorCode): number {
  switch (code) {
    case "read_only":
      return 403;
    case "not_found":
    case "unknown_source":
      return 404;
    case "invalid":
      return 400;
  }
}

export const MAX_NOTE_TITLE = 200;
export const MAX_NOTE_BODY = 100_000;

/**
 * Shared write checks for writable sources: returns the cleaned title
 * (trimmed, capped) or throws `KnowledgeError("…", "invalid")`.
 */
export function validateNoteWrite(input: { title: string; body: string }): {
  title: string;
} {
  const title = input.title.trim().slice(0, MAX_NOTE_TITLE);
  if (!title) throw new KnowledgeError("A note needs a title.", "invalid");
  if (input.body.length > MAX_NOTE_BODY) {
    throw new KnowledgeError(
      `Notes are limited to ${MAX_NOTE_BODY.toLocaleString("en-US")} characters.`,
      "invalid",
    );
  }
  return { title };
}

/** `notes:kbn_abc` → { sourceId: "notes", localId: "kbn_abc" }. */
export function parseDocumentId(
  id: string,
): { sourceId: string; localId: string } | null {
  const at = id.indexOf(":");
  if (at <= 0 || at === id.length - 1) return null;
  return { sourceId: id.slice(0, at), localId: id.slice(at + 1) };
}

export function documentId(sourceId: string, localId: string): string {
  return `${sourceId}:${localId}`;
}

/**
 * Fans list / read / search / write out over every registered source.
 * Sources that fail to list are skipped (logged) so one broken connector
 * does not take the whole knowledge base down.
 */
export class KnowledgeBase {
  private readonly sources = new Map<string, KnowledgeSource>();

  constructor(sources: KnowledgeSource[] = []) {
    for (const source of sources) this.register(source);
  }

  register(source: KnowledgeSource): void {
    if (!/^[a-z0-9-]+$/.test(source.id)) {
      throw new KnowledgeError(`Invalid knowledge source id: ${source.id}`);
    }
    if (this.sources.has(source.id)) {
      throw new KnowledgeError(`Knowledge source already registered: ${source.id}`);
    }
    this.sources.set(source.id, source);
  }

  listSources(): KnowledgeSource[] {
    return [...this.sources.values()];
  }

  async list(options: { tags?: string[] } = {}): Promise<KnowledgeDocument[]> {
    const batches = await Promise.all(
      this.listSources().map((source) =>
        source.list().catch((error: unknown) => {
          console.warn(`[knowledge] source "${source.id}" failed to list`, error);
          return [] as KnowledgeDocument[];
        }),
      ),
    );
    const tags = options.tags ?? [];
    return batches
      .flat()
      .filter((doc) => tags.every((tag) => doc.tags.includes(tag)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async read(id: string): Promise<KnowledgeDocument | null> {
    const parsed = parseDocumentId(id);
    if (!parsed) return null;
    const source = this.sources.get(parsed.sourceId);
    return source ? source.read(parsed.localId) : null;
  }

  async search(
    query: string,
    options: KnowledgeSearchOptions = {},
  ): Promise<KnowledgeSearchHit[]> {
    return searchDocuments(await this.list(), query, options);
  }

  /** Create (no `id`) or update a document in a writable source. */
  async write(
    sourceId: string,
    input: KnowledgeWriteInput,
  ): Promise<KnowledgeDocument> {
    const source = this.sources.get(sourceId);
    if (!source) {
      throw new KnowledgeError(`Unknown knowledge source: ${sourceId}`, "unknown_source");
    }
    if (!source.capabilities.write || !source.write) {
      throw new KnowledgeError(`${source.name} is read-only`, "read_only");
    }
    return source.write(input);
  }

  async remove(id: string): Promise<boolean> {
    const parsed = parseDocumentId(id);
    if (!parsed) return false;
    const source = this.sources.get(parsed.sourceId);
    if (!source?.capabilities.write || !source.remove) return false;
    return source.remove(parsed.localId);
  }
}
