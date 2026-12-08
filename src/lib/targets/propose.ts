import { createId } from "@/lib/id";
import { getTextModel } from "@/lib/models";
import { parseProposalJson } from "@/lib/proposals/infer";
import { withProgress } from "@/lib/targets/store";
import type {
  TargetObjectiveProposal,
  WorkspaceTarget,
} from "@/lib/targets/types";
import type { WorkspaceObjective } from "@/lib/workspace/types";

function objective(
  title: string,
  successSignal: string,
  priority: number,
): WorkspaceObjective {
  return { id: createId("obj"), title, successSignal, priority };
}

function sanitizeObjectives(raw: unknown): WorkspaceObjective[] {
  if (!Array.isArray(raw)) return [];
  const out: WorkspaceObjective[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const title = String(row.title ?? "").trim();
    if (!title) continue;
    out.push(
      objective(
        title.slice(0, 200),
        String(row.successSignal ?? "").slice(0, 400),
        Number(row.priority) || out.length + 1,
      ),
    );
  }
  return out
    .sort((a, b) => a.priority - b.priority)
    .map((o, i) => ({ ...o, priority: i + 1 }))
    .slice(0, 6);
}

/** Keyword heuristic when no model is configured. */
export function proposeObjectivesHeuristic(
  target: WorkspaceTarget,
  existing: WorkspaceObjective[],
  progressSummary: string,
): TargetObjectiveProposal {
  const title = target.title.trim() || "the target";
  const metric = target.metricKey || "the linked Fact";
  const objectives: WorkspaceObjective[] = [
    objective(
      `Instrument and trust ${metric}`,
      `${metric} hydrated regularly; agents use Facts, not guesses`,
      1,
    ),
    objective(
      `Ship the highest-leverage move toward ${title}`,
      `Measurable movement on ${progressSummary}`,
      2,
    ),
    objective(
      `Review progress on ${title} weekly`,
      `Decide keep / change / stop based on Fact movement`,
      3,
    ),
  ];

  // Preserve unrelated existing objectives that are not already covered.
  const covered = new Set(
    objectives.map((o) => o.title.toLowerCase()),
  );
  for (const o of existing) {
    if (covered.has(o.title.toLowerCase())) continue;
    if (objectives.length >= 5) break;
    // Keep prior themes that still look useful, demoted in priority.
    objectives.push({
      ...o,
      id: createId("obj"),
      priority: objectives.length + 1,
    });
  }

  return {
    objectives: objectives.map((o, i) => ({ ...o, priority: i + 1 })),
    rationale: `Drafted objectives to move ${progressSummary} (no model configured — heuristic).`,
  };
}

async function proposeFromModel(
  target: WorkspaceTarget,
  existing: WorkspaceObjective[],
  progressSummary: string,
  achieved: boolean,
): Promise<TargetObjectiveProposal | null> {
  const model = getTextModel();
  if (!model) return null;

  const system = [
    "You help a Consol workspace reach a measurable target.",
    "Return ONLY a JSON object with keys:",
    '  objectives (array of {title, successSignal, priority}),',
    "  rationale (string).",
    "Keep 2–5 concrete objectives that move the metric toward the target.",
    "successSignal must be observable (preferably tied to the Fact or delivery).",
    "Prefer refreshing/replacing stale objectives over inventing unrelated themes.",
    "Do not invent numeric Fact values — use only the progress summary provided.",
  ].join("\n");

  const prompt = [
    `Target: ${target.title}`,
    target.description ? `Description: ${target.description}` : "",
    `Fact key: ${target.metricKey || "(none)"}`,
    `Comparator: ${target.comparator}`,
    `Desired value: ${target.targetValueText || String(target.targetValue)}`,
    target.deadline ? `Deadline: ${target.deadline}` : "",
    `Progress: ${progressSummary}`,
    `Already achieved: ${achieved ? "yes" : "no"}`,
    `Current workspace objectives: ${JSON.stringify(existing)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const text = await model.generate({ system, prompt });
  const json = parseProposalJson(text);
  if (!json) return null;
  const objectives = sanitizeObjectives(json.objectives);
  if (objectives.length === 0) return null;
  return {
    objectives,
    rationale: String(json.rationale ?? "Drafted toward the target.").slice(
      0,
      2000,
    ),
  };
}

/** Propose (or refresh) workspace objectives that advance a target. */
export async function proposeObjectivesTowardTarget(input: {
  target: WorkspaceTarget;
  existingObjectives: WorkspaceObjective[];
}): Promise<TargetObjectiveProposal> {
  const enriched = await withProgress(input.target);
  const progressSummary = enriched.progress.summary;
  try {
    const fromModel = await proposeFromModel(
      input.target,
      input.existingObjectives,
      progressSummary,
      enriched.progress.achieved,
    );
    if (fromModel) return fromModel;
  } catch (error) {
    console.warn("[targets] model propose failed, using heuristic", error);
  }
  return proposeObjectivesHeuristic(
    input.target,
    input.existingObjectives,
    progressSummary,
  );
}

/**
 * Merge a confirmed proposal into the workspace objective list.
 * Replaces previously linked target objectives; keeps unrelated ones.
 */
export function mergeObjectivesForTarget(input: {
  existing: WorkspaceObjective[];
  linkedObjectiveIds: string[];
  proposed: WorkspaceObjective[];
}): WorkspaceObjective[] {
  const linked = new Set(input.linkedObjectiveIds);
  const kept = input.existing.filter((o) => !linked.has(o.id));
  const proposed = input.proposed.map((o, i) => ({
    ...o,
    id: o.id || createId("obj"),
    priority: i + 1,
  }));
  const merged = [...proposed];
  for (const o of kept) {
    if (merged.some((m) => m.title.toLowerCase() === o.title.toLowerCase())) {
      continue;
    }
    merged.push({ ...o, priority: merged.length + 1 });
  }
  return merged.map((o, i) => ({ ...o, priority: i + 1 })).slice(0, 8);
}
