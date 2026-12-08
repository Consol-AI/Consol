/**
 * Fact value types: what kind of data a fact holds (count, ratio, table, …),
 * independent of where it came from (`sourceKind`).
 *
 * This module owns the type list, per-type validation, display formatting and
 * the prompt text (`value_text`), so the list, detail page, history and agent
 * prompt can't drift apart. Pure and client-safe: no I/O, no server imports.
 */
import { formatFactValue } from "@/lib/facts/sources";

export const FACT_VALUE_TYPES = [
  "count",
  "number",
  "ratio",
  "percent",
  "currency",
  "duration",
  "rank",
  "identifier",
  "text",
  "boolean",
  "table",
  "json",
] as const;

export type FactValueType = (typeof FACT_VALUE_TYPES)[number];

/** Types a table column may use (no nested tables or JSON). */
export type FactScalarValueType = Exclude<FactValueType, "table" | "json">;

export type FactDirection = "higher_is_better" | "lower_is_better" | "neutral";

export type FactDurationUnit = "seconds" | "minutes" | "hours" | "days";

export type FactValueOptions = {
  /** Display decimals (0–6) for number, ratio (as %), percent, currency, rank. */
  decimals?: number;
  /** Hint text only (`number`); `rank` is always lower-is-better. */
  direction?: FactDirection;
  /** ISO 4217 code, required for `currency`. */
  currency?: string;
  /** Unit of a `duration` value; defaults to seconds. */
  durationUnit?: FactDurationUnit;
  /** Labels for `boolean`; default Yes / No. */
  trueLabel?: string;
  falseLabel?: string;
};

export type FactTableColumn = {
  key: string;
  label: string;
  type: FactScalarValueType;
};

export type FactTableCell = string | number | boolean | null;

export type FactTable = {
  columns: FactTableColumn[];
  rows: Record<string, FactTableCell>[];
  /** Column key the rows are ordered by. */
  sortedBy?: string;
  /** False when the provider capped the data (more rows may exist). */
  complete?: boolean;
};

export const TABLE_MAX_COLUMNS = 8;
export const TABLE_MAX_ROWS = 25;
export const IDENTIFIER_MAX = 500;
export const TEXT_MAX = 4000;
export const JSON_MAX_BYTES = 32 * 1024;
const OPTION_LABEL_MAX = 40;
const COLUMN_KEY_RE = /^[a-z][a-z0-9_]{0,31}$/;
const COLUMN_LABEL_MAX = 60;

const NUMERIC_TYPES = new Set<FactValueType>([
  "count",
  "number",
  "ratio",
  "percent",
  "currency",
  "duration",
  "rank",
]);

export const DURATION_UNITS: FactDurationUnit[] = ["seconds", "minutes", "hours", "days"];
export const FACT_DIRECTIONS: FactDirection[] = [
  "neutral",
  "higher_is_better",
  "lower_is_better",
];

export const FACT_VALUE_TYPE_OPTIONS: {
  type: FactValueType;
  label: string;
  description: string;
}[] = [
  { type: "count", label: "Count", description: "A whole number of things (≥ 0), e.g. clicks or users." },
  { type: "number", label: "Number", description: "Any other number, e.g. NPS or an MRR multiple." },
  { type: "ratio", label: "Ratio", description: "A fraction stored as 0–1 and shown as a percentage, e.g. CTR." },
  { type: "percent", label: "Percent", description: "A percentage already on a 0–100 scale." },
  { type: "currency", label: "Currency", description: "An amount of money in one ISO currency." },
  { type: "duration", label: "Duration", description: "A length of time." },
  { type: "rank", label: "Rank", description: "A position where 1 is best, e.g. average search position." },
  { type: "identifier", label: "Identifier", description: "A name, ID, domain or URL on one line." },
  { type: "text", label: "Text", description: "Free text." },
  { type: "boolean", label: "Yes / no", description: "A true or false flag." },
  { type: "table", label: "Table", description: "A ranked list or breakdown with typed columns." },
  { type: "json", label: "JSON", description: "Anything else, stored as JSON." },
];

export function isFactValueType(value: unknown): value is FactValueType {
  return typeof value === "string" && (FACT_VALUE_TYPES as readonly string[]).includes(value);
}

export function isNumericValueType(type: FactValueType): boolean {
  return NUMERIC_TYPES.has(type);
}

export function valueTypeLabel(type: FactValueType): string {
  return FACT_VALUE_TYPE_OPTIONS.find((o) => o.type === type)?.label ?? type;
}

/** Which list section a fact belongs to. */
export type FactSection = "summary" | "breakdown" | "detail";

