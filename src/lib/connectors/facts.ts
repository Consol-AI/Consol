/**
 * Write connector sync output as Facts (semantic_metrics) tagged with the
 * connector, connection, period and run, through the facts store's
 * `persistHydration` so run history keeps a time series.
 */
import { sql } from "@/lib/db";
import { ConnectorError } from "@/lib/connectors/errors";
import type {
  ConnectorAdapter,
  ConnectorFactWrite,
} from "@/lib/connectors/types";
import { redact } from "@/lib/connectors/redact";
import { createId } from "@/lib/id";
import { persistHydration } from "@/lib/facts/store";
import {
  isFactValueType,
  normalizeValueOptions,
  validateFactValue,
} from "@/lib/facts/value-types";

/** Same rule as facts/store.ts KEY_RE. */
const FACT_KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Every fact lands in Forge's prompt: keep connectors to summaries. */
export const CONNECTOR_FACT_SOFT_LIMIT = 25;
/** Hard stop so a buggy adapter can't flood the prompt. */
export const CONNECTOR_FACT_HARD_LIMIT = 100;

function validDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** Validate an adapter's facts. Returns human-readable problems (empty = ok). */
export function validateConnectorFacts(
  adapter: Pick<ConnectorAdapter, "factKeyPrefix">,
  facts: ConnectorFactWrite[],
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  if (facts.length > CONNECTOR_FACT_HARD_LIMIT) {
    problems.push(
      `Sync returned ${facts.length} facts; the limit is ${CONNECTOR_FACT_HARD_LIMIT}. Write aggregates, not rows.`,
    );
  }
  for (const fact of facts) {
    const key = fact.key;
    if (!FACT_KEY_RE.test(key)) {
      problems.push(`Fact key "${key}" must be lowercase letters, digits and underscores.`);
    } else if (!key.startsWith(adapter.factKeyPrefix)) {
      problems.push(`Fact key "${key}" must start with "${adapter.factKeyPrefix}".`);
    }
    if (seen.has(key)) problems.push(`Fact key "${key}" appears twice.`);
    seen.add(key);
    if (!fact.name?.trim()) problems.push(`Fact "${key}" needs a name.`);
    if (!isFactValueType(fact.valueType)) {
      problems.push(`Fact "${key}" needs a valueType (count, ratio, table, …).`);
    } else {
      const problem = validateFactValue(fact.valueType, fact.value);
      if (problem) problems.push(`Fact "${key}": ${problem}.`);
      const options = normalizeValueOptions(fact.valueType, fact.valueOptions ?? {});
      if (!options.ok) problems.push(`Fact "${key}": ${options.error}`);
    }
    if (!validDate(fact.periodStart) || !validDate(fact.periodEnd)) {
      problems.push(`Fact "${key}" period must be YYYY-MM-DD dates.`);
    } else if (fact.periodStart > fact.periodEnd) {
      problems.push(`Fact "${key}" period starts after it ends.`);
    }
  }
  return problems;
}

const TAG_KEY_RE = /^[a-z_]{1,32}$/;
const TAG_VALUE_MAX = 200;
/** Provenance keys the framework owns; adapter tags can't replace them. */
const RESERVED_PROVENANCE_KEYS = new Set([
  "source",
  "connector",
  "synced_at",
  "period_start",
  "period_end",
  "run_id",
]);

/**
 * Clean adapter-supplied provenance tags: valid keys only, no reserved keys,
 * string values capped and redacted.
 */
export function sanitizeProvenanceTags(
  tags: Record<string, unknown> | undefined,
  secrets: readonly string[] = [],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(tags ?? {})) {
    if (!TAG_KEY_RE.test(key) || RESERVED_PROVENANCE_KEYS.has(key)) continue;
    if (typeof raw !== "string" && typeof raw !== "number" && typeof raw !== "boolean") continue;
    out[key] = redact(String(raw), secrets).slice(0, TAG_VALUE_MAX);
  }
  return out;
}

type ExistingRow = {
  id: string;
  key: string;
  source_kind: string;
  connector_key: string | null;
};

