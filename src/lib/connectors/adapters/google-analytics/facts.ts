/**
 * Build Google Analytics (GA4) Facts from Data API reports. Pure: no I/O.
 *
 * Rules (never invent or estimate a value):
 * - Totals come from the dimensionless report exactly as GA reports them,
 *   never from summed rows (users are de-duplicated across the range, and
 *   breakdowns may be thresholded).
 * - Rates and averages are left out when there were no sessions; writing 0
 *   or "N/A" would be made up.
 * - Organic sessions are only written when the channel breakdown is complete.
 */
import type { ConnectorFactWrite, SyncRange } from "@/lib/connectors/types";
import type { ReportResult, ReportRow } from "@/lib/connectors/adapters/google-analytics/api";
import type { FactScalarValueType, FactTable } from "@/lib/facts/value-types";

export const TOP_N = 10;
const LABEL_MAX = 120;

/** Metrics in the totals report (the Data API allows at most 10 per call). */
export const TOTAL_METRICS = [
  "sessions",
  "totalUsers",
  "newUsers",
  "screenPageViews",
  "engagedSessions",
  "engagementRate",
  "bounceRate",
  "averageSessionDuration",
  "keyEvents",
] as const;

export const ORGANIC_CHANNEL = "Organic Search";

export type AnalyticsSyncData = {
  property: string;
  propertyName: string;
  range: SyncRange;
  windowDays: number;
  totals: ReportResult;
  /** sessionDefaultChannelGroup × sessions, engagedSessions, keyEvents. */
  channels: ReportResult;
  /** landingPage × sessions, engagementRate, keyEvents (top N). */
  landingPages: ReportResult;
  /** sessionSourceMedium × sessions, keyEvents (top N). */
  sources: ReportResult;
};

const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

function label(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim() || "(not set)";
  return flat.length > LABEL_MAX ? `${flat.slice(0, LABEL_MAX - 1)}…` : flat;
}

function formatRow(row: ReportRow): string {
  const parts = [`${integer.format(row.metrics.sessions ?? 0)} sessions`];
  if (row.metrics.engagedSessions !== undefined) {
    parts.push(`${integer.format(row.metrics.engagedSessions)} engaged`);
  }
  if (row.metrics.engagementRate !== undefined) {
    parts.push(`engagement ${Number(row.metrics.engagementRate.toPrecision(3))}`);
  }
  if (row.metrics.keyEvents !== undefined) {
    parts.push(`${integer.format(row.metrics.keyEvents)} key events`);
  }
  return `${label(row.dimensions[0] ?? "")} — ${parts.join(", ")}`;
}

function topReportRows(report: ReportResult, n = TOP_N): ReportRow[] {
  return [...report.rows]
    .sort((a, b) => (b.metrics.sessions ?? 0) - (a.metrics.sessions ?? 0))
    .slice(0, n);
}

/** Top rows by sessions, as GA reported them (the fact's prompt text). */
export function formatTopList(report: ReportResult, n = TOP_N): string {
  const top = topReportRows(report, n);
  return top.length ? top.map(formatRow).join("; ") : "None in period";
}

/** A GA metric shown as a table column. */
type MetricColumn = { metric: string; label: string; type: FactScalarValueType };

const SESSIONS: MetricColumn = { metric: "sessions", label: "Sessions", type: "count" };
const ENGAGED: MetricColumn = { metric: "engagedSessions", label: "Engaged sessions", type: "count" };
const ENGAGEMENT_RATE: MetricColumn = { metric: "engagementRate", label: "Engagement rate", type: "ratio" };
// GA reports key events as a float metric, so not a strict count.
const KEY_EVENTS: MetricColumn = { metric: "keyEvents", label: "Key events", type: "number" };

/**
 * Top rows by sessions as a typed table. Metrics GA didn't return are null
 * ("—"), never 0.
 */
export function topTable(
  report: ReportResult,
  dimension: { key: string; label: string },
  metrics: MetricColumn[],
): FactTable {
  return {
    columns: [
      { key: dimension.key, label: dimension.label, type: "identifier" },
      ...metrics.map((m) => ({ key: columnKey(m.metric), label: m.label, type: m.type })),
    ],
    rows: topReportRows(report).map((row) => {
      const out: FactTable["rows"][number] = { [dimension.key]: label(row.dimensions[0] ?? "") };
      for (const m of metrics) out[columnKey(m.metric)] = row.metrics[m.metric] ?? null;
      return out;
    }),
    sortedBy: "sessions",
    complete: isComplete(report),
  };
}

/** `engagedSessions` → `engaged_sessions` (table column keys are snake_case). */
function columnKey(metric: string): string {
  return metric.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
}

/** The breakdown holds every row GA has for the period. */
export function isComplete(report: ReportResult): boolean {
  return report.rowCount <= report.rows.length;
}

