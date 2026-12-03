/**
 * Prompt section for authoritative figures. Always include every hydrated
 * metric (workspaces rarely have many) so agents don't invent numbers.
 */
import { formatFactValue } from "@/lib/facts/sources";
import { listEnabledMetricsWithValues } from "@/lib/facts/store";
import type { SemanticMetric } from "@/lib/facts/types";

export type FactsContext = {
  text: string;
  metrics: SemanticMetric[];
};

function formatMetricBlock(metric: SemanticMetric): string {
  const value =
    metric.valueText ||
    formatFactValue(metric.value, metric.unit) ||
    "(no value)";
  const lines = [
    `### ${metric.name} (\`${metric.key}\`)`,
    `- **Value:** ${value}`,
    metric.asOf ? `- **As of:** ${metric.asOf}` : "",
    metric.description ? `- **Meaning:** ${metric.description}` : "",
    metric.unit && !metric.valueText?.endsWith(metric.unit)
      ? `- **Unit:** ${metric.unit}`
      : "",
    metric.hydratedAt ? `- **Hydrated:** ${metric.hydratedAt}` : "",
    metric.provenance.source
      ? `- **Source:** ${metric.provenance.source}${
          metric.provenance.url ? ` (${metric.provenance.url})` : ""
        }`
      : "",
  ].filter(Boolean);
  return lines.join("\n");
}

export function formatFactsContext(metrics: SemanticMetric[]): string {
  if (metrics.length === 0) return "";
  return [
    "## Authoritative figures",
    "These values come from this workspace's semantic facts store. Treat them as ground truth for numbers, rates, and counts. Do not invent, estimate, or round conflicting figures — if a figure is missing here, say you don't have it rather than guessing.",
    "",
    metrics.map(formatMetricBlock).join("\n\n"),
  ].join("\n");
}

/**
 * Authoritative figures for an agent prompt. Never throws: a facts-store
 * failure must not fail the agent stage or chat turn.
 */
export async function factsContextFor(
  organizationId: string | null | undefined,
): Promise<FactsContext> {
  const empty: FactsContext = { text: "", metrics: [] };
  if (!organizationId) return empty;
  try {
    const metrics = await listEnabledMetricsWithValues(organizationId);
    return { text: formatFactsContext(metrics), metrics };
  } catch (error) {
    console.warn("[facts] could not load context", error);
    return empty;
  }
}
