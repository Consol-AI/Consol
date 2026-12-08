/**
 * Prompt section for authoritative figures. Always include every hydrated
 * metric (workspaces rarely have many) so agents don't invent numbers.
 */
import { listEnabledMetricsWithValues } from "@/lib/facts/store";
import type { SemanticMetric } from "@/lib/facts/types";
import { promptTypeLine, typedValueText } from "@/lib/facts/value-types";

export type FactsContext = {
  text: string;
  metrics: SemanticMetric[];
};

/** `2026-12-05T06:02:11.000Z` → `2026-12-05 06:02 UTC`. */
function utcMinute(isoTime: string): string {
  const date = new Date(isoTime);
  if (Number.isNaN(date.getTime())) return isoTime;
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function formatSource(metric: SemanticMetric): string {
  const source = metric.provenance.source;
  if (!source) return "";
  if (metric.sourceKind === "connector") {
    const syncedAt = metric.provenance.synced_at || metric.hydratedAt;
    return `- **Source:** ${source}${syncedAt ? ` (synced ${utcMinute(syncedAt)})` : ""}`;
  }
  return `- **Source:** ${source}${
    metric.provenance.url ? ` (${metric.provenance.url})` : ""
  }`;
}

function formatPeriod(metric: SemanticMetric): string {
  if (!metric.periodStart || !metric.periodEnd) return "";
  return metric.periodStart === metric.periodEnd
    ? `- **Period:** ${metric.periodStart}`
    : `- **Period:** ${metric.periodStart} – ${metric.periodEnd}`;
}

export function formatMetricBlock(metric: SemanticMetric): string {
  const value =
    metric.valueText ||
    typedValueText(metric.valueType, metric.value, metric.unit, metric.valueOptions) ||
    "(no value)";
  const typeLine = promptTypeLine(metric.valueType, metric.valueOptions);
  const lines = [
    `### ${metric.name} (\`${metric.key}\`)`,
    `- **Value:** ${value}`,
    typeLine ? `- **Type:** ${typeLine}` : "",
    formatPeriod(metric),
    metric.asOf ? `- **As of:** ${metric.asOf}` : "",
    metric.description ? `- **Meaning:** ${metric.description}` : "",
    metric.unit && !value.endsWith(metric.unit)
      ? `- **Unit:** ${metric.unit}`
      : "",
    metric.hydratedAt ? `- **Hydrated:** ${metric.hydratedAt}` : "",
    formatSource(metric),
  ].filter(Boolean);
  return lines.join("\n");
}

export function formatFactsContext(metrics: SemanticMetric[]): string {
  if (metrics.length === 0) return "";
  return [
    "## Authoritative figures",
    "These values come from this workspace's semantic facts store. Treat them as ground truth for numbers, rates, and counts. Do not invent, estimate, or round conflicting figures — if a figure is missing here, say you don't have it rather than guessing. When a figure has a period, cite it with that date range and its source.",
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
