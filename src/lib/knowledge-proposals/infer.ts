/**
 * Spotting "document this in the knowledge base" requests in Home chat and
 * drafting the entry. Pure apart from the injected model, so it is tested
 * without a database. Forge only drafts: the user confirms every write.
 */
import { MAX_NOTE_BODY, MAX_NOTE_TITLE } from "@/lib/knowledge/base";
import { normalizeTags } from "@/lib/knowledge/markdown";
import type { KnowledgeDraft } from "@/lib/knowledge-proposals/types";
import type { TextModel } from "@/lib/models/types";
import { workItemHref } from "@/lib/work-links";

/** An existing entry Forge may update instead of creating a duplicate. */
export type KnowledgeCandidate = {
  /** Global document id. */
  id: string;
  title: string;
  snippet: string;
  /** Full markdown body, so an update can show the merged result. */
  body: string;
  updatedAt: string;
  /** Only entries in writable sources can be update targets. */
  writable: boolean;
};

/** A work item the entry may link to (already verified to be in the workspace). */
export type WorkItemContext = {
  id: string;
  title: string;
  goal: string;
  acceptance: string;
  /** Started from this session's confirmed work proposal (newest last). */
  fromSession: boolean;
};

export type InferredKnowledgeDraft = KnowledgeDraft & {
  /** Title of the entry being updated, for the block's badge. */
  targetTitle: string | null;
  /** Target's updatedAt when drafted (conflict detection on confirm). */
  baseUpdatedAt: string | null;
};

export type KnowledgeInference =
  | { kind: "draft"; draft: InferredKnowledgeDraft }
  /** A request we recognise but can't draft without a model. */
  | { kind: "needs-model" }
  | null;

const MAX_CANDIDATE_BODY = 6000;

/**
 * Cheap gate before asking the model. Runs before work-proposal inference,
 * whose verb list ("add", "write", "update", …) would otherwise claim
 * "add this to the knowledge base".
 */
const KB_INTENT = new RegExp(
  [
    String.raw`\bdocument(?:ing)?\b`,
    String.raw`\bwrite\s+(?:(?:this|that|it|them)\s+)?up\b`,
    String.raw`\brecord\b`,
    String.raw`\bnote\s+(?:this|that|it|down)\b`,
    String.raw`\badd\b[^.?!\n]{0,80}\bto\s+(?:the\s+|our\s+)?(?:kb|knowledge[\s-]*base|notes|wiki)\b`,
    String.raw`\bupdate\s+(?:the\s+|that\s+|this\s+|our\s+)?(?:kb\s+|knowledge[\s-]*base\s+)?(?:note|entry|doc|docs)\b`,
    String.raw`\b(?:save|put|store)\b[^.?!\n]{0,80}\b(?:in|to|into)\s+(?:the\s+|our\s+)?(?:kb|knowledge[\s-]*base|wiki)\b`,
  ].join("|"),
  "i",
);

/** Stronger signal, required before drafting without a model. */
const KB_EXPLICIT =
  /\b(?:kb|knowledge[\s-]*base|wiki)\b|\b(?:document|record|write\s+up)\s+(?:it|this|that|the|our)\b/i;

export function mightRequestKnowledgeWrite(message: string): boolean {
  return KB_INTENT.test(message);
}

export function explicitlyRequestsKnowledgeWrite(message: string): boolean {
  return mightRequestKnowledgeWrite(message) && KB_EXPLICIT.test(message);
}

/** Work item ids linked from chat text, e.g. Forge's "→ [Open work item](/app/work/wit_…)". */
export function extractWorkItemIds(texts: string[]): string[] {
  const ids: string[] = [];
  for (const text of texts) {
    for (const match of text.matchAll(/\/app\/work\/(wit_[A-Za-z0-9]+)/g)) {
      if (!ids.includes(match[1]!)) ids.push(match[1]!);
    }
  }
  return ids;
}