export function factSectionFor(type: FactValueType): FactSection {
  if (type === "table") return "breakdown";
  if (isNumericValueType(type) || type === "boolean") return "summary";
  return "detail";
}

// ---------------------------------------------------------------------------
// Options

function record(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function present(value: unknown): boolean {
  return value !== undefined && value !== null && !(typeof value === "string" && value.trim() === "");
}

const DECIMAL_TYPES = new Set<FactValueType>(["number", "ratio", "percent", "currency", "rank"]);

export type OptionsResult =
  | { ok: true; options: FactValueOptions }
  | { ok: false; error: string };

/** Keep only the options that apply to `type`, validated. */
export function normalizeValueOptions(type: FactValueType, raw: unknown): OptionsResult {
  const input = record(raw);
  const options: FactValueOptions = {};

  if (DECIMAL_TYPES.has(type) && present(input.decimals)) {
    const decimals = Number(input.decimals);
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 6) {
      return { ok: false, error: "Decimals must be a whole number from 0 to 6." };
    }
    options.decimals = decimals;
  }

  if (type === "number" && present(input.direction)) {
    const direction = String(input.direction);
    if (!(FACT_DIRECTIONS as string[]).includes(direction)) {
      return { ok: false, error: "Unknown direction." };
    }
    if (direction !== "neutral") options.direction = direction as FactDirection;
  }

  if (type === "currency") {
    const code = String(input.currency ?? "").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(code)) {
      return { ok: false, error: "Currency facts need a 3-letter ISO currency code (e.g. USD, ZAR)." };
    }
    try {
      new Intl.NumberFormat("en-US", { style: "currency", currency: code });
    } catch {
      return { ok: false, error: `Unknown currency code "${code}".` };
    }
    options.currency = code;
  }

  if (type === "duration" && present(input.durationUnit)) {
    const unit = String(input.durationUnit);
    if (!(DURATION_UNITS as string[]).includes(unit)) {
      return { ok: false, error: "Duration unit must be seconds, minutes, hours or days." };
    }
    if (unit !== "seconds") options.durationUnit = unit as FactDurationUnit;
  }

  if (type === "boolean") {
    const t = String(input.trueLabel ?? "").trim().slice(0, OPTION_LABEL_MAX);
    const f = String(input.falseLabel ?? "").trim().slice(0, OPTION_LABEL_MAX);
    if (t) options.trueLabel = t;
    if (f) options.falseLabel = f;
  }

  return { ok: true, options };
}

/** Lenient read of stored options (DB rows): drop anything invalid. */
export function readValueOptions(type: FactValueType, raw: unknown): FactValueOptions {
  const result = normalizeValueOptions(type, raw);
  return result.ok ? result.options : {};
}

// ---------------------------------------------------------------------------
// Validation

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Check a value against its type. Returns a human-readable problem, or null
 * when the value is valid. `null`/`undefined` mean "no value" and are not
 * checked here.
 */
export function validateFactValue(type: FactValueType, value: unknown): string | null {
  switch (type) {
    case "count":
      return finite(value) && Number.isInteger(value) && value >= 0
        ? null
        : "Count must be a whole number of 0 or more";
    case "number":
    case "percent":
    case "currency":
      return finite(value) ? null : `${valueTypeLabel(type)} must be a finite number`;
    case "ratio":
      return finite(value) && value >= 0 && value <= 1
        ? null
        : "Ratio must be between 0 and 1";
    case "duration":
      return finite(value) && value >= 0 ? null : "Duration must be a number of 0 or more";
    case "rank":
      return finite(value) && value >= 1 ? null : "Rank must be a number of 1 or more (1 = top)";
    case "identifier": {
      if (typeof value !== "string" || !value.trim()) return "Identifier must be non-empty text";
      if (/[\r\n]/.test(value)) return "Identifier must be a single line";
      return value.length > IDENTIFIER_MAX
        ? `Identifier must be at most ${IDENTIFIER_MAX} characters`
        : null;
    }
    case "text":
      if (typeof value !== "string") return "Text must be a string";
      return value.length > TEXT_MAX ? `Text must be at most ${TEXT_MAX} characters` : null;
    case "boolean":
      return typeof value === "boolean" ? null : "Value must be true or false";
    case "table":
      return validateTable(value);
    case "json": {
      if (value === undefined) return "JSON value is missing";
      let size = 0;
      try {
        size = JSON.stringify(value)?.length ?? 0;
      } catch {
        return "Value is not serialisable as JSON";
      }
      return size > JSON_MAX_BYTES ? `JSON must be at most ${JSON_MAX_BYTES / 1024} KB` : null;
    }
  }
}

