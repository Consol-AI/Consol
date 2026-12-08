/**
 * Pure helpers for the Facts UI: periods, dates and grouping facts by source
 * and section. No I/O.
 */
import type { SemanticMetric } from "@/lib/facts/types";
import { factSectionFor, type FactSection } from "@/lib/facts/value-types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(ymd: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

/** `2026-12-05` → "5 Dec" (or "5 Dec 2026" with the year). */
export function formatDay(ymd: string, withYear = false): string {
  const p = parts(ymd);
  if (!p) return ymd;
  return `${p.d} ${MONTHS[p.m - 1]}${withYear ? ` ${p.y}` : ""}`;
}

/** Inclusive number of days in a `YYYY-MM-DD` range. */
export function periodDays(start: string, end: string): number | null {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return Math.round((b - a) / 86_400_000) + 1;
}

/** "8 Nov – 5 Dec 2026 (28 days)"; a single day → "5 Dec 2026". */
export function formatPeriod(start: string, end: string): string {
  if (start === end) return formatDay(end, true);
  const a = parts(start);
  const b = parts(end);
  const days = periodDays(start, end);
  const range =
    a && b && a.y === b.y
      ? `${formatDay(start)} – ${formatDay(end, true)}`
      : `${formatDay(start, true)} – ${formatDay(end, true)}`;
  return days ? `${range} (${days} day${days === 1 ? "" : "s"})` : range;
}

/** ISO time → "8 Dec 2026, 08:09 UTC". */
export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const ymd = date.toISOString().slice(0, 10);
  return `${formatDay(ymd, true)}, ${date.toISOString().slice(11, 16)} UTC`;
}

/** Drop a "(28 days)" suffix when the group already states that window. */
export function stripWindowSuffix(name: string, days: number | null): string {
  if (!days) return name;
  const suffix = ` (${days} day${days === 1 ? "" : "s"})`;
  return name.endsWith(suffix) ? name.slice(0, -suffix.length) : name;
}

export type FactPeriod = { start: string; end: string };

export type FactGroup = {
  id: string;
  kind: "connector" | "workspace";
  /** Connector key for connector groups. */
  connectorKey: string | null;
  name: string;
  /** The most common period in the group (connector groups). */
  period: FactPeriod | null;
  sections: Record<FactSection, SemanticMetric[]>;
  metrics: SemanticMetric[];
};

function samePeriod(metric: SemanticMetric, period: FactPeriod | null): boolean {
  return Boolean(period && metric.periodStart === period.start && metric.periodEnd === period.end);
}

/** A fact's period when it differs from its group's (else null). */
export function ownPeriod(metric: SemanticMetric, group: Pick<FactGroup, "period">): FactPeriod | null {
  if (!metric.periodStart || !metric.periodEnd) return null;
  if (samePeriod(metric, group.period)) return null;
  return { start: metric.periodStart, end: metric.periodEnd };
}

function commonPeriod(metrics: SemanticMetric[]): FactPeriod | null {
  const counts = new Map<string, { period: FactPeriod; n: number }>();
  for (const m of metrics) {
    if (!m.periodStart || !m.periodEnd) continue;
    const id = `${m.periodStart}|${m.periodEnd}`;
    const entry = counts.get(id) ?? { period: { start: m.periodStart, end: m.periodEnd }, n: 0 };
    entry.n += 1;
    counts.set(id, entry);
  }
  let best: { period: FactPeriod; n: number } | null = null;
  for (const entry of counts.values()) {
    // Ties go to the most recent period.
    if (!best || entry.n > best.n || (entry.n === best.n && entry.period.end > best.period.end)) {
      best = entry;
    }
  }
  return best?.period ?? null;
}

function sectioned(metrics: SemanticMetric[]): Record<FactSection, SemanticMetric[]> {
  const sections: Record<FactSection, SemanticMetric[]> = { summary: [], breakdown: [], detail: [] };
  for (const metric of metrics) sections[factSectionFor(metric.valueType)].push(metric);
  for (const list of Object.values(sections)) {
    list.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
  }
  return sections;
}

/**
 * Connector groups first (by connector name), then "Workspace facts"
 * (manual, static, http). Every fact lands in exactly one group and section.
 */
export function groupFacts(
  metrics: SemanticMetric[],
  connectorNames: ReadonlyMap<string, string> = new Map(),
): FactGroup[] {
  const byConnector = new Map<string, SemanticMetric[]>();
  const workspace: SemanticMetric[] = [];
  for (const metric of metrics) {
    if (metric.sourceKind === "connector") {
      const key = metric.connectorKey ?? "unknown";
      byConnector.set(key, [...(byConnector.get(key) ?? []), metric]);
    } else {
      workspace.push(metric);
    }
  }

  const groups: FactGroup[] = [...byConnector.entries()].map(([key, list]) => ({
    id: `connector:${key}`,
    kind: "connector",
    connectorKey: key === "unknown" ? null : key,
    name:
      connectorNames.get(key) ??
      list.find((m) => m.provenance.source)?.provenance.source ??
      key,
    period: commonPeriod(list),
    sections: sectioned(list),
    metrics: list,
  }));
  groups.sort((a, b) => a.name.localeCompare(b.name));

  if (workspace.length) {
    groups.push({
      id: "workspace",
      kind: "workspace",
      connectorKey: null,
      name: "Workspace facts",
      period: null,
      sections: sectioned(workspace),
      metrics: workspace,
    });
  }
  return groups;
}
