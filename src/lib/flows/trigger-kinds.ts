import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Cron } from "croner";

/**
 * Pure trigger helpers (no database): config validation per kind, cron
 * scheduling, input templates and API tokens. `triggers.ts` does the I/O.
 *
 * Kinds are a small registry so connector events (GitHub, Linear, Slack) can
 * be added later with their own config and input mapping.
 */

export type TriggerKind = "api" | "schedule";

export type ScheduleInputTemplate = {
  title: string;
  brief: string;
  repo: string;
};

export type ScheduleConfig = {
  cron: string;
  timezone: string;
  inputs: ScheduleInputTemplate;
};

export type ApiConfig = Record<string, never>;

export type TriggerConfig = ScheduleConfig | ApiConfig;

export type ConfigResult<C> = { ok: true; config: C } | { ok: false; error: string };

type TriggerKindSpec = {
  kind: TriggerKind;
  label: string;
  description: string;
  normalizeConfig: (raw: unknown) => ConfigResult<TriggerConfig>;
};

/** Schedules can't fire more often than this (each run starts agent work). */
export const MIN_SCHEDULE_INTERVAL_MS = 5 * 60_000;
/** Started items per trigger per rolling hour, for API and schedule alike. */
export const TRIGGER_RATE_LIMIT_PER_HOUR = 60;

function record(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function str(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function isValidTimezone(timezone: string): boolean {
  if (!timezone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function cronFor(config: Pick<ScheduleConfig, "cron" | "timezone">): Cron {
  return new Cron(config.cron, { timezone: config.timezone, paused: true });
}

export function normalizeScheduleConfig(raw: unknown): ConfigResult<ScheduleConfig> {
  const value = record(raw);
  const cron = str(value.cron, 120).replace(/\s+/g, " ");
  const timezone = str(value.timezone, 64) || "UTC";
  if (!cron) return { ok: false, error: "Enter a cron expression" };
  if (cron.split(" ").length !== 5) {
    return {
      ok: false,
      error: "Use a 5-field cron expression: minute hour day-of-month month day-of-week",
    };
  }
  if (!isValidTimezone(timezone)) {
    return { ok: false, error: `Unknown timezone "${timezone}"` };
  }
  let runs: Date[];
  try {
    runs = cronFor({ cron, timezone }).nextRuns(6, new Date());
  } catch (error) {
    return {
      ok: false,
      error: `Invalid cron expression: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  if (runs.length === 0) {
    return { ok: false, error: "That schedule never runs" };
  }
  for (let i = 1; i < runs.length; i += 1) {
    if (runs[i]!.getTime() - runs[i - 1]!.getTime() < MIN_SCHEDULE_INTERVAL_MS) {
      return { ok: false, error: "Schedules can run at most every 5 minutes" };
    }
  }
  const inputs = record(value.inputs);
  const template: ScheduleInputTemplate = {
    title: str(inputs.title, 200),
    brief: str(inputs.brief, 8000),
    repo: str(inputs.repo, 200),
  };
  if (!template.title) return { ok: false, error: "Enter a title for scheduled work items" };
  return { ok: true, config: { cron, timezone, inputs: template } };
}

/** The first occurrence strictly after `after`, or null if none. */
export function nextScheduleRun(
  config: Pick<ScheduleConfig, "cron" | "timezone">,
  after: Date,
): Date | null {
  try {
    return cronFor(config).nextRun(after);
  } catch {
    return null;
  }
}

function zonedParts(at: Date, timezone: string): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

/** Fill `{{date}}` / `{{datetime}}` in the trigger's fixed inputs. */
export function renderScheduleInputs(
  config: ScheduleConfig,
  at: Date,
): Record<string, string> {
  const p = zonedParts(at, config.timezone);
  const date = `${p.year}-${p.month}-${p.day}`;
  const datetime = `${date} ${p.hour}:${p.minute} ${config.timezone}`;
  const fill = (text: string) =>
    text.replace(/\{\{\s*datetime\s*\}\}/g, datetime).replace(/\{\{\s*date\s*\}\}/g, date);
  const inputs: Record<string, string> = { title: fill(config.inputs.title) };
  if (config.inputs.brief) inputs.brief = fill(config.inputs.brief);
  if (config.inputs.repo) inputs.repo = config.inputs.repo;
  return inputs;
}

export const TRIGGER_KINDS: Record<TriggerKind, TriggerKindSpec> = {
  api: {
    kind: "api",
    label: "API",
    description: "Start the flow with an authenticated HTTP request.",
    normalizeConfig: () => ({ ok: true, config: {} }),
  },
  schedule: {
    kind: "schedule",
    label: "Schedule",
    description: "Start the flow on a cron schedule with fixed inputs.",
    normalizeConfig: normalizeScheduleConfig,
  },
};

export function isTriggerKind(value: unknown): value is TriggerKind {
  return typeof value === "string" && value in TRIGGER_KINDS;
}

/* ------------------------------------------------------------------ */
/* API tokens                                                          */
/* ------------------------------------------------------------------ */

const TOKEN_PREFIX = "ctr_";

/** A new bearer token. Only its hash is stored; the token is shown once. */
export function generateTriggerToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function hashTriggerToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Constant-time comparison of a presented token against a stored hash. */
export function triggerTokenMatches(token: string, storedHash: string | null): boolean {
  if (!token || !storedHash) return false;
  const presented = Buffer.from(hashTriggerToken(token), "hex");
  const stored = Buffer.from(storedHash, "hex");
  return presented.length === stored.length && timingSafeEqual(presented, stored);
}

/** The token from `Authorization: Bearer <token>`, or "". */
export function bearerToken(header: string | null): string {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  return match ? match[1]! : "";
}

/** Body keys of `{ inputs: {...} }` as strings; anything else is ignored. */
export function inputsFromBody(body: unknown): Record<string, string> {
  const inputs = record(record(body).inputs);
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(inputs)) {
    if (typeof value === "string") out[key] = value;
    else if (typeof value === "number" || typeof value === "boolean") out[key] = String(value);
  }
  return out;
}

/** Idempotency-Key header → event external id (bounded, printable). */
export function idempotencyExternalId(header: string | null): string | null {
  const key = (header ?? "").trim();
  if (!key) return null;
  return `idem:${key.slice(0, 200)}`;
}