export function validateTable(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return "Table must be an object with columns and rows";
  }
  const table = value as Partial<FactTable>;
  if (!Array.isArray(table.columns) || !Array.isArray(table.rows)) {
    return "Table must have columns and rows arrays";
  }
  const { columns, rows } = table;
  if (columns.length < 1 || columns.length > TABLE_MAX_COLUMNS) {
    return `Table must have 1 to ${TABLE_MAX_COLUMNS} columns`;
  }
  const keys = new Set<string>();
  for (const column of columns) {
    const c = record(column);
    if (typeof c.key !== "string" || !COLUMN_KEY_RE.test(c.key)) {
      return "Table column keys must be lowercase letters, digits and underscores";
    }
    if (keys.has(c.key)) return `Table column "${c.key}" appears twice`;
    keys.add(c.key);
    if (typeof c.label !== "string" || !c.label.trim() || c.label.length > COLUMN_LABEL_MAX) {
      return `Table column "${c.key}" needs a label (≤ ${COLUMN_LABEL_MAX} characters)`;
    }
    if (!isFactValueType(c.type) || c.type === "table" || c.type === "json") {
      return `Table column "${c.key}" has an unsupported type`;
    }
  }
  if (columns[0]!.type !== "identifier" && columns[0]!.type !== "text") {
    return "The first table column must be an identifier or text label";
  }
  if (rows.length > TABLE_MAX_ROWS) return `Table must have at most ${TABLE_MAX_ROWS} rows`;
  for (const [index, row] of rows.entries()) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      return `Table row ${index + 1} must be an object`;
    }
    for (const column of columns) {
      const cell = (row as Record<string, unknown>)[column.key];
      if (cell === undefined || cell === null) continue;
      const problem = validateFactValue(column.type, cell);
      if (problem) return `Table row ${index + 1}, ${column.label}: ${problem}`;
    }
  }
  if (table.sortedBy !== undefined && !keys.has(table.sortedBy)) {
    return "Table sortedBy must name a column";
  }
  if (table.complete !== undefined && typeof table.complete !== "boolean") {
    return "Table complete must be true or false";
  }
  return null;
}

export function isFactTable(value: unknown): value is FactTable {
  return validateTable(value) === null;
}

/**
 * Best guess at a type for a value with no declared type (manual/static/http
 * rows written before types existed, or programmatic callers). Every inferred
 * type accepts the value it was inferred from.
 */
export function inferValueType(value: unknown, unit = ""): FactValueType {
  if (value === null || value === undefined) return unit.trim() ? "number" : "text";
  if (typeof value === "number") return Number.isFinite(value) ? "number" : "json";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "string") return value.length <= TEXT_MAX ? "text" : "json";
  return "json";
}

// ---------------------------------------------------------------------------
// Editor input

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string };

function parseNumber(raw: string): number | null {
  const cleaned = raw.replace(/[,\s_]/g, "");
  if (!cleaned || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse editor text by the selected type (no guessing from the text itself:
 * `42` for a text fact stays the string "42"). Empty input → `undefined`.
 */
export function parseTypedInput(type: FactValueType, raw: string): ParseResult {
  const text = raw.trim();
  if (!text) return { ok: true, value: undefined };
  let value: unknown;
  switch (type) {
    case "count":
    case "number":
    case "currency":
    case "duration":
    case "rank": {
      const n = parseNumber(text.replace(/^[^\d+\-.]+/, ""));
      if (n === null) return { ok: false, error: `${valueTypeLabel(type)} must be a number` };
      value = n;
      break;
    }
    case "percent": {
      const n = parseNumber(text.replace(/%$/, ""));
      if (n === null) return { ok: false, error: "Percent must be a number (e.g. 42.5)" };
      value = n;
      break;
    }
    case "ratio": {
      const isPercent = text.endsWith("%");
      const n = parseNumber(isPercent ? text.slice(0, -1) : text);
      if (n === null) return { ok: false, error: "Ratio must be a number (0.0043) or a percentage (0.43%)" };
      // Round away float noise from the % conversion (0.43 / 100).
      value = isPercent ? Number((n / 100).toPrecision(12)) : n;
      break;
    }
    case "identifier":
      value = text;
      break;
    case "text":
      value = raw.replace(/\r\n/g, "\n").trim();
      break;
    case "boolean": {
      const lower = text.toLowerCase();
      if (["true", "yes", "1", "on", "y"].includes(lower)) value = true;
      else if (["false", "no", "0", "off", "n"].includes(lower)) value = false;
      else return { ok: false, error: "Choose yes or no" };
      break;
    }
    case "table":
    case "json":
      try {
        value = JSON.parse(text) as unknown;
      } catch {
        return { ok: false, error: "Value is not valid JSON" };
      }
      break;
  }
  const problem = validateFactValue(type, value);
  return problem ? { ok: false, error: problem } : { ok: true, value };
}

/** Value → editor text (inverse of `parseTypedInput`, roughly). */
export function editorTextFor(type: FactValueType, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (type === "table" || type === "json") {
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return "";
    }
  }
  if (typeof value === "number") return rawNumber(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// Formatting

/** The exact number, without exponent notation or rounding. */
export function rawNumber(value: number): string {
  const text = String(value);
  if (!/e/i.test(text)) return text;
  return value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 20 });
}

function fixed(value: number, decimals: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function upTo(value: number, decimals: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: decimals });
}

