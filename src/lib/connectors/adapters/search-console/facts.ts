/**
 * Build Search Console Facts from API responses. Pure: no I/O.
 *
 * Rules (never invent or estimate a value):
 * - Totals come from the dimensionless query exactly as the API reports
 *   them, never from summed rows (anonymised queries are hidden from rows).
 * - CTR and average position are left out when there were no impressions;
 *   writing 0 or "N/A" would be made up.
 * - Distinct query/page counts are left out when pagination hit its cap.
 */
import type { ConnectorFactWrite, SyncRange } from "@/lib/connectors/types";
import type { SearchAnalyticsRow } from "@/lib/connectors/adapters/search-console/api";
import type { FactTable } from "@/lib/facts/value-types";

export const TOP_N = 10;
const TOP_KEY_MAX = 120;

export type DimensionResult = {
  rows: SearchAnalyticsRow[];
  /** False when paging stopped at the page cap (more rows may exist). */
  complete: boolean;
};

export type SearchConsoleSyncData = {
  property: string;
  range: SyncRange;
  windowDays: number;
  /** The dimensionless row, or null when the API returned no rows. */
  totals: SearchAnalyticsRow | null;
  queries: DimensionResult;
  pages: DimensionResult;
};

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function label(key: string): string {
  const flat = key.replace(/\s+/g, " ").trim() || "(not set)";
  return flat.length > TOP_KEY_MAX ? `${flat.slice(0, TOP_KEY_MAX - 1)}…` : flat;
}

/** "best padel courts — 42 clicks, 1,310 impr, CTR 0.0321, pos 6.1" */
function formatRow(row: SearchAnalyticsRow): string {
  const key = label(row.keys?.[0] ?? "");
  return (
    `${key} — ${integer.format(row.clicks)} clicks, ${integer.format(row.impressions)} impr, ` +
    `CTR ${Number(row.ctr.toPrecision(3))}, pos ${row.position.toFixed(1)}`
  );
}

/** Top rows by clicks (then impressions), as the API reported them. */
export function topRows(rows: SearchAnalyticsRow[], n = TOP_N): SearchAnalyticsRow[] {
  return [...rows]
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
    .slice(0, n);
}

/** Prompt text for a top list (the fact's `value_text`). */
export function formatTopList(rows: SearchAnalyticsRow[]): string {
  const top = topRows(rows);
  return top.length ? top.map(formatRow).join("; ") : "None in period";
}

/**
 * Top rows as a typed table. Numbers are stored exactly as the API reported
 * them; only the label is trimmed (to 120 characters).
 */
export function topTable(
  rows: SearchAnalyticsRow[],
  dimension: "query" | "page",
  complete: boolean,
): FactTable {
  return {
    columns: [
      { key: dimension, label: dimension === "query" ? "Query" : "Page", type: "identifier" },
      { key: "clicks", label: "Clicks", type: "count" },
      { key: "impressions", label: "Impressions", type: "count" },
      { key: "ctr", label: "CTR", type: "ratio" },
      { key: "position", label: "Avg. position", type: "rank" },
    ],
    rows: topRows(rows).map((row) => ({
      [dimension]: label(row.keys?.[0] ?? ""),
      clicks: row.clicks,
      impressions: row.impressions,
      ctr: row.ctr,
      position: row.position,
    })),
    sortedBy: "clicks",
    complete,
  };
}

export function buildSearchConsoleFacts(data: SearchConsoleSyncData): ConnectorFactWrite[] {
  const w = `${data.windowDays}d`;
  const days = `${data.windowDays} days`;
  const period = { periodStart: data.range.start, periodEnd: data.range.end };
  const facts: ConnectorFactWrite[] = [];

  facts.push({
    key: "gsc_property",
    name: "Search Console property",
    description: "The Google Search Console property these gsc_ facts were read from.",
    valueType: "identifier",
    value: data.property,
    ...period,
  });

  // No rows for a property we can read: there were genuinely no clicks or
  // impressions in the period.
  const clicks = data.totals?.clicks ?? 0;
  const impressions = data.totals?.impressions ?? 0;
  facts.push(
    {
      key: `gsc_clicks_${w}`,
      name: `Search clicks (${days})`,
      description: "Total Google Search clicks for the property, as reported by Search Console (final data).",
      unit: "clicks",
      valueType: "count",
      value: clicks,
      ...period,
    },
    {
      key: `gsc_impressions_${w}`,
      name: `Search impressions (${days})`,
      description: "Total Google Search impressions for the property, as reported by Search Console (final data).",
      unit: "impressions",
      valueType: "count",
      value: impressions,
      ...period,
    },
  );

  if (data.totals && impressions > 0) {
    facts.push(
      {
        key: `gsc_ctr_${w}`,
        name: `Search CTR (${days})`,
        description: "Click-through rate as a fraction (0–1), exactly as reported by Search Console.",
        valueType: "ratio",
        value: data.totals.ctr,
        ...period,
      },
      {
        key: `gsc_avg_position_${w}`,
        name: `Average search position (${days})`,
        description: "Average position in Google Search results (1 = top), exactly as reported by Search Console.",
        valueType: "rank",
        value: data.totals.position,
        ...period,
      },
    );
  }

  if (data.queries.complete) {
    facts.push({
      key: `gsc_queries_count_${w}`,
      name: `Search queries with impressions (${days})`,
      description: "Distinct queries Search Console reports for the property (anonymised queries excluded).",
      unit: "queries",
      valueType: "count",
      value: data.queries.rows.length,
      ...period,
    });
  }
  if (data.pages.complete) {
    facts.push({
      key: `gsc_pages_count_${w}`,
      name: `Pages with search impressions (${days})`,
      description: "Distinct pages Search Console reports for the property.",
      unit: "pages",
      valueType: "count",
      value: data.pages.rows.length,
      ...period,
    });
  }

  facts.push(
    {
      key: `gsc_top_queries_${w}`,
      name: `Top search queries by clicks (${days})`,
      description: `Top ${TOP_N} queries by clicks with clicks, impressions, CTR and average position from Search Console.`,
      valueType: "table",
      value: topTable(data.queries.rows, "query", data.queries.complete),
      valueText: formatTopList(data.queries.rows),
      ...period,
    },
    {
      key: `gsc_top_pages_${w}`,
      name: `Top pages by search clicks (${days})`,
      description: `Top ${TOP_N} pages by clicks with clicks, impressions, CTR and average position from Search Console.`,
      valueType: "table",
      value: topTable(data.pages.rows, "page", data.pages.complete),
      valueText: formatTopList(data.pages.rows),
      ...period,
    },
  );

  return facts;
}
