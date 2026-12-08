/**
 * Hydrate a semantic metric from its source (static / HTTP / manual no-op).
 */
import { readJsonPath } from "@/lib/facts/sources";
import {
  formatFactDisplay,
  type FactValueOptions,
  type FactValueType,
} from "@/lib/facts/value-types";
import {
  getMetricById,
  persistHydration,
  type PersistHydrationInput,
} from "@/lib/facts/store";
import type {
  HttpSourceConfig,
  HydrateResult,
  StaticSourceConfig,
} from "@/lib/facts/types";

const HTTP_TIMEOUT_MS = 15_000;
const HTTP_MAX_BYTES = 1_000_000;

export type HydrateOptions = {
  actorSub: string;
  /** Advance the schedule after this run (scheduled jobs). */
  reschedule?: boolean;
};

async function fetchHttpValue(
  config: HttpSourceConfig,
): Promise<{ value: unknown; provenance: Record<string, string> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HTTP_TIMEOUT_MS);
  try {
    const response = await fetch(config.url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        ...(config.headers ?? {}),
      },
      redirect: "follow",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
    }
    const length = Number(response.headers.get("content-length") ?? "0");
    if (length > HTTP_MAX_BYTES) {
      throw new Error(`Response larger than ${HTTP_MAX_BYTES} bytes`);
    }
    const text = await response.text();
    if (text.length > HTTP_MAX_BYTES) {
      throw new Error(`Response larger than ${HTTP_MAX_BYTES} bytes`);
    }
    let json: unknown;
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      throw new Error("Response is not valid JSON");
    }
    const value = readJsonPath(json, config.path);
    if (value === undefined) {
      throw new Error(
        config.path
          ? `JSON path "${config.path}" not found`
          : "Empty JSON response",
      );
    }
    return {
      value,
      provenance: {
        source: "http",
        url: config.url,
        path: config.path || "(root)",
        status: String(response.status),
      },
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Refresh one metric. Manual sources keep their current value unless
 * `manualValue` is passed (UI save path). Scheduled/on-demand HTTP and
 * static sources re-read their config.
 */
export async function hydrateMetric(
  metricId: string,
  options: HydrateOptions & { manualValue?: unknown } = {
    actorSub: "system",
  },
): Promise<HydrateResult> {
  const metric = await getMetricById(metricId);
  if (!metric) {
    throw new Error(`Fact not found: ${metricId}`);
  }
  if (metric.sourceKind === "connector") {
    // Connector facts refresh through their connector's sync job
    // (src/lib/connectors/sync.ts); callers should queue that instead.
    throw new Error(
      "Connector facts refresh through their connector's sync, not hydrate.",
    );
  }

  const reschedule =
    options.reschedule && metric.scheduleCron
      ? { cron: metric.scheduleCron, timezone: metric.scheduleTimezone }
      : null;

  const base: Pick<
    PersistHydrationInput,
    "metricId" | "hydratedBy" | "reschedule" | "unit"
  > = {
    metricId: metric.id,
    hydratedBy: options.actorSub,
    reschedule,
    unit: metric.unit,
  };

  try {
    if (metric.sourceKind === "manual") {
      if (options.manualValue !== undefined) {
        return persistHydration({
          ...base,
          status: "ok",
          value: options.manualValue,
          provenance: { source: "manual" },
        });
      }
      // Manual "refresh" is a no-op success that still advances the schedule
      // when asked (schedules on manual are unusual but allowed as reminders).
      if (metric.value === null || metric.value === undefined) {
        return persistHydration({
          ...base,
          status: "error",
          error: "Set a value for this manual fact first.",
        });
      }
      return persistHydration({
        ...base,
        status: "ok",
        value: metric.value,
        asOf: metric.asOf ? new Date(metric.asOf) : new Date(),
        provenance: { ...metric.provenance, source: "manual" },
      });
    }

    if (metric.sourceKind === "static") {
      const config = metric.sourceConfig as StaticSourceConfig;
      return persistHydration({
        ...base,
        status: "ok",
        value: config.value,
        provenance: { source: "static" },
      });
    }

    if (metric.sourceKind === "http") {
      const config = metric.sourceConfig as HttpSourceConfig;
      const { value, provenance } = await fetchHttpValue(config);
      return persistHydration({
        ...base,
        status: "ok",
        value,
        provenance,
      });
    }

    return persistHydration({
      ...base,
      status: "error",
      error: `Unsupported source kind: ${metric.sourceKind}`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return persistHydration({
      ...base,
      status: "error",
      error: message,
    });
  }
}

/**
 * One-line, type-formatted label for lists. A failed refresh keeps showing
 * the last good value (callers add an error badge); "Error: …" only appears
 * when there has never been a value.
 */
export function metricValueLabel(metric: {
  valueType: FactValueType;
  valueOptions: FactValueOptions;
  valueText: string | null;
  value: unknown;
  unit: string;
  lastError: string;
}): string {
  if (metric.value !== null && metric.value !== undefined) {
    return (
      formatFactDisplay(metric.valueType, metric.value, metric.unit, metric.valueOptions) ||
      metric.valueText ||
      "—"
    );
  }
  if (metric.lastError) return `Error: ${metric.lastError}`;
  return metric.valueText || "—";
}