export function buildAnalyticsFacts(data: AnalyticsSyncData): ConnectorFactWrite[] {
  const w = `${data.windowDays}d`;
  const days = `${data.windowDays} days`;
  const period = { periodStart: data.range.start, periodEnd: data.range.end };
  const tz = data.totals.timeZone ? ` Dates are in the property's time zone (${data.totals.timeZone}).` : "";
  const facts: ConnectorFactWrite[] = [];

  facts.push({
    key: "ga4_property",
    name: "Google Analytics property",
    description: "The GA4 property these ga4_ facts were read from.",
    valueType: "identifier",
    value: `${data.propertyName} (${data.property})`,
    ...period,
  });

  // No rows for a property we can read: there was genuinely no traffic.
  const t = data.totals.rows[0]?.metrics ?? {};
  const sessions = t.sessions ?? 0;
  const count = (
    metric: string,
    key: string,
    name: string,
    unit: string,
    description: string,
    valueType: "count" | "number" = "count",
  ) =>
    facts.push({
      key: `ga4_${key}_${w}`,
      name: `${name} (${days})`,
      description: `${description} As reported by Google Analytics.${tz}`,
      unit,
      valueType,
      value: t[metric] ?? 0,
      ...period,
    });

  count("sessions", "sessions", "Sessions", "sessions", "Total sessions for the property.");
  count("totalUsers", "users", "Users", "users", "Distinct users across the whole period (not a sum of daily users).");
  count("newUsers", "new_users", "New users", "users", "Users who visited for the first time in the period.");
  count("screenPageViews", "pageviews", "Views", "views", "Page and screen views.");
  count("engagedSessions", "engaged_sessions", "Engaged sessions", "sessions", "Sessions lasting 10s+, with a key event, or with 2+ views.");
  // GA's keyEvents is a float metric; a fractional value must not fail the sync.
  count("keyEvents", "key_events", "Key events", "events", "Key events (formerly conversions) across all key event types.", "number");

  if (data.totals.rows.length && sessions > 0) {
    facts.push(
      {
        key: `ga4_engagement_rate_${w}`,
        name: `Engagement rate (${days})`,
        description: "Engaged sessions ÷ sessions as a fraction (0–1), exactly as reported by Google Analytics.",
        valueType: "ratio",
        value: t.engagementRate ?? 0,
        ...period,
      },
      {
        key: `ga4_bounce_rate_${w}`,
        name: `Bounce rate (${days})`,
        description: "Share of sessions that were not engaged, as a fraction (0–1), exactly as reported by Google Analytics.",
        valueType: "ratio",
        value: t.bounceRate ?? 0,
        ...period,
      },
      {
        key: `ga4_avg_session_duration_${w}`,
        name: `Average session duration (${days})`,
        description: "Average session length in seconds, exactly as reported by Google Analytics.",
        unit: "seconds",
        valueType: "duration",
        valueOptions: { durationUnit: "seconds" },
        value: t.averageSessionDuration ?? 0,
        ...period,
      },
    );
  }

  if (isComplete(data.channels)) {
    const organic = data.channels.rows.find((r) => r.dimensions[0] === ORGANIC_CHANNEL);
    facts.push({
      key: `ga4_organic_sessions_${w}`,
      name: `Organic search sessions (${days})`,
      description: `Sessions in GA's default "${ORGANIC_CHANNEL}" channel group.`,
      unit: "sessions",
      valueType: "count",
      value: organic?.metrics.sessions ?? 0,
      ...period,
    });
  }

  facts.push(
    {
      key: `ga4_top_channels_${w}`,
      name: `Top channels by sessions (${days})`,
      description: "Default channel groups by sessions, with engaged sessions and key events, from Google Analytics.",
      valueType: "table",
      value: topTable(data.channels, { key: "channel", label: "Channel" }, [SESSIONS, ENGAGED, KEY_EVENTS]),
      valueText: formatTopList(data.channels),
      ...period,
    },
    {
      key: `ga4_top_landing_pages_${w}`,
      name: `Top landing pages by sessions (${days})`,
      description: `Top ${TOP_N} landing pages by sessions, with engagement rate and key events, from Google Analytics.`,
      valueType: "table",
      value: topTable(
        data.landingPages,
        { key: "landing_page", label: "Landing page" },
        [SESSIONS, ENGAGEMENT_RATE, KEY_EVENTS],
      ),
      valueText: formatTopList(data.landingPages),
      ...period,
    },
    {
      key: `ga4_top_sources_${w}`,
      name: `Top sources by sessions (${days})`,
      description: `Top ${TOP_N} source / medium pairs by sessions, with key events, from Google Analytics.`,
      valueType: "table",
      value: topTable(data.sources, { key: "source_medium", label: "Source / medium" }, [SESSIONS, KEY_EVENTS]),
      valueText: formatTopList(data.sources),
      ...period,
    },
  );

  return facts;
}