/** Case/space/punctuation-insensitive title key for duplicate detection. */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Pull the first JSON object out of a model reply (tolerates code fences). */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(text.slice(start, end + 1)) as unknown;
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** Append new content to an existing body, unless it is already in it. */
export function mergeBodies(existing: string, addition: string): string {
  const base = existing.trimEnd();
  const extra = addition.trim();
  if (!extra || base.includes(extra)) return base;
  if (!base) return extra;
  return `${base}\n\n${extra}`;
}

/**
 * Check and clean a draft against what the server knows:
 * - an update target must be one of the offered, writable candidates;
 * - work items must be among the verified ones (others are dropped);
 * - title and body respect the notes limits;
 * - a create whose title matches a candidate becomes an update of it.
 */
export function finalizeDraft(
  raw: {
    action: unknown;
    targetId: unknown;
    title: unknown;
    body: unknown;
    tags: unknown;
    workItemIds: unknown;
  },
  context: { candidates: KnowledgeCandidate[]; workItems: WorkItemContext[] },
): InferredKnowledgeDraft | null {
  const title = asString(raw.title).trim().slice(0, MAX_NOTE_TITLE);
  let body = asString(raw.body).trim();
  if (!title || !body) return null;

  const knownItems = new Set(context.workItems.map((item) => item.id));
  const workItemIds = [...new Set(asStringList(raw.workItemIds))].filter((id) =>
    knownItems.has(id),
  );
  const tags = normalizeTags(asStringList(raw.tags));

  const writable = context.candidates.filter((c) => c.writable);
  let target: KnowledgeCandidate | null = null;
  if (raw.action === "update") {
    // A target that wasn't offered (or is read-only) is never trusted.
    target = writable.find((c) => c.id === raw.targetId) ?? null;
    if (!target) return null;
  } else {
    const key = normalizeTitle(title);
    target = writable.find((c) => normalizeTitle(c.title) === key) ?? null;
    // Same title already exists: update it rather than duplicate it.
    if (target) body = mergeBodies(target.body, body);
  }

  return {
    action: target ? "update" : "create",
    targetId: target?.id ?? null,
    targetTitle: target?.title ?? null,
    baseUpdatedAt: target?.updatedAt ?? null,
    title,
    body: body.slice(0, MAX_NOTE_BODY),
    tags,
    workItemIds,
  };
}

/** Turn the model's JSON decision into a draft, or null for "don't propose". */
export function draftFromModelJson(
  json: Record<string, unknown> | null,
  context: { candidates: KnowledgeCandidate[]; workItems: WorkItemContext[] },
): InferredKnowledgeDraft | null {
  if (!json || json.propose !== true) return null;
  return finalizeDraft(
    {
      action: json.action,
      targetId: json.targetId,
      title: json.title,
      body: json.body,
      tags: json.tags,
      workItemIds: json.workItemIds,
    },
    context,
  );
}

