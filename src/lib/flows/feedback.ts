/**
 * Reviewer feedback left at human gates ("Request changes"). Client-safe:
 * no server imports, so the UI can use it too.
 */

/** Longest feedback a reviewer can send back through a gate. */
export const MAX_FEEDBACK_LENGTH = 4000;

type FeedbackEvent = {
  id: string;
  stage_key: string;
  stage_type: string;
  outcome: string;
  metadata?: Record<string, unknown> | string | null;
  created_at: string;
};

export type PendingFeedback = { eventId: string; feedback: string };

/** Trim and cap reviewer feedback. */
export function normalizeFeedback(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, MAX_FEEDBACK_LENGTH);
}

/** One-line excerpt for summaries and feeds. */
export function feedbackExcerpt(feedback: string, max = 140): string {
  const flat = feedback.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

export function eventMetadata(
  metadata: FeedbackEvent["metadata"],
): Record<string, unknown> {
  if (!metadata) return {};
  if (typeof metadata === "string") {
    try {
      const parsed: unknown = JSON.parse(metadata);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return metadata;
}

function isCompletedRun(event: FeedbackEvent): boolean {
  return event.outcome === "done" || event.outcome === "success";
}

/**
 * The latest human "request changes" aimed at `stageKey` that the stage has
 * not yet answered with a new successful run. Failed reruns keep it pending,
 * so "Try again" still applies the feedback.
 */
export function pendingFeedbackForStage(
  events: FeedbackEvent[],
  stageKey: string,
): PendingFeedback | null {
  // Events arrive oldest-first; sort defensively, stable on ties.
  const ordered = events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => {
      const diff =
        new Date(a.event.created_at).getTime() -
        new Date(b.event.created_at).getTime();
      return diff || a.index - b.index;
    })
    .map(({ event }) => event);

  for (let i = ordered.length - 1; i >= 0; i--) {
    const event = ordered[i];
    if (event.stage_key === stageKey && isCompletedRun(event)) return null;
    if (event.stage_type !== "human" || event.outcome !== "reject") continue;
    const metadata = eventMetadata(event.metadata);
    if (metadata.targetStageKey !== stageKey) continue;
    const feedback = normalizeFeedback(metadata.feedback);
    if (!feedback) continue;
    return { eventId: event.id, feedback };
  }
  return null;
}
