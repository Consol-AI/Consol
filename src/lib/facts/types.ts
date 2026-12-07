/**
 * Semantic facts: workspace-defined metrics with meaning + hydrated values.
 * Agents get these as authoritative figures so they don't invent numbers.
 */

/**
 * `connector` facts are written only by the connector framework
 * (src/lib/connectors) and are read-only in the facts UI.
 */
export type FactSourceKind = "manual" | "static" | "http" | "connector";

export type ManualSourceConfig = Record<string, never>;

export type StaticSourceConfig = {
  /** Literal value shown to agents (number, string, or JSON). */
  value: unknown;
};

export type HttpSourceConfig = {
  url: string;
  /** Dot path into the JSON body, e.g. `data.mau` or `metrics.0.value`. */
  path: string;
  /** Optional Authorization / custom headers (name → value). */
  headers?: Record<string, string>;
};

export type FactSourceConfig =
  | ManualSourceConfig
  | StaticSourceConfig
  | HttpSourceConfig;

export type SemanticMetric = {
  id: string;
  organizationId: string;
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
  value: unknown | null;
  valueText: string | null;
  asOf: string | null;
  hydratedAt: string | null;
  hydratedBy: string | null;
  provenance: Record<string, string>;
  lastError: string;
  nextRunAt: string | null;
  /** Set on connector-sourced facts: which connector/connection wrote it. */
  connectorKey: string | null;
  connectionId: string | null;
  /** Inclusive date range (YYYY-MM-DD) the value covers, when known. */
  periodStart: string | null;
  periodEnd: string | null;
  createdBy: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type SemanticMetricRun = {
  id: string;
  metricId: string;
  status: "ok" | "error";
  value: unknown | null;
  valueText: string | null;
  asOf: string | null;
  error: string;
  provenance: Record<string, string>;
  hydratedBy: string;
  createdAt: string;
};

export type FactWriteInput = {
  key: string;
  name: string;
  description?: string;
  unit?: string;
  tags?: string[];
  sourceKind: FactSourceKind;
  sourceConfig?: FactSourceConfig;
  scheduleCron?: string | null;
  scheduleTimezone?: string;
  enabled?: boolean;
  /** For manual sources: set/update the value when saving. */
  manualValue?: unknown;
  actorSub: string;
};

export type HydrateResult = {
  metric: SemanticMetric;
  run: SemanticMetricRun;
};
