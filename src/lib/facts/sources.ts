/**
 * Pure helpers for fact source kinds: config validation and value extraction.
 * Network I/O lives in hydrate.ts.
 */
import type {
  FactSourceConfig,
  FactSourceKind,
  HttpSourceConfig,
  StaticSourceConfig,
} from "@/lib/facts/types";

export const FACT_SOURCE_KINDS: FactSourceKind[] = [
  "manual",
  "static",
  "http",
  "connector",
];

/** Kinds a person can pick in the facts editor (connector facts are synced). */
export const EDITABLE_FACT_SOURCE_KINDS: FactSourceKind[] = [
  "manual",
  "static",
  "http",
];

export function isFactSourceKind(value: unknown): value is FactSourceKind {
  return (
    typeof value === "string" &&
    (FACT_SOURCE_KINDS as string[]).includes(value)
  );
}

export function isEditableFactSourceKind(value: unknown): value is FactSourceKind {
  return (
    typeof value === "string" &&
    (EDITABLE_FACT_SOURCE_KINDS as string[]).includes(value)
  );
}

export type ConfigResult<C> =
  | { ok: true; config: C }
  | { ok: false; error: string };

function record(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function str(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** Format a hydrated value for prompts and the UI. */
export function formatFactValue(value: unknown, unit = ""): string {
  if (value === null || value === undefined) return "";
  let text: string;
  if (typeof value === "number") {
    text = Number.isFinite(value)
      ? value.toLocaleString("en-US", { maximumFractionDigits: 6 })
      : String(value);
  } else if (typeof value === "boolean") {
    text = value ? "true" : "false";
  } else if (typeof value === "string") {
    text = value.trim();
  } else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  }
  const u = unit.trim();
  return u && text ? `${text} ${u}` : text;
}

/**
 * Resolve a dotted path (`data.metrics.0.value`) against JSON.
 * Empty path returns the whole document.
 */
export function readJsonPath(root: unknown, path: string): unknown {
  const parts = path
    .trim()
    .replace(/^\$\.?/, "")
    .split(".")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return root;
  let cur: unknown = root;
  for (const part of parts) {
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const index = Number(part);
      if (!Number.isInteger(index) || index < 0 || index >= cur.length) {
        return undefined;
      }
      cur = cur[index];
      continue;
    }
    if (typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function normalizeManualConfig(
  raw: unknown,
): ConfigResult<Record<string, never>> {
  void raw;
  return { ok: true, config: {} };
}

export function normalizeStaticConfig(raw: unknown): ConfigResult<StaticSourceConfig> {
  const value = record(raw);
  if (!("value" in value)) {
    return { ok: false, error: "Static sources need a value" };
  }
  return { ok: true, config: { value: value.value } };
}

const MAX_URL = 2000;
const MAX_PATH = 200;
const MAX_HEADER_NAME = 64;
const MAX_HEADER_VALUE = 500;
const MAX_HEADERS = 8;

export function normalizeHttpConfig(raw: unknown): ConfigResult<HttpSourceConfig> {
  const value = record(raw);
  const url = str(value.url, MAX_URL);
  const path = str(value.path, MAX_PATH);
  if (!url) return { ok: false, error: "Enter a URL to fetch" };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, error: "URL is not valid" };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Only http and https URLs are allowed" };
  }
  const headersRaw = record(value.headers);
  const headers: Record<string, string> = {};
  for (const [name, entry] of Object.entries(headersRaw)) {
    if (Object.keys(headers).length >= MAX_HEADERS) {
      return { ok: false, error: `At most ${MAX_HEADERS} headers` };
    }
    const key = name.trim().slice(0, MAX_HEADER_NAME);
    const val = str(entry, MAX_HEADER_VALUE);
    if (!key || !val) continue;
    if (!/^[A-Za-z0-9-]+$/.test(key)) {
      return { ok: false, error: `Invalid header name "${key}"` };
    }
    headers[key] = val;
  }
  return {
    ok: true,
    config: {
      url: parsed.toString(),
      path,
      ...(Object.keys(headers).length ? { headers } : {}),
    },
  };
}

export function normalizeSourceConfig(
  kind: FactSourceKind,
  raw: unknown,
): ConfigResult<FactSourceConfig> {
  switch (kind) {
    case "manual":
      return normalizeManualConfig(raw);
    case "static":
      return normalizeStaticConfig(raw);
    case "http":
      return normalizeHttpConfig(raw);
    case "connector":
      return {
        ok: false,
        error: "Connector facts are written by their connector's sync.",
      };
  }
}

export const FACT_SOURCE_OPTIONS: {
  kind: FactSourceKind;
  label: string;
  description: string;
}[] = [
  {
    kind: "manual",
    label: "Manual",
    description: "You set the value in Consol; refresh updates nothing automatically.",
  },
  {
    kind: "static",
    label: "Static value",
    description: "A fixed constant re-applied on every hydrate.",
  },
  {
    kind: "http",
    label: "HTTP JSON",
    description: "GET a URL and read a JSON path on a schedule or on demand.",
  },
];