/** Body for a work item entry, used by the no-model fallback. */
export function workItemEntryBody(item: WorkItemContext): string {
  return [
    item.goal.trim() ? `## Goal\n\n${item.goal.trim()}` : "",
    item.acceptance.trim()
      ? `## Acceptance notes\n\n${item.acceptance.trim()}`
      : "",
    `## Work item\n\n[${item.title}](${workItemHref(item)})`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * No model: document the work item the message names, or the newest one
 * started from this session. Null when there's nothing to document.
 */
export function heuristicDraft(
  message: string,
  context: { candidates: KnowledgeCandidate[]; workItems: WorkItemContext[] },
): InferredKnowledgeDraft | null {
  const text = normalizeTitle(message);
  const named = context.workItems.find((item) => {
    const key = normalizeTitle(item.title);
    return key.length > 0 && text.includes(key);
  });
  const item =
    named ?? context.workItems.filter((entry) => entry.fromSession).at(-1);
  if (!item) return null;
  return finalizeDraft(
    {
      action: "create",
      targetId: null,
      title: item.title,
      body: workItemEntryBody(item),
      tags: ["work-item"],
      workItemIds: [item.id],
    },
    context,
  );
}

function describeCandidates(candidates: KnowledgeCandidate[]): string {
  const writable = candidates.filter((c) => c.writable);
  if (!writable.length) return "Existing entries: none relevant.";
  return [
    "Existing entries you may update (use the exact id as targetId):",
    ...writable.map((c) => {
      const body =
        c.body.length > MAX_CANDIDATE_BODY
          ? `${c.body.slice(0, MAX_CANDIDATE_BODY)}\n…(truncated)`
          : c.body;
      return `--- id: ${c.id}\ntitle: ${c.title}\nbody:\n${body}\n---`;
    }),
  ].join("\n");
}

function describeWorkItems(items: WorkItemContext[]): string {
  if (!items.length) return "Work items you may link: none.";
  return [
    "Work items you may link (use the exact id in workItemIds):",
    ...items.map(
      (item) =>
        `- ${item.id}: ${item.title}${item.goal ? ` — goal: ${item.goal.slice(0, 600)}` : ""}${item.acceptance ? ` — acceptance: ${item.acceptance.slice(0, 600)}` : ""}`,
    ),
  ].join("\n");
}

function systemPrompt(context: {
  candidates: KnowledgeCandidate[];
  workItems: WorkItemContext[];
}): string {
  return [
    "You are the propose_knowledge_entry step of Forge, the coordinator in the Consol product factory.",
    "Decide whether the user's latest chat message asks Forge to document, record, or update something in the workspace knowledge base.",
    "You only draft the entry. The user reviews, edits and confirms it; nothing is saved without their click.",
    "",
    "Rules:",
    "- Propose only when the user asks to write something to the knowledge base / notes / docs. Do NOT propose for questions, or for requests to start or build work (\"add a login page\").",
    "- Prefer updating an existing entry over creating a duplicate. For an update, body must be the COMPLETE new body: the existing text merged with the new information.",
    `- title: short and descriptive, at most ${MAX_NOTE_TITLE} characters.`,
    "- body: markdown. Summarise the decision or work item: what it is, why, key details, and acceptance notes when known. Link work items as [title](/app/work/<id>).",
    "- tags: a few lowercase tags, or [].",
    "- workItemIds: ids of related work items from the list below only. Never invent ids.",
    "",
    describeCandidates(context.candidates),
    "",
    describeWorkItems(context.workItems),
    "",
    "Reply with JSON only, no prose:",
    '{"propose": false}',
    "or",
    '{"propose": true, "action": "create" | "update", "targetId": "<id or null>", "title": "…", "body": "…", "tags": ["…"], "workItemIds": ["…"]}',
  ].join("\n");
}

/**
 * Draft a knowledge base entry from a chat message. Returns null when the
 * message isn't a knowledge base request (so work-proposal inference runs).
 */
export async function inferKnowledgeProposal(input: {
  message: string;
  /** Recent thread, oldest first. */
  history: { role: string; content: string }[];
  candidates: KnowledgeCandidate[];
  workItems: WorkItemContext[];
  model: TextModel | null;
}): Promise<KnowledgeInference> {
  const { message, model } = input;
  if (!mightRequestKnowledgeWrite(message)) return null;
  const context = { candidates: input.candidates, workItems: input.workItems };

  const fallback = (): KnowledgeInference => {
    if (!explicitlyRequestsKnowledgeWrite(message)) return null;
    const draft = heuristicDraft(message, context);
    return draft ? { kind: "draft", draft } : { kind: "needs-model" };
  };

  if (!model) return fallback();

  const transcript = input.history
    .slice(-8)
    .map((turn) => `${turn.role}: ${turn.content.slice(0, 1200)}`)
    .join("\n");
  const prompt = [
    transcript ? `Recent conversation:\n${transcript}\n` : "",
    `Latest user message:\n${message}`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const reply = await model.generate({
      system: systemPrompt(context),
      prompt,
      effort: "low",
    });
    const draft = draftFromModelJson(parseJsonObject(reply), context);
    return draft ? { kind: "draft", draft } : null;
  } catch {
    return fallback();
  }
}