function withUnit(text: string, unit: string): string {
  const u = unit.trim();
  return u && text ? `${text} ${u}` : text;
}

const SECONDS_PER: Record<FactDurationUnit, number> = {
  seconds: 1,
  minutes: 60,
  hours: 3600,
  days: 86400,
};

/** 134 → "2m 14s"; 90061 → "1d 1h"; 0.4 → "0.4s". */
export function humanDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) return String(seconds);
  if (seconds < 1) return `${upTo(seconds, 2)}s`;
  let rest = Math.round(seconds);
  const parts: string[] = [];
  for (const [label, size] of [
    ["d", 86400],
    ["h", 3600],
    ["m", 60],
    ["s", 1],
  ] as const) {
    const n = Math.floor(rest / size);
    rest -= n * size;
    if (n > 0 || (parts.length > 0 && parts.length < 2)) parts.push(`${n}${label}`);
    if (parts.length === 2) break;
  }
  // Drop a trailing zero part ("1h 0m" → "1h").
  if (parts.length === 2 && /^0/.test(parts[1]!)) parts.pop();
  return parts.join(" ") || "0s";
}

export function formatPercentOfRatio(value: number, decimals = 2): string {
  return `${fixed(value * 100, decimals)}%`;
}

/** URL → path (+query) for display; anything else unchanged. */
export function displayLabel(text: string): string {
  if (!/^https?:\/\//i.test(text)) return text;
  try {
    const url = new URL(text);
    const path = `${url.pathname}${url.search}`;
    return path === "/" ? url.host : path;
  } catch {
    return text;
  }
}

/**
 * Display text for the UI (list, detail, history). Values that don't match
 * their type (e.g. legacy rows) fall back to the untyped formatter.
 */
export function formatFactDisplay(
  type: FactValueType,
  value: unknown,
  unit = "",
  options: FactValueOptions = {},
): string {
  if (value === null || value === undefined) return "";
  if (validateFactValue(type, value)) {
    if (type === "table" && typeof value === "string") return legacyTableSummary(value);
    return formatFactValue(value, unit);
  }
  switch (type) {
    case "count":
      return withUnit(fixed(value as number, 0), unit);
    case "number":
      return withUnit(
        options.decimals !== undefined
          ? fixed(value as number, options.decimals)
          : upTo(value as number, 2),
        unit,
      );
    case "ratio":
      return formatPercentOfRatio(value as number, options.decimals ?? 2);
    case "percent":
      return `${options.decimals !== undefined ? fixed(value as number, options.decimals) : upTo(value as number, 2)}%`;
    case "currency":
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: options.currency || "USD",
        minimumFractionDigits: options.decimals ?? 2,
        maximumFractionDigits: options.decimals ?? 2,
      }).format(value as number);
    case "duration":
      return humanDuration((value as number) * SECONDS_PER[options.durationUnit ?? "seconds"]);
    case "rank":
      return fixed(value as number, options.decimals ?? 1);
    case "identifier":
    case "text":
      return (value as string).trim();
    case "boolean":
      return value ? options.trueLabel || "Yes" : options.falseLabel || "No";
    case "table":
      return tableSummary(value as FactTable);
    case "json":
      return jsonSummary(value);
  }
}

/** One table cell for display ("—" when missing). */
export function formatTableCell(type: FactScalarValueType, value: FactTableCell | undefined): string {
  if (value === null || value === undefined) return "—";
  return formatFactDisplay(type, value);
}

export function jsonSummary(value: unknown): string {
  if (Array.isArray(value)) return `JSON · ${value.length} item${value.length === 1 ? "" : "s"}`;
  if (value && typeof value === "object") {
    const n = Object.keys(value).length;
    return `JSON · ${n} key${n === 1 ? "" : "s"}`;
  }
  return formatFactValue(value);
}

