import { eventMetadata, feedbackExcerpt } from "@/lib/flows/feedback";

/**
 * Rules that stop automated rework from looping. Pure (no server imports) so
 * they are easy to test.
 */

/**
 * How many times a failing automated stage may send the item back for
 * rework (e.g. Validate → Build) before the flow stops and waits for a
 * person. Each cycle can mean another agent run, so this also caps spend.
 */
export const MAX_AUTO_REWORK_CYCLES = 2;

type ReworkEvent = {
  stage_key: string;
  stage_type: string;
  outcome: string;
  summary?: string;
  metadata?: Record<string, unknown> | string | null;
  created_at: string;
};

function oldestFirst<T extends { created_at: string }>(events: T[]): T[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => {
      const diff =
        new Date(a.event.created_at).getTime() -
        new Date(b.event.created_at).getTime();
      return diff || a.index - b.index;
    })
    .map(({ event }) => event);
}

function isCompletedRun(outcome: string): boolean {
  return outcome === "success" || outcome === "done";
}

/**
 * Consecutive failed runs of `stageKey` since a person last acted on the
 * item (any human gate event) or the stage last succeeded.
 */
export function automaticFailureStreak(
  events: ReworkEvent[],
  stageKey: string,
): number {
  const ordered = oldestFirst(events);
  let streak = 0;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const event = ordered[i]!;
    if (event.stage_type === "human") break;
    if (event.stage_key !== stageKey) continue;
    if (isCompletedRun(event.outcome)) break;
    if (event.outcome === "failure") streak++;
  }
  return streak;
}

/** True when the failure streak means the flow should stop retrying. */
export function reworkLimitReached(
  events: ReworkEvent[],
  stageKey: string,
  limit = MAX_AUTO_REWORK_CYCLES,
): boolean {
  return automaticFailureStreak(events, stageKey) > limit;
}

/**
 * Build was re-entered while a pull request already exists. Coding agents
 * can't push follow-up commits to an existing PR yet, so returning "success"
 * would silently skip the requested work (and, after a CI failure, loop
 * Validate → Build forever). Returns why Build can't continue on its own, or
 * null when it may proceed with the existing PR:
 *
 * - a reviewer sent the item back to Build (with or without feedback), or
 * - a later stage failed (e.g. Validate: CI is red),
 *
 * unless Build already reported that and someone has run it again since,
 * which means they handled it on the PR branch themselves.
 */
export function existingPrReworkReason(
  events: ReworkEvent[],
  stageKey: string,
): string | null {
  const ordered = oldestFirst(events);
  for (let i = ordered.length - 1; i >= 0; i--) {
    const event = ordered[i]!;
    if (event.stage_key === stageKey) {
      // Build's own latest run decides: a reported block followed by a rerun
      // means "continue"; an earlier success means nothing new came back.
      return null;
    }
    if (event.stage_type === "human") {
      if (event.outcome !== "reject") return null;
      const metadata = eventMetadata(event.metadata);
      if (metadata.targetStageKey && metadata.targetStageKey !== stageKey) {
        return null;
      }
      const feedback =
        typeof metadata.feedback === "string" ? metadata.feedback.trim() : "";
      return feedback
        ? `A reviewer requested changes: ${feedbackExcerpt(feedback)}`
        : "A reviewer sent the pull request back for more work.";
    }
    if (event.outcome === "failure") {
      const detail = event.summary?.trim();
      return detail
        ? `${event.stage_key} failed: ${feedbackExcerpt(detail)}`
        : `${event.stage_key} failed.`;
    }
  }
  return null;
}
