/**
 * Build Google Calendar Facts from API responses. Pure: no I/O.
 * Aggregates only — never invent event counts or times.
 */
import {
  eventBusyHours,
  eventEndIso,
  eventStartIso,
  eventStartMs,
  type CalendarEvent,
} from "@/lib/connectors/adapters/google-calendar/api";
import type { ConnectorFactWrite, SyncRange } from "@/lib/connectors/types";
import type { FactTable } from "@/lib/facts/value-types";

export const TOP_N = 10;
const TITLE_MAX = 120;

export type CalendarSyncData = {
  calendarId: string;
  calendarName: string;
  range: SyncRange;
  windowDays: number;
  events: CalendarEvent[];
};

function label(title: string): string {
  const flat = title.replace(/\s+/g, " ").trim() || "(untitled)";
  return flat.length > TITLE_MAX ? `${flat.slice(0, TITLE_MAX - 1)}…` : flat;
}

function activeEvents(events: CalendarEvent[]): CalendarEvent[] {
  return events.filter((e) => (e.status ?? "").toLowerCase() !== "cancelled");
}

/** Next events by start time (already ordered from the API). */
export function upcomingEvents(events: CalendarEvent[], n = TOP_N): CalendarEvent[] {
  return activeEvents(events)
    .filter((e) => eventStartMs(e) != null)
    .slice(0, n);
}

export function formatUpcomingList(events: CalendarEvent[]): string {
  const top = upcomingEvents(events);
  if (!top.length) return "None in period";
  return top
    .map((e) => {
      const when = eventStartIso(e) || "?";
      return `${label(e.summary ?? "")} — ${when}`;
    })
    .join("; ");
}

export function upcomingTable(events: CalendarEvent[]): FactTable {
  const top = upcomingEvents(events);
  return {
    columns: [
      { key: "title", label: "Title", type: "identifier" },
      { key: "start", label: "Start", type: "text" },
      { key: "end", label: "End", type: "text" },
      { key: "status", label: "Status", type: "identifier" },
    ],
    rows: top.map((e) => ({
      title: label(e.summary ?? ""),
      start: eventStartIso(e) || null,
      end: eventEndIso(e) || null,
      status: (e.status ?? "confirmed").toLowerCase(),
    })),
    sortedBy: "start",
    complete: activeEvents(events).length <= TOP_N,
  };
}

export function buildCalendarFacts(data: CalendarSyncData): ConnectorFactWrite[] {
  const days = `${data.windowDays} days`;
  const period = { periodStart: data.range.start, periodEnd: data.range.end };
  const active = activeEvents(data.events);
  const busyHours = active.reduce((sum, e) => sum + eventBusyHours(e), 0);

  const facts: ConnectorFactWrite[] = [
    {
      key: "gcal_calendar",
      name: "Google Calendar",
      description: "The calendar Consol reads for scheduled events and busy time.",
      unit: "",
      valueType: "identifier",
      value: data.calendarName || data.calendarId,
      ...period,
    },
    {
      key: "gcal_events_window",
      name: `Events (last ${days})`,
      description:
        "Count of non-cancelled events on the selected calendar in the sync window (expanded recurring instances).",
      unit: "events",
      valueType: "count",
      value: active.length,
      ...period,
    },
    {
      key: "gcal_busy_hours_window",
      name: `Busy hours (last ${days})`,
      description:
        "Sum of event durations on the selected calendar in the sync window. All-day and multi-day blocks are included; each event is capped at 72 hours.",
      unit: "hours",
      valueType: "duration",
      value: Number(busyHours.toFixed(2)),
      valueOptions: { durationUnit: "hours" },
      ...period,
    },
    {
      key: "gcal_upcoming_events",
      name: `Upcoming events (last ${days})`,
      description: `Up to ${TOP_N} events in the window, ordered by start time.`,
      unit: "",
      valueType: "table",
      value: upcomingTable(data.events),
      valueText: formatUpcomingList(data.events),
      ...period,
    },
  ];

  return facts;
}