function firstNumericColumn(table: FactTable): FactTableColumn | undefined {
  const sorted = table.columns.find((c) => c.key === table.sortedBy && c !== table.columns[0]);
  return sorted ?? table.columns.slice(1).find((c) => isNumericValueType(c.type));
}

/** "10 rows · Top: /guides/best-bars · 18 clicks" */
export function tableSummary(table: FactTable): string {
  const n = table.rows.length;
  if (n === 0) return "None in period";
  const label = table.columns[0]!;
  const top = table.rows[0]!;
  const parts = [`${n} row${n === 1 ? "" : "s"}`];
  const topLabel = top[label.key];
  if (topLabel !== null && topLabel !== undefined) {
    parts.push(`Top: ${displayLabel(String(topLabel))}`);
  }
  const metric = firstNumericColumn(table);
  if (metric) {
    const cell = top[metric.key];
    if (cell !== null && cell !== undefined) {
      parts.push(`${formatTableCell(metric.type, cell)} ${metric.label.toLowerCase()}`);
    }
  }
  return parts.join(" · ");
}

/** Breakdown facts written before tables existed: "a — …; b — …" strings. */
export function legacyTableSegments(text: string): string[] {
  return text
    .split("; ")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function legacyTableSummary(text: string): string {
  const segments = legacyTableSegments(text);
  if (segments.length === 0 || text.trim() === "None in period") return "None in period";
  const top = segments[0]!;
  const max = 90;
  const clipped = top.length > max ? `${top.slice(0, max - 1)}…` : top;
  return `${segments.length} row${segments.length === 1 ? "" : "s"} · Top: ${clipped}`;
}

/** Generic "; "-joined line for a table (adapters may pass their own). */
export function tableToText(table: FactTable): string {
  if (table.rows.length === 0) return "None in period";
  const [label, ...rest] = table.columns;
  return table.rows
    .map((row) => {
      const cells = rest
        .filter((c) => row[c.key] !== null && row[c.key] !== undefined)
        .map((c) => `${c.label} ${typedPromptCell(c.type, row[c.key]!)}`);
      const name = String(row[label!.key] ?? "");
      return cells.length ? `${name} — ${cells.join(", ")}` : name;
    })
    .join("; ");
}

function typedPromptCell(type: FactScalarValueType, value: FactTableCell): string {
  if (typeof value === "number" && (type === "ratio" || type === "rank")) return rawNumber(value);
  return formatTableCell(type, value);
}

/**
 * The `value_text` stored with each value: what agents read in the prompt
 * and what history falls back to. Exact figures come first so the prompt's
 * "do not round" instruction still holds.
 */
export function typedValueText(
  type: FactValueType,
  value: unknown,
  unit = "",
  options: FactValueOptions = {},
): string {
  if (value === null || value === undefined) return "";
  if (validateFactValue(type, value)) return formatFactValue(value, unit);
  switch (type) {
    case "ratio":
      return `${rawNumber(value as number)} (${formatPercentOfRatio(value as number, options.decimals ?? 2)})`;
    case "rank":
      return `${rawNumber(value as number)} (1 = top; lower is better)`;
    case "duration": {
      const durationUnit = options.durationUnit ?? "seconds";
      return `${rawNumber(value as number)} ${durationUnit} (${formatFactDisplay(type, value, "", options)})`;
    }
    case "percent":
      return `${rawNumber(value as number)}%`;
    case "currency":
      return `${rawNumber(value as number)} ${options.currency ?? ""}`.trim();
    case "table":
      return tableToText(value as FactTable);
    default:
      return formatFactValue(value, unit);
  }
}

/** Extra "Type:" line for the prompt, only where the number needs context. */
export function promptTypeLine(type: FactValueType, options: FactValueOptions = {}): string {
  switch (type) {
    case "ratio":
      return "ratio (0–1)";
    case "percent":
      return "percent (0–100)";
    case "rank":
      return "rank (1 = top; lower is better)";
    case "currency":
      return `currency (${options.currency ?? "unknown"})`;
    case "duration":
      return `duration (${options.durationUnit ?? "seconds"})`;
    default:
      return "";
  }
}

/** Short hint under a value, e.g. "lower is better". */
export function valueTypeHint(type: FactValueType, options: FactValueOptions = {}): string {
  if (type === "rank") return "1 = top · lower is better";
  if (type === "number" && options.direction === "higher_is_better") return "higher is better";
  if (type === "number" && options.direction === "lower_is_better") return "lower is better";
  if (type === "ratio") return "share of total";
  return "";
}

/** Types whose raw, "as reported" figure is shown under the formatted one. */
export function showsRawValue(type: FactValueType): boolean {
  return type === "ratio" || type === "rank" || type === "number";
}
