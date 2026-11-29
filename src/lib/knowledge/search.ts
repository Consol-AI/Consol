/**
 * In-memory full-text ranking over knowledge documents.
 *
 * v1 sources are small (workspace notes), so we rank in process: a light
 * TF-IDF over title, tags and body with prefix matching ("deploy" finds
 * "deployment"). The `KnowledgeBase` only depends on `searchDocuments`, so
 * swapping in Postgres FTS or embeddings later does not change callers.
 */
import type {
  KnowledgeDocument,
  KnowledgeSearchHit,
  KnowledgeSearchOptions,
} from "@/lib/knowledge/types";

const STOPWORDS = new Set(
  "a an and are as at be but by for from has have how i in is it its of on or our that the their this to was we what when where which who why will with you your".split(
    " ",
  ),
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
    (token) => token.length > 1 && !STOPWORDS.has(token),
  );
}

type Indexed = {
  document: KnowledgeDocument;
  title: Map<string, number>;
  body: Map<string, number>;
  tags: Set<string>;
};

function counts(tokens: string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const token of tokens) map.set(token, (map.get(token) ?? 0) + 1);
  return map;
}

/** Exact matches count fully; prefix matches (term ≥ 4 chars) count half. */
function frequency(map: Map<string, number>, term: string): number {
  let total = 0;
  for (const [token, n] of map) {
    if (token === term) total += n;
    else if (term.length >= 4 && token.startsWith(term)) total += n / 2;
  }
  return total;
}

export function hasAllTags(document: KnowledgeDocument, tags?: string[]): boolean {
  if (!tags?.length) return true;
  const own = new Set(document.tags);
  return tags.every((tag) => own.has(tag));
}

/** A short plain-text window around the first query hit (or the opening). */
export function makeSnippet(body: string, terms: string[], width = 220): string {
  const plain = body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`|]+/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= width) return plain;
  const lower = plain.toLowerCase();
  let at = -1;
  for (const term of terms) {
    const i = lower.indexOf(term);
    if (i !== -1 && (at === -1 || i < at)) at = i;
  }
  const start = at <= 60 ? 0 : at - 60;
  const slice = plain.slice(start, start + width).trim();
  return `${start > 0 ? "…" : ""}${slice}${start + width < plain.length ? "…" : ""}`;
}

/**
 * Rank documents for `query`. An empty query lists the most recently
 * updated documents (after tag filtering).
 */
export function searchDocuments(
  documents: KnowledgeDocument[],
  query: string,
  options: KnowledgeSearchOptions = {},
): KnowledgeSearchHit[] {
  const limit = Math.max(1, Math.min(options.limit ?? 10, 100));
  const pool = documents.filter((doc) => hasAllTags(doc, options.tags));
  const terms = [...new Set(tokenize(query))];

  if (terms.length === 0) {
    return pool
      .slice()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, limit)
      .map((document) => ({
        document,
        score: 0,
        snippet: makeSnippet(document.body, []),
      }));
  }

  const indexed: Indexed[] = pool.map((document) => ({
    document,
    title: counts(tokenize(document.title)),
    body: counts(tokenize(document.body)),
    tags: new Set(document.tags.flatMap((tag) => tokenize(tag))),
  }));

  const total = indexed.length;
  const idf = new Map<string, number>();
  for (const term of terms) {
    const df = indexed.filter(
      (doc) =>
        frequency(doc.title, term) > 0 ||
        frequency(doc.body, term) > 0 ||
        doc.tags.has(term),
    ).length;
    idf.set(term, Math.log(1 + total / (1 + df)));
  }

  const phrase = query.trim().toLowerCase();
  const hits: KnowledgeSearchHit[] = [];
  for (const doc of indexed) {
    let score = 0;
    let matched = 0;
    for (const term of terms) {
      const inTitle = frequency(doc.title, term);
      const inBody = frequency(doc.body, term);
      const inTags = doc.tags.has(term) ? 1 : 0;
      const raw = 3 * Math.min(inTitle, 2) + 2 * inTags + Math.log(1 + inBody);
      if (raw > 0) matched += 1;
      score += idf.get(term)! * raw;
    }
    if (matched === 0) continue;
    // Reward documents that cover more of the query.
    score *= matched / terms.length;
    if (terms.length > 1 && phrase.length > 3) {
      if (doc.document.title.toLowerCase().includes(phrase)) score += 2;
      else if (doc.document.body.toLowerCase().includes(phrase)) score += 1;
    }
    hits.push({
      document: doc.document,
      score,
      snippet: makeSnippet(doc.document.body, terms),
    });
  }

  return hits
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.document.updatedAt.localeCompare(a.document.updatedAt),
    )
    .slice(0, limit);
}
