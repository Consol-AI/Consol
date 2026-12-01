/** Client-safe one-line workspace status shared by Home and session headers. */

export type StatusCounts = {
  /** Work items at a human or legacy gate. */
  needsYou: number;
  /** Unconfirmed proposals in the viewer's sessions. */
  proposals: number;
  agentsWorking: number;
  failed: number;
};

/** Verb and tone for one Recent-activity entry. */
export function describeActivity(entry: {
  kind: "stage" | "agent_run";
  outcome: string;
  pr_url: string;
}): { verb: string; tone: "good" | "bad" | "neutral" } {
  const outcome = entry.outcome.toLowerCase();
  if (entry.kind === "agent_run") {
    if (["finished", "completed", "succeeded"].includes(outcome)) {
      return {
        verb: entry.pr_url ? "agent opened a PR" : "agent finished",
        tone: "good",
      };
    }
    if (["cancelled", "stopped", "expired"].includes(outcome)) {
      return { verb: "agent run stopped", tone: "neutral" };
    }
    if (outcome === "failed" || outcome === "error") {
      return { verb: "agent run failed", tone: "bad" };
    }
    return { verb: `agent run ${outcome}`, tone: "neutral" };
  }
  if (outcome === "failure") return { verb: "failed", tone: "bad" };
  if (outcome === "reject") return { verb: "changes requested", tone: "bad" };
  if (outcome === "approve") return { verb: "approved", tone: "good" };
  if (outcome === "cancelled") return { verb: "flow stopped", tone: "neutral" };
  return { verb: "completed", tone: "good" };
}

/** "3 need you · 2 agents running · 1 failed" */
export function statusLine(counts: StatusCounts): string {
  const needsYou = counts.needsYou + counts.proposals;
  const parts = [
    `${needsYou} need${needsYou === 1 ? "s" : ""} you`,
    `${counts.agentsWorking} ${counts.agentsWorking === 1 ? "agent" : "agents"} running`,
  ];
  if (counts.failed) parts.push(`${counts.failed} failed`);
  return parts.join(" · ");
}
