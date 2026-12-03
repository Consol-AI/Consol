import { Cron } from "croner";
import { isValidTimezone } from "@/lib/flows/trigger-kinds";

/** Scheduled fact hydrates can run at most every 5 minutes. */
export const MIN_FACT_SCHEDULE_INTERVAL_MS = 5 * 60_000;

export type FactSchedule = {
  cron: string;
  timezone: string;
};

export type ScheduleResult =
  | { ok: true; schedule: FactSchedule; nextRunAt: Date | null }
  | { ok: false; error: string };

function cronFor(schedule: FactSchedule): Cron {
  return new Cron(schedule.cron, { timezone: schedule.timezone, paused: true });
}

export function normalizeFactSchedule(
  cronRaw: string | null | undefined,
  timezoneRaw: string | null | undefined,
  after = new Date(),
): ScheduleResult {
  const cron = (cronRaw ?? "").trim().replace(/\s+/g, " ");
  if (!cron) {
    return {
      ok: true,
      schedule: { cron: "", timezone: (timezoneRaw ?? "UTC").trim() || "UTC" },
      nextRunAt: null,
    };
  }
  const timezone = (timezoneRaw ?? "UTC").trim() || "UTC";
  if (cron.split(" ").length !== 5) {
    return {
      ok: false,
      error:
        "Use a 5-field cron expression: minute hour day-of-month month day-of-week",
    };
  }
  if (!isValidTimezone(timezone)) {
    return { ok: false, error: `Unknown timezone "${timezone}"` };
  }
  let runs: Date[];
  try {
    runs = cronFor({ cron, timezone }).nextRuns(6, after);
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
    if (runs[i]!.getTime() - runs[i - 1]!.getTime() < MIN_FACT_SCHEDULE_INTERVAL_MS) {
      return { ok: false, error: "Schedules can run at most every 5 minutes" };
    }
  }
  return {
    ok: true,
    schedule: { cron, timezone },
    nextRunAt: runs[0] ?? null,
  };
}

export function nextFactRun(
  schedule: FactSchedule,
  after: Date,
): Date | null {
  if (!schedule.cron) return null;
  try {
    return cronFor(schedule).nextRun(after);
  } catch {
    return null;
  }
}
