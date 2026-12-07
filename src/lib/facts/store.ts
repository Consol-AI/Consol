import { sql } from "@/lib/db";
import {
  formatFactValue,
  isFactSourceKind,
  normalizeSourceConfig,
} from "@/lib/facts/sources";
import {
  nextFactRun,
  normalizeFactSchedule,
} from "@/lib/facts/schedule";
import type {
  FactSourceConfig,
  FactSourceKind,
  FactWriteInput,
  SemanticMetric,
  SemanticMetricRun,
} from "@/lib/facts/types";
import { createId } from "@/lib/id";
import { normalizeTags } from "@/lib/knowledge/markdown";
import {
  enqueueFactHydrate,
  factHydrateDedupeKey,
} from "@/lib/jobs/enqueue";
import { cancelQueuedJobByDedupeKey } from "@/lib/jobs/queue";

export class FactError extends Error {
  readonly code: "invalid" | "not_found" | "conflict";

  constructor(
    message: string,
    code: "invalid" | "not_found" | "conflict" = "invalid",
  ) {
    super(message);
    this.name = "FactError";
    this.code = code;
  }
}

type MetricRow = {
  id: string;
  organization_id: string;
  key: string;
  name: string;
  description: string;
  unit: string;
  tags: unknown;
  source_kind: string;
  source_config: unknown;
  schedule_cron: string | null;
  schedule_timezone: string;
  enabled: boolean;
  value: unknown;
  value_text: string | null;
  as_of: string | Date | null;
  hydrated_at: string | Date | null;
  hydrated_by: string | null;
  provenance: unknown;
  last_error: string;
  next_run_at: string | Date | null;
  connector_key?: string | null;
  connection_id?: string | null;
  period_start?: string | Date | null;
  period_end?: string | Date | null;
  created_by: string;
  updated_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

type RunRow = {
  id: string;
  metric_id: string;
  status: string;
  value: unknown;
  value_text: string | null;
  as_of: string | Date | null;
  error: string;
  provenance: unknown;
  hydrated_by: string;
  created_at: string | Date;
};

const KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;

function iso(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return new Date(value).toISOString();
}

/** `date` columns → `YYYY-MM-DD` (drivers return Date or string). */
export function isoDate(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // pg returns `date` as local-midnight Date objects; read local parts.
  if (value instanceof Date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return date.toISOString().slice(0, 10);
}

function parseJson(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    // Drivers often return jsonb string primitives as plain JS strings
    // (`"pro"` → `pro`); JSON.parse then fails — keep the string.
    return raw;
  }
}

function stringList(raw: unknown): string[] {
  const value = parseJson(raw);
  return Array.isArray(value) ? value.map(String) : [];
}

function stringRecord(raw: unknown): Record<string, string> {
  const value = parseJson(raw);
  const out: Record<string, string> = {};
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === "string") out[key] = entry;
    }
  }
  return out;
}

function toMetric(row: MetricRow): SemanticMetric {
  const kind = (
    isFactSourceKind(row.source_kind) ? row.source_kind : "manual"
  ) as FactSourceKind;
  return {
    id: row.id,
    organizationId: row.organization_id,
    key: row.key,
    name: row.name,
    description: row.description ?? "",
    unit: row.unit ?? "",
    tags: normalizeTags(stringList(row.tags)),
    sourceKind: kind,
    sourceConfig: (parseJson(row.source_config) ?? {}) as FactSourceConfig,
    scheduleCron: row.schedule_cron,
    scheduleTimezone: row.schedule_timezone || "UTC",
    enabled: Boolean(row.enabled),
    value: parseJson(row.value),
    valueText: row.value_text,
    asOf: iso(row.as_of),
    hydratedAt: iso(row.hydrated_at),
    hydratedBy: row.hydrated_by,
    provenance: stringRecord(row.provenance),
    lastError: row.last_error ?? "",
    nextRunAt: iso(row.next_run_at),
    connectorKey: row.connector_key ?? null,
    connectionId: row.connection_id ?? null,
    periodStart: isoDate(row.period_start),
    periodEnd: isoDate(row.period_end),
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: iso(row.created_at)!,
    updatedAt: iso(row.updated_at)!,
  };
}

function toRun(row: RunRow): SemanticMetricRun {
  return {
    id: row.id,
    metricId: row.metric_id,
    status: row.status === "ok" ? "ok" : "error",
    value: parseJson(row.value),
    valueText: row.value_text,
    asOf: iso(row.as_of),
    error: row.error ?? "",
    provenance: stringRecord(row.provenance),
    hydratedBy: row.hydrated_by,
    createdAt: iso(row.created_at)!,
  };
}

function normalizeKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

function validateWrite(input: FactWriteInput): {
  key: string;
  name: string;
  description: string;
  unit: string;
  tags: string[];
  sourceKind: FactSourceKind;
  sourceConfig: FactSourceConfig;
  scheduleCron: string | null;
  scheduleTimezone: string;
  enabled: boolean;
  nextRunAt: Date | null;
} {
  const key = normalizeKey(input.key);
  const name = input.name.trim().slice(0, 200);
  if (!name) throw new FactError("A fact needs a name.");
  if (!KEY_RE.test(key)) {
    throw new FactError(
      "Keys must start with a letter and use only lowercase letters, digits, and underscores (max 64).",
    );
  }
  if (!isFactSourceKind(input.sourceKind)) {
    throw new FactError("Unknown source kind.");
  }
  const source = normalizeSourceConfig(input.sourceKind, input.sourceConfig ?? {});
  if (!source.ok) throw new FactError(source.error);
  const schedule = normalizeFactSchedule(
    input.scheduleCron,
    input.scheduleTimezone,
  );
  if (!schedule.ok) throw new FactError(schedule.error);
  return {
    key,
    name,
    description: (input.description ?? "").trim().slice(0, 4000),
    unit: (input.unit ?? "").trim().slice(0, 40),
    tags: normalizeTags(input.tags ?? []),
    sourceKind: input.sourceKind,
    sourceConfig: source.config,
    scheduleCron: schedule.schedule.cron || null,
    scheduleTimezone: schedule.schedule.timezone,
    enabled: input.enabled !== false,
    nextRunAt: schedule.nextRunAt,
  };
}

async function syncScheduleJob(metric: SemanticMetric): Promise<void> {
  await cancelQueuedJobByDedupeKey(
    factHydrateDedupeKey(metric.id),
    "Fact schedule updated",
  );
  if (
    !metric.enabled ||
    !metric.scheduleCron ||
    !metric.nextRunAt ||
    metric.sourceKind === "manual"
  ) {
    return;
  }
  await enqueueFactHydrate({
    metricId: metric.id,
    occurrence: new Date(metric.nextRunAt),
  });
}

export async function listMetrics(
  organizationId: string,
): Promise<SemanticMetric[]> {
  const rows = await sql<MetricRow>(
    `select * from semantic_metrics
     where organization_id = $1
     order by name asc, key asc`,
    [organizationId],
  );
  return rows.map(toMetric);
}

export async function listEnabledMetricsWithValues(
  organizationId: string,
): Promise<SemanticMetric[]> {
  const rows = await sql<MetricRow>(
    `select * from semantic_metrics
     where organization_id = $1 and enabled = true
       and value is not null
     order by name asc, key asc`,
    [organizationId],
  );
  return rows.map(toMetric);
}

export async function getMetric(
  organizationId: string,
  id: string,
): Promise<SemanticMetric | null> {
  const [row] = await sql<MetricRow>(
    `select * from semantic_metrics where organization_id = $1 and id = $2`,
    [organizationId, id],
  );
  return row ? toMetric(row) : null;
}

export async function getMetricById(id: string): Promise<SemanticMetric | null> {
  if (!/^smt_[a-z0-9]+$/i.test(id)) return null;
  const [row] = await sql<MetricRow>(
    `select * from semantic_metrics where id = $1`,
    [id],
  );
  return row ? toMetric(row) : null;
}

export async function listMetricRuns(
  metricId: string,
  limit = 20,
): Promise<SemanticMetricRun[]> {
  const rows = await sql<RunRow>(
    `select * from semantic_metric_runs
     where metric_id = $1
     order by created_at desc
     limit $2`,
    [metricId, Math.min(50, Math.max(1, limit))],
  );
  return rows.map(toRun);
}

