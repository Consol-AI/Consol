/**
 * Thin Google Calendar API v3 client. No DB access — tokens come from ConnectorContext.
 */
import {
  ConnectorError,
  connectorErrorFromResponse,
} from "@/lib/connectors/errors";
import type { ConnectorContext } from "@/lib/connectors/types";

const API = "https://www.googleapis.com/calendar/v3";

/** The slice of the adapter context these helpers need. */
export type CalendarClient = Pick<ConnectorContext, "getAccessToken" | "fetch">;

export type CalendarListEntry = {
  id: string;
  summary: string;
  primary?: boolean;
  accessRole?: string;
  timeZone?: string;
};

export type CalendarEvent = {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  start?: { dateTime?: string; date?: string; timeZone?: string };
  end?: { dateTime?: string; date?: string; timeZone?: string };
  htmlLink?: string;
};

export const NO_CALENDAR_ACCESS =
  "That calendar is not available on this Google account. Pick another calendar.";

async function getJson<T>(
  ctx: CalendarClient,
  path: string,
): Promise<T> {
  const token = await ctx.getAccessToken();
  const response = await ctx.fetch(`${API}${path}`, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    throw connectorErrorFromResponse(response, `GET ${path.split("?")[0]}`);
  }
  return (await response.json()) as T;
}

/** Calendars the connected account can read. */
export async function listCalendars(
  ctx: CalendarClient,
): Promise<CalendarListEntry[]> {
  const body = await getJson<{ items?: CalendarListEntry[] }>(
    ctx,
    "/users/me/calendarList?minAccessRole=reader&maxResults=250",
  );
  return (body.items ?? []).filter((c) => typeof c.id === "string" && c.id.trim());
}

export function readableCalendars(
  calendars: CalendarListEntry[],
): CalendarListEntry[] {
  return calendars.filter((c) => {
    const role = (c.accessRole ?? "").toLowerCase();
    return role === "owner" || role === "writer" || role === "reader";
  });
}

/** Events in [timeMin, timeMax), expanded recurring instances. */
export async function listEvents(
  ctx: CalendarClient,
  calendarId: string,
  input: { timeMin: string; timeMax: string; maxResults?: number },
): Promise<CalendarEvent[]> {
  const id = encodeURIComponent(calendarId);
  const params = new URLSearchParams({
    timeMin: input.timeMin,
    timeMax: input.timeMax,
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: String(Math.min(2500, Math.max(1, input.maxResults ?? 250))),
  });
  const body = await getJson<{ items?: CalendarEvent[] }>(
    ctx,
    `/calendars/${id}/events?${params.toString()}`,
  );
  return body.items ?? [];
}

export function isCalendarId(value: string): boolean {
  return value.trim().length > 0 && !value.includes("://");
}

/** Inclusive start of a calendar day in UTC as RFC3339. */
export function dayStartUtc(ymd: string): string {
  return `${ymd}T00:00:00.000Z`;
}

/** Exclusive end: midnight after periodEnd. */
export function dayEndExclusiveUtc(ymd: string): string {
  const t = Date.parse(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(t)) {
    throw new ConnectorError("permanent", { detail: `Bad date ${ymd}` });
  }
  return new Date(t + 24 * 60 * 60 * 1000).toISOString();
}

/** Event duration in hours (all-day counts as 8h busy for aggregates). */
export function eventBusyHours(event: CalendarEvent): number {
  if ((event.status ?? "").toLowerCase() === "cancelled") return 0;
  const start = eventStartMs(event);
  const end = eventEndMs(event);
  if (start == null || end == null || end <= start) return 0;
  const hours = (end - start) / (60 * 60 * 1000);
  // Cap pathological / multi-day blocks so one event can't dominate Facts.
  return Math.min(72, hours);
}

export function eventStartMs(event: CalendarEvent): number | null {
  const raw = event.start?.dateTime || event.start?.date;
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return Date.parse(`${raw}T00:00:00.000Z`);
  }
  const t = Date.parse(raw);
  return Number.isNaN(t) ? null : t;
}

export function eventEndMs(event: CalendarEvent): number | null {
  const raw = event.end?.dateTime || event.end?.date;
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return Date.parse(`${raw}T00:00:00.000Z`);
  }
  const t = Date.parse(raw);
  return Number.isNaN(t) ? null : t;
}

export function eventStartIso(event: CalendarEvent): string {
  return event.start?.dateTime || event.start?.date || "";
}

export function eventEndIso(event: CalendarEvent): string {
  return event.end?.dateTime || event.end?.date || "";
}
