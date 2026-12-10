import {
  cleanPicturePatch,
  type ContextPictureContent,
  type ContextPicturePatch,
  patchHasChanges,
} from "@/lib/context-picture";
import type { TextModel } from "@/lib/models/types";

const DECISION_HINT =
  /\b(we (decided|agree|chose|will)|let'?s (go with|do|use)|decision:|requirement:|must |should always|open question|unresolved|we need to (decide|clarify))\b/i;

/** Cheap gate before spending a model call on a picture patch. */
export function mightUpdateContextPicture(message: string): boolean {
  return DECISION_HINT.test(message);
}

type HistoryTurn = { role: string; content: string };

/**
 * Ask the model for a structured Context Picture patch, or fall back to a
 * heuristic when no model is configured.
 */
export async function inferContextPicturePatch(input: {
  message: string;
  history: HistoryTurn[];
  picture: ContextPictureContent;
  model: TextModel | null;
}): Promise<ContextPicturePatch | null> {
  if (input.model) {
    const fromModel = await inferWithModel({
      message: input.message,
      history: input.history,
      picture: input.picture,
      model: input.model,
    });
    if (fromModel) return fromModel;
  }
  return heuristicPatch(input.message, input.picture);
}

async function inferWithModel(input: {
  message: string;
  history: HistoryTurn[];
  picture: ContextPictureContent;
  model: TextModel;
}): Promise<ContextPicturePatch | null> {
  const recent = input.history
    .slice(-6)
    .map((t) => `${t.role}: ${t.content}`)
    .join("\n");
  const system = [
    "You maintain a team's Context Picture (goals, decisions, requirements, open questions).",
    "Given the latest user message and recent chat, return ONLY JSON for a patch, or {\"skip\":true} if nothing durable changed.",
    'Patch shape: {"addGoals":[],"addDecisions":[],"addRequirements":[],"addOpenQuestions":[],"resolveOpenQuestions":[],"setNotes":null}',
    "Only include keys that change. Prefer short, concrete strings. Do not invent facts not implied by the chat.",
    "resolveOpenQuestions lists exact open-question strings that were answered.",
  ].join(" ");
  const user = [
    `Current picture:\n${JSON.stringify(input.picture)}`,
    recent ? `Recent chat:\n${recent}` : "",
    `Latest message:\n${input.message}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    let text = "";
    for await (const chunk of input.model.stream({
      system,
      messages: [{ role: "user", content: user }],
      effort: "low",
    })) {
      text += chunk;
    }
    const json = extractJson(text);
    if (!json || json.skip === true) return null;
    const patch = cleanPicturePatch(json);
    return patch && patchHasChanges(patch) ? patch : null;
  } catch {
    return null;
  }
}

function extractJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Offline / mock path: capture an explicit "Decision: …" style line. */
function heuristicPatch(
  message: string,
  picture: ContextPictureContent,
): ContextPicturePatch | null {
  const patch: ContextPicturePatch = {};
  const decision = message.match(
    /(?:^|\n)\s*(?:decision|we decided|let'?s go with)\s*[:—-]\s*(.+)$/im,
  );
  if (decision?.[1]) {
    const text = decision[1].trim();
    if (
      text &&
      !picture.decisions.some((d) => d.text.toLowerCase() === text.toLowerCase())
    ) {
      patch.addDecisions = [text];
    }
  }
  const requirement = message.match(
    /(?:^|\n)\s*(?:requirement|must)\s*[:—-]\s*(.+)$/im,
  );
  if (requirement?.[1]) {
    const text = requirement[1].trim();
    if (
      text &&
      !picture.requirements.some((r) => r.toLowerCase() === text.toLowerCase())
    ) {
      patch.addRequirements = [text];
    }
  }
  const question = message.match(
    /(?:^|\n)\s*(?:open question|unresolved)\s*[:—-]\s*(.+)$/im,
  );
  if (question?.[1]) {
    const text = question[1].trim();
    if (
      text &&
      !picture.openQuestions.some((q) => q.toLowerCase() === text.toLowerCase())
    ) {
      patch.addOpenQuestions = [text];
    }
  }
  const goal = message.match(/(?:^|\n)\s*(?:goal|we'?re building)\s*[:—-]\s*(.+)$/im);
  if (goal?.[1]) {
    const text = goal[1].trim();
    if (
      text &&
      !picture.goals.some((g) => g.toLowerCase() === text.toLowerCase())
    ) {
      patch.addGoals = [text];
    }
  }
  return patchHasChanges(patch) ? patch : null;
}