export async function createMetric(
  organizationId: string,
  input: FactWriteInput,
): Promise<SemanticMetric> {
  const v = validateWrite(input);
  const id = createId("smt");
  let value: unknown = null;
  let valueText: string | null = null;
  let asOf: string | null = null;
  let hydratedAt: string | null = null;
  let hydratedBy: string | null = null;
  const provenance: Record<string, string> = {};

  if (v.sourceKind === "static") {
    const staticValue = (v.sourceConfig as { value: unknown }).value;
    value = staticValue;
    valueText = formatFactValue(staticValue, v.unit) || null;
    asOf = new Date().toISOString();
    hydratedAt = asOf;
    hydratedBy = input.actorSub;
    provenance.source = "static";
  } else if (v.sourceKind === "manual" && input.manualValue !== undefined) {
    value = input.manualValue;
    valueText = formatFactValue(input.manualValue, v.unit) || null;
    asOf = new Date().toISOString();
    hydratedAt = asOf;
    hydratedBy = input.actorSub;
    provenance.source = "manual";
  }

  try {
    const [row] = await sql<MetricRow>(
      `insert into semantic_metrics (
         id, organization_id, key, name, description, unit, tags,
         source_kind, source_config, schedule_cron, schedule_timezone, enabled,
         value, value_text, as_of, hydrated_at, hydrated_by, provenance,
         next_run_at, created_by, updated_by
       ) values (
         $1, $2, $3, $4, $5, $6, $7::jsonb,
         $8, $9::jsonb, $10, $11, $12,
         $13::jsonb, $14, $15::timestamptz, $16::timestamptz, $17, $18::jsonb,
         $19::timestamptz, $20, $20
       ) returning *`,
      [
        id,
        organizationId,
        v.key,
        v.name,
        v.description,
        v.unit,
        JSON.stringify(v.tags),
        v.sourceKind,
        JSON.stringify(v.sourceConfig),
        v.scheduleCron,
        v.scheduleTimezone,
        v.enabled,
        value === null ? null : JSON.stringify(value),
        valueText,
        asOf,
        hydratedAt,
        hydratedBy,
        JSON.stringify(provenance),
        v.nextRunAt?.toISOString() ?? null,
        input.actorSub,
      ],
    );
    const metric = toMetric(row!);
    await syncScheduleJob(metric);
    return metric;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/unique|duplicate/i.test(message)) {
      throw new FactError(`A fact with key "${v.key}" already exists.`, "conflict");
    }
    throw error;
  }
}

