/**
 * Prompt section for measurable workspace targets.
 */
import { listActiveTargetsForOrg, withProgress } from "@/lib/targets/store";
import type { TargetWithProgress } from "@/lib/targets/types";

export type TargetsContext = {
  text: string;
  targets: TargetWithProgress[];
};

function formatTargetBlock(target: TargetWithProgress): string {
  const lines = [
    `### ${target.title}`,
    `- **Progress:** ${target.progress.summary}`,
    target.progress.ratio != null
      ? `- **Completion:** ${Math.round(target.progress.ratio * 100)}%`
      : "",
    `- **Status:** ${target.status}${target.progress.achieved ? " (threshold met)" : ""}`,
    target.metricKey ? `- **Fact:** \`${target.metricKey}\`` : "",
    target.deadline ? `- **Deadline:** ${target.deadline}` : "",
    target.description ? `- **Why:** ${target.description}` : "",
  ].filter(Boolean);
  return lines.join("\n");
}

export function formatTargetsContext(targets: TargetWithProgress[]): string {
  if (targets.length === 0) return "";
  return [
    "## Measurable targets",
    "These are the workspace's desired outcomes. Prefer work that moves progress toward them. Cite the linked Fact values; do not invent figures. Objectives may be refreshed as progress changes.",
    "",
    targets.map(formatTargetBlock).join("\n\n"),
  ].join("\n");
}

/**
 * Active targets for an agent prompt. Never throws: a targets-store failure
 * must not fail the agent stage or chat turn.
 */
export async function targetsContextFor(
  organizationId: string | null | undefined,
): Promise<TargetsContext> {
  const empty: TargetsContext = { text: "", targets: [] };
  if (!organizationId) return empty;
  try {
    const active = await listActiveTargetsForOrg(organizationId);
    const targets = await Promise.all(active.map(withProgress));
    return { text: formatTargetsContext(targets), targets };
  } catch (error) {
    console.warn("[targets] could not load context", error);
    return empty;
  }
}
