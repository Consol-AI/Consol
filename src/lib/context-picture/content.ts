import {
  emptyPictureContent,
  type ContextPictureContent,
  type ContextPictureDecision,
  type ContextPicturePatch,
} from "@/lib/context-picture/types";

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
}

function asDecisions(value: unknown): ContextPictureDecision[] {
  if (!Array.isArray(value)) return [];
  const out: ContextPictureDecision[] = [];
  for (const item of value) {
    if (typeof item === "string" && item.trim()) {
      out.push({ text: item.trim() });
      continue;
    }
    if (!item || typeof item !== "object") continue;
    const row = item as { text?: unknown; at?: unknown };
    const text = typeof row.text === "string" ? row.text.trim() : "";
    if (!text) continue;
    const at = typeof row.at === "string" ? row.at : undefined;
    out.push(at ? { text, at } : { text });
  }
  return out;
}

/** Normalize JSON from the DB (or a model) into a full Content object. */
export function parsePictureContent(raw: unknown): ContextPictureContent {
  if (!raw || typeof raw !== "object") return emptyPictureContent();
  const row = raw as Record<string, unknown>;
  return {
    goals: asStringArray(row.goals),
    decisions: asDecisions(row.decisions),
    requirements: asStringArray(row.requirements),
    openQuestions: asStringArray(
      row.openQuestions ?? row.open_questions,
    ),
    notes: typeof row.notes === "string" ? row.notes : "",
  };
}

function uniqPush(list: string[], items: string[] | undefined): string[] {
  if (!items?.length) return list;
  const seen = new Set(list.map((s) => s.toLowerCase()));
  const next = [...list];
  for (const item of items) {
    const text = item.trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(text);
  }
  return next;
}

/** Apply a confirmed patch onto the current picture. */
export function applyPicturePatch(
  content: ContextPictureContent,
  patch: ContextPicturePatch,
  nowIso = new Date().toISOString(),
): ContextPictureContent {
  const resolve = new Set(
    (patch.resolveOpenQuestions ?? []).map((s) => s.trim().toLowerCase()),
  );
  const openQuestions = content.openQuestions.filter(
    (q) => !resolve.has(q.toLowerCase()),
  );

  const decisions = [...content.decisions];
  const seenDecisions = new Set(decisions.map((d) => d.text.toLowerCase()));
  for (const text of patch.addDecisions ?? []) {
    const trimmed = text.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenDecisions.has(key)) continue;
    seenDecisions.add(key);
    decisions.push({ text: trimmed, at: nowIso });
  }

  return {
    goals: uniqPush(content.goals, patch.addGoals),
    decisions,
    requirements: uniqPush(content.requirements, patch.addRequirements),
    openQuestions: uniqPush(openQuestions, patch.addOpenQuestions),
    notes:
      typeof patch.setNotes === "string" ? patch.setNotes.trim() : content.notes,
  };
}

/** Prompt block injected into Forge / agent system prompts. */
export function formatContextPictureForPrompt(
  content: ContextPictureContent,
): string | null {
  const lines: string[] = [];
  if (content.goals.length) {
    lines.push("Goals:");
    for (const g of content.goals) lines.push(`- ${g}`);
  }
  if (content.decisions.length) {
    lines.push("Decisions:");
    for (const d of content.decisions) lines.push(`- ${d.text}`);
  }
  if (content.requirements.length) {
    lines.push("Requirements:");
    for (const r of content.requirements) lines.push(`- ${r}`);
  }
  if (content.openQuestions.length) {
    lines.push("Open questions:");
    for (const q of content.openQuestions) lines.push(`- ${q}`);
  }
  if (content.notes.trim()) {
    lines.push("Notes:");
    lines.push(content.notes.trim());
  }
  if (lines.length === 0) return null;
  return [
    "Context Picture — the team's shared understanding of goals, decisions, and open questions. Prefer this over guessing. When the discussion settles a new decision or requirement, propose a Context Picture update for the user to confirm; do not claim it was saved until they confirm.",
    "",
    ...lines,
  ].join("\n");
}

/** Sanitize a model/heuristic patch before storing. */
export function cleanPicturePatch(raw: unknown): ContextPicturePatch | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const patch: ContextPicturePatch = {};
  const goals = asStringArray(row.addGoals ?? row.add_goals);
  const decisions = asStringArray(row.addDecisions ?? row.add_decisions);
  const requirements = asStringArray(
    row.addRequirements ?? row.add_requirements,
  );
  const openQuestions = asStringArray(
    row.addOpenQuestions ?? row.add_open_questions,
  );
  const resolve = asStringArray(
    row.resolveOpenQuestions ?? row.resolve_open_questions,
  );
  if (goals.length) patch.addGoals = goals;
  if (decisions.length) patch.addDecisions = decisions;
  if (requirements.length) patch.addRequirements = requirements;
  if (openQuestions.length) patch.addOpenQuestions = openQuestions;
  if (resolve.length) patch.resolveOpenQuestions = resolve;
  if (typeof row.setNotes === "string" && row.setNotes.trim()) {
    patch.setNotes = row.setNotes.trim();
  } else if (typeof row.set_notes === "string" && row.set_notes.trim()) {
    patch.setNotes = row.set_notes.trim();
  }
  return Object.keys(patch).length > 0 ? patch : null;
}