export async function updateMetric(
  organizationId: string,
  id: string,
  input: FactWriteInput,
): Promise<SemanticMetric> {
  const existing = await getMetric(organizationId, id);
  if (!existing) throw new FactError("Fact not found.", "not_found");
  if (existing.sourceKind === "connector") {
    throw new FactError(
      "This fact is synced by a connector and can't be edited here.",
      "conflict",
    );
  }
  const v = validateWrite(input);

  let value = existing.value;
  let valueText = existing.valueText;
  let asOf = existing.asOf;
  let hydratedAt = existing.hydratedAt;
  let hydratedBy = existing.hydratedBy;
  let provenance = existing.provenance;

  if (v.sourceKind === "static") {
    const staticValue = (v.sourceConfig as { value: unknown }).value;
    value = staticValue;
    valueText = formatFactValue(staticValue, v.unit) || null;
    asOf = new Date().toISOString();
    hydratedAt = asOf;
    hydratedBy = input.actorSub;
    provenance = { source: "static" };
  } else if (v.sourceKind === "manual" && input.manualValue !== undefined) {
    value = input.manualValue;
    valueText = formatFactValue(input.manualValue, v.unit) || null;
    asOf = new Date().toISOString();
    hydratedAt = asOf;
    hydratedBy = input.actorSub;
    provenance = { source: "manual" };
  }

  try {
    const [row] = await sql<MetricRow>(
      `update semantic_metrics set
         key = $3, name = $4, description = $5, unit = $6, tags = $7::jsonb,
         source_kind = $8, source_config = $9::jsonb,
         schedule_cron = $10, schedule_timezone = $11, enabled = $12,
         value = $13::jsonb, value_text = $14,
         as_of = $15::timestamptz, hydrated_at = $16::timestamptz,
         hydrated_by = $17, provenance = $18::jsonb,
         next_run_at = $19::timestamptz, updated_by = $20, updated_at = now(),
         last_error = case when $8 = 'manual' then '' else last_error end
       where organization_id = $1 and id = $2
       returning *`,
      [
        organizationId,
        id,
        v.key,
        v.name,
        v.description,
        v.unit,
        JSON.stringify(v.tags),
        v.sourceKind,
        JSON.stringify(v.sourceConfig),
        v.scheduleCron,
        v.scheduleTimezone,
        v.enabled,
        value === null || value === undefined ? null : JSON.stringify(value),
        valueText,
        asOf,
        hydratedAt,
        hydratedBy,
        JSON.stringify(provenance),
        v.nextRunAt?.toISOString() ?? null,
        input.actorSub,
      ],
    );
    if (!row) throw new FactError("Fact not found.", "not_found");
    const metric = toMetric(row);
    await syncScheduleJob(metric);
    return metric;
  } catch (error) {
    if (error instanceof FactError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (/unique|duplicate/i.test(message)) {
      throw new FactError(`A fact with key "${v.key}" already exists.`, "conflict");
    }
    throw error;
  }
}

export async function deleteMetric(
  organizationId: string,
  id: string,
): Promise<boolean> {
  await cancelQueuedJobByDedupeKey(
    factHydrateDedupeKey(id),
    "Fact deleted",
  );
  const rows = await sql<{ id: string }>(
    `delete from semantic_metrics where organization_id = $1 and id = $2 returning id`,
    [organizationId, id],
  );
  return rows.length > 0;
}

export async function setMetricNextRun(
  id: string,
  nextRunAt: Date | null,
): Promise<void> {
  await sql(
    `update semantic_metrics set next_run_at = $2::timestamptz, updated_at = now()
     where id = $1`,
    [id, nextRunAt?.toISOString() ?? null],
  );
}

export type PersistHydrationInput = {
  metricId: string;
  status: "ok" | "error";
  value?: unknown;
  unit?: string;
  asOf?: Date;
  error?: string;
  provenance?: Record<string, string>;
  hydratedBy: string;
  /** When ok and scheduled, advance next_run_at from this schedule. */
  reschedule?: { cron: string; timezone: string } | null;
  /** Connector-sourced values: who wrote it and the period it covers. */
  connector?: {
    key: string;
    connectionId: string;
    periodStart: string;
    periodEnd: string;
  };
};

/** Write a hydrate result + run row; trim history to the latest 50 runs. */
export async function persistHydration(
  input: PersistHydrationInput,
): Promise<{ metric: SemanticMetric; run: SemanticMetricRun }> {
  const asOf = (input.asOf ?? new Date()).toISOString();
  const valueText =
    input.status === "ok"
      ? formatFactValue(input.value, input.unit ?? "") || null
      : null;
  const provenance = input.provenance ?? {};
  const error = (input.error ?? "").slice(0, 2000);
  const runId = createId("smr");

  const updateNextRun = Boolean(input.reschedule?.cron);
  const nextRunAt = updateNextRun
    ? (nextFactRun(input.reschedule!, new Date())?.toISOString() ?? null)
    : null;

  const [row] = await sql<MetricRow>(
    `update semantic_metrics set
       value = case when $2 = 'ok' then $3::jsonb else value end,
       value_text = case when $2 = 'ok' then $4 else value_text end,
       as_of = case when $2 = 'ok' then $5::timestamptz else as_of end,
       hydrated_at = now(),
       hydrated_by = $6,
       provenance = case when $2 = 'ok' then $7::jsonb else provenance end,
       last_error = $8,
       next_run_at = case when $9::boolean then $10::timestamptz else next_run_at end,
       connector_key = case when $2 = 'ok' and $11::text is not null then $11 else connector_key end,
       connection_id = case when $2 = 'ok' and $11::text is not null then $12 else connection_id end,
       period_start = case when $2 = 'ok' and $11::text is not null then $13::date else period_start end,
       period_end = case when $2 = 'ok' and $11::text is not null then $14::date else period_end end,
       updated_at = now()
     where id = $1
     returning *`,
    [
      input.metricId,
      input.status,
      input.status === "ok" ? JSON.stringify(input.value ?? null) : null,
      valueText,
      asOf,
      input.hydratedBy,
      JSON.stringify(provenance),
      input.status === "ok" ? "" : error,
      updateNextRun,
      nextRunAt,
      input.connector?.key ?? null,
      input.connector?.connectionId ?? null,
      input.connector?.periodStart ?? null,
      input.connector?.periodEnd ?? null,
    ],
  );
  if (!row) throw new FactError("Fact not found.", "not_found");

  const [runRow] = await sql<RunRow>(
    `insert into semantic_metric_runs (
       id, metric_id, status, value, value_text, as_of, error, provenance, hydrated_by,
       connector_key, connection_id, period_start, period_end
     ) values ($1, $2, $3, $4::jsonb, $5, $6::timestamptz, $7, $8::jsonb, $9,
               $10, $11, $12::date, $13::date)
     returning *`,
    [
      runId,
      input.metricId,
      input.status,
      input.status === "ok" ? JSON.stringify(input.value ?? null) : null,
      valueText,
      input.status === "ok" ? asOf : null,
      error,
      JSON.stringify(provenance),
      input.hydratedBy,
      input.connector?.key ?? null,
      input.connector?.connectionId ?? null,
      input.connector?.periodStart ?? null,
      input.connector?.periodEnd ?? null,
    ],
  );

  await sql(
    `delete from semantic_metric_runs
     where metric_id = $1
       and id not in (
         select id from semantic_metric_runs
         where metric_id = $1
         order by created_at desc
         limit 50
       )`,
    [input.metricId],
  );

  return { metric: toMetric(row), run: toRun(runRow!) };
}