export async function writeConnectorFacts(input: {
  adapter: ConnectorAdapter;
  organizationId: string;
  connectionId: string;
  runId: string;
  facts: ConnectorFactWrite[];
  /** Extra provenance for every fact (see `ConnectorSyncResult.tags`). */
  tags?: Record<string, string>;
  /** Credentials to redact from tag values. */
  secrets?: readonly string[];
  syncedAt: Date;
}): Promise<number> {
  const { adapter, facts } = input;
  const tags = sanitizeProvenanceTags(input.tags, input.secrets);
  const problems = validateConnectorFacts(adapter, facts);
  if (problems.length) {
    // Adapter bug, not something the user can fix by reconnecting.
    throw new ConnectorError("permanent", { detail: problems.slice(0, 5).join(" ") });
  }
  if (facts.length > CONNECTOR_FACT_SOFT_LIMIT) {
    console.warn(
      `[connectors] ${adapter.key} wrote ${facts.length} facts (> ${CONNECTOR_FACT_SOFT_LIMIT}); every fact goes into Forge's prompt.`,
    );
  }
  if (facts.length === 0) return 0;

  const existing = await sql<ExistingRow>(
    `select id, key, source_kind, connector_key from semantic_metrics
     where organization_id = $1 and key = any($2::text[])`,
    [input.organizationId, facts.map((f) => f.key)],
  );
  const byKey = new Map(existing.map((row) => [row.key, row]));
  // Never overwrite a fact someone created by hand (or another connector's).
  const clash = existing.find(
    (row) => row.source_kind !== "connector" || row.connector_key !== adapter.key,
  );
  if (clash) {
    throw new ConnectorError("config", {
      safeMessage: `Fact key "${clash.key}" is already used by another fact`,
      detail: `Key clash on ${clash.key}`,
    });
  }

  const syncedAt = input.syncedAt.toISOString();
  for (const fact of facts) {
    let metricId = byKey.get(fact.key)?.id;
    const options = normalizeValueOptions(fact.valueType, fact.valueOptions ?? {});
    const valueOptions = JSON.stringify(options.ok ? options.options : {});
    if (!metricId) {
      metricId = createId("smt");
      await sql(
        `insert into semantic_metrics (
           id, organization_id, key, name, description, unit, tags,
           source_kind, source_config, enabled,
           connector_key, connection_id, created_by, updated_by,
           value_type, value_options
         ) values ($1, $2, $3, $4, $5, $6, $7::jsonb,
                   'connector', '{}'::jsonb, true, $8, $9, $10, $10,
                   $11, $12::jsonb)
         on conflict (organization_id, key) do nothing`,
        [
          metricId,
          input.organizationId,
          fact.key,
          fact.name.trim().slice(0, 200),
          (fact.description ?? "").trim().slice(0, 4000),
          (fact.unit ?? "").trim().slice(0, 40),
          JSON.stringify([adapter.key]),
          adapter.key,
          input.connectionId,
          `connector:${adapter.key}`,
          fact.valueType,
          valueOptions,
        ],
      );
    } else {
      // Keep name/description/unit/type in step with the adapter's definitions.
      await sql(
        `update semantic_metrics set name = $2, description = $3, unit = $4,
           value_type = $5, value_options = $6::jsonb,
           enabled = true, updated_at = now()
         where id = $1`,
        [
          metricId,
          fact.name.trim().slice(0, 200),
          (fact.description ?? "").trim().slice(0, 4000),
          (fact.unit ?? "").trim().slice(0, 40),
          fact.valueType,
          valueOptions,
        ],
      );
    }
    await persistHydration({
      metricId,
      status: "ok",
      value: fact.value,
      valueText: fact.valueText,
      unit: fact.unit ?? "",
      asOf: fact.asOf ? new Date(fact.asOf) : input.syncedAt,
      hydratedBy: `connector:${adapter.key}`,
      provenance: {
        ...tags,
        source: adapter.name,
        connector: adapter.key,
        synced_at: syncedAt,
        period_start: fact.periodStart,
        period_end: fact.periodEnd,
        run_id: input.runId,
      },
      connector: {
        key: adapter.key,
        connectionId: input.connectionId,
        periodStart: fact.periodStart,
        periodEnd: fact.periodEnd,
      },
    });
  }
  return facts.length;
}
