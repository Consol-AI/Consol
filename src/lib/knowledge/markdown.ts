/** Markdown note parsing: optional YAML-ish frontmatter, title fallbacks, tags. */

export const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 40;

export type ParsedMarkdownNote = {
  title: string;
  body: string;
  tags: string[];
  /** Non-fatal problems (malformed frontmatter, …). The note still loads. */
  warnings: string[];
};

/** Lowercase, `#`-free, dash-separated, deduped tags. */
export function normalizeTags(raw: Iterable<string> | string): string[] {
  const parts = typeof raw === "string" ? raw.split(/[,\n]/) : Array.from(raw);
  const seen = new Set<string>();
  for (const part of parts) {
    const tag = String(part)
      .trim()
      .replace(/^#+/, "")
      .replace(/^["']|["']$/g, "")
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^\p{L}\p{N}_\-/.]/gu, "")
      .slice(0, MAX_TAG_LENGTH);
    if (tag) seen.add(tag);
    if (seen.size >= MAX_TAGS) break;
  }
  return [...seen];
}

function unquote(value: string): string {
  const v = value.trim();
  if (v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0]) {
    return v.slice(1, -1);
  }
  return v;
}

/**
 * Parse a small YAML subset: `key: value`, inline lists `[a, b]`, and block
 * lists (`- a`). Returns null when a line is not understood.
 */
function parseFrontmatter(block: string): Record<string, string | string[]> | null {
  const out: Record<string, string | string[]> = {};
  let listKey: string | null = null;
  for (const line of block.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && listKey) {
      const current = out[listKey];
      out[listKey] = [...(Array.isArray(current) ? current : []), unquote(item[1]!)];
      continue;
    }
    const pair = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!pair) return null;
    const key = pair[1]!.toLowerCase();
    const value = pair[2]!.trim();
    if (!value) {
      out[key] = [];
      listKey = key;
      continue;
    }
    listKey = null;
    const inline = /^\[(.*)\]$/.exec(value);
    out[key] = inline
      ? inline[1]!.split(",").map(unquote).filter(Boolean)
      : unquote(value);
  }
  return out;
}

/** First `# Heading` outside code fences. */
export function firstHeading(body: string): string | null {
  let inFence = false;
  for (const line of body.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (inFence) continue;
    const match = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) return match[1]!.trim();
  }
  return null;
}

/** `team-runbook.md` → `team runbook`. */
function titleFromFilename(name: string): string {
  return name
    .replace(/^.*[\\/]/, "")
    .replace(/\.(md|markdown|txt)$/i, "")
    .replace(/[-_]+/g, " ")
    .trim();
}

/**
 * Parse raw markdown (optionally with frontmatter). Title falls back to the
 * frontmatter title → first heading → filename → "Untitled note".
 */
export function parseMarkdownNote(
  raw: string,
  options: { filename?: string } = {},
): ParsedMarkdownNote {
  const text = raw.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const warnings: string[] = [];
  let body = text;
  let meta: Record<string, string | string[]> = {};

  if (/^---[ \t]*\n/.test(text)) {
    const end = text.slice(4).search(/^---[ \t]*$/m);
    if (end === -1) {
      warnings.push("Frontmatter is not closed with `---`; treating it as body.");
    } else {
      const block = text.slice(4, 4 + end);
      const parsed = parseFrontmatter(block);
      body = text.slice(4 + end).replace(/^---[ \t]*\n?/, "");
      if (parsed) meta = parsed;
      else warnings.push("Frontmatter could not be parsed; it was ignored.");
    }
  }

  const metaTitle = typeof meta.title === "string" ? meta.title.trim() : "";
  const filenameTitle = options.filename ? titleFromFilename(options.filename) : "";
  const title =
    metaTitle || firstHeading(body) || filenameTitle || "Untitled note";
  const rawTags = meta.tags ?? meta.tag;
  const tags = rawTags
    ? normalizeTags(Array.isArray(rawTags) ? rawTags : rawTags.split(","))
    : [];

  return { title, body: body.trim(), tags, warnings };
}

/** Render a note back to a portable `.md` file with frontmatter. */
export function serializeMarkdownNote(note: {
  id?: string;
  title: string;
  body: string;
  tags: string[];
  updatedAt?: string;
}): string {
  const lines = ["---"];
  if (note.id) lines.push(`id: ${note.id}`);
  lines.push(`title: ${JSON.stringify(note.title)}`);
  lines.push(`tags: [${note.tags.join(", ")}]`);
  if (note.updatedAt) lines.push(`updated: ${note.updatedAt}`);
  lines.push("---", "", note.body.trim(), "");
  return lines.join("\n");
}
