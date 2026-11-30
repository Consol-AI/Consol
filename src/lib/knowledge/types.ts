/**
 * Knowledge base contracts.
 *
 * Agents and the UI talk to a `KnowledgeBase`, which fans out over one or
 * more `KnowledgeSource`s. Workspace notes (markdown in Postgres) are the
 * first source; future connectors (Notion, Google Drive, GitHub, …) implement
 * the same interface and return their content as markdown, so prompts and
 * search do not change when a source is added.
 *
 * Every document id is global: `<sourceId>:<localId>`.
 */

export type KnowledgeDocument = {
  /** Global id: `<sourceId>:<localId>`. */
  id: string;
  sourceId: string;
  localId: string;
  title: string;
  /** Markdown body, without frontmatter. */
  body: string;
  tags: string[];
  updatedAt: string;
  /** Where the document lives upstream, when the source has a URL for it. */
  sourceUri?: string;
  /** Who asked for this document and when (e.g. written by Forge on request). */
  provenance?: KnowledgeProvenance;
  /** Related work items (only populated by `read`, when the source links them). */
  workItemIds?: string[];
};

export type KnowledgeProvenance = {
  /** Sub of the user who asked for the entry. */
  requestedBy: string;
  /** ISO time of the request. */
  requestedAt: string;
  /** Where the write came from, e.g. { type: "forge-chat", proposal_id }. */
  origin: Record<string, string>;
};

export type KnowledgeSourceCapabilities = {
  write: boolean;
};

export type KnowledgeWriteInput = {
  /** Local id to update; omit to create. */
  localId?: string;
  title: string;
  body: string;
  tags: string[];
  actorSub: string;
  /** Record who asked for the write. Omitted → left unchanged. */
  provenance?: KnowledgeProvenance;
  /** Replace the document's work item links. Omitted → left unchanged. */
  workItemIds?: string[];
};

export interface KnowledgeSource {
  /** Stable, url-safe id; prefixes every document id from this source. */
  id: string;
  name: string;
  capabilities: KnowledgeSourceCapabilities;
  /** All documents (v1 sources are small enough to index in memory). */
  list(): Promise<KnowledgeDocument[]>;
  read(localId: string): Promise<KnowledgeDocument | null>;
  write?(input: KnowledgeWriteInput): Promise<KnowledgeDocument>;
  remove?(localId: string): Promise<boolean>;
}

export type KnowledgeSearchOptions = {
  /** Only documents carrying every one of these tags. */
  tags?: string[];
  limit?: number;
};

export type KnowledgeSearchHit = {
  document: KnowledgeDocument;
  score: number;
  snippet: string;
};
