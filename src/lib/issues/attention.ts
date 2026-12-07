import type { Stage, WorkItem } from "@/lib/factory";
import { parseStageConfig } from "@/lib/flows/stage-config";

/**
 * The one rule for "where does this work item stand?". Home, the Work page
 * and Forge's chat context all bucket items through `classifyAttention`, so
 * their counts always agree.
 */
export type AttentionBucket =
  | "needs_you"
  | "failed"
  | "agents_working"
  | "waiting"
  | "done";

export const ATTENTION_LABELS: Record<AttentionBucket, string> = {
  needs_you: "Needs you",
  failed: "Failed",
  agents_working: "Agents working",
  waiting: "Waiting",
  done: "Done",
};

export const ATTENTION_ORDER: AttentionBucket[] = [
  "needs_you",
  "failed",
  "agents_working",
  "waiting",
  "done",
];

/** Script stages that run a coding agent or CI, so they count as agent work. */
export const AGENT_SCRIPT_STAGE_KEYS: readonly string[] = [
  "build",
  "validate",
  "cursor-build",
];

export type AttentionInput = {
  /** open | done | stopped */
  status: string;
  stage_type?: string | null;
  stage_key?: string | null;
  /**
   * True when the item's latest background job for its current stage failed
   * and nothing has been queued since (a stall someone must retry or stop).
   */
  failed?: boolean | null;
  /** Optional script stage: someone chooses to run it or skip it. */
  optional?: boolean | null;
};

export function classifyAttention(input: AttentionInput): AttentionBucket {
  // Stopped flows are finished too: nothing for anyone to act on.
  if (input.status === "done" || input.status === "stopped") return "done";
  if (input.failed) return "failed";
  const type = input.stage_type || "legacy";
  if (type === "human") return "needs_you";
  // Legacy free-move stages still need a human to nudge them.
  if (type === "legacy") return "needs_you";
  if (type === "agent") return "agents_working";
  if (type === "http") return "agents_working";
  if (type === "script") {
    if (input.optional || input.stage_key === "pull-and-run") return "needs_you";
    return AGENT_SCRIPT_STAGE_KEYS.includes(input.stage_key || "")
      ? "agents_working"
      : "waiting";
  }
  return "waiting";
}

export function attentionBucketForItem(
  item: WorkItem,
  stageById: Map<string, Stage>,
): AttentionBucket {
  const stage = stageById.get(item.stage_id);
  if (!stage && item.status !== "done" && item.status !== "stopped") {
    return "waiting";
  }
  const config = stage ? parseStageConfig(stage.config) : {};
  return classifyAttention({
    status: item.status,
    stage_type: stage?.stage_type,
    stage_key: stage?.stage_key,
    optional: config.optional === true || stage?.stage_key === "pull-and-run",
  });
}

export function emptyAttentionCounts(): Record<AttentionBucket, number> {
  return { needs_you: 0, failed: 0, agents_working: 0, waiting: 0, done: 0 };
}

export function groupIssuesByAttention(
  items: WorkItem[],
  stages: Stage[],
): Record<AttentionBucket, WorkItem[]> {
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const groups: Record<AttentionBucket, WorkItem[]> = {
    needs_you: [],
    failed: [],
    agents_working: [],
    waiting: [],
    done: [],
  };
  for (const item of items) {
    groups[attentionBucketForItem(item, stageById)].push(item);
  }
  return groups;
}

export function attentionCounts(
  items: WorkItem[],
  stages: Stage[],
): Record<AttentionBucket, number> {
  const groups = groupIssuesByAttention(items, stages);
  const counts = emptyAttentionCounts();
  for (const bucket of ATTENTION_ORDER) counts[bucket] = groups[bucket].length;
  return counts;
}
