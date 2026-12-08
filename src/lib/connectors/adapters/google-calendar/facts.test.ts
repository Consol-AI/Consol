import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CalendarEvent } from "@/lib/connectors/adapters/google-calendar/api";
import {
  buildCalendarFacts,
  formatUpcomingList,
  upcomingEvents,
} from "@/lib/connectors/adapters/google-calendar/facts";

const events: CalendarEvent[] = [
  {
    id: "1",
    status: "confirmed",
    summary: "A",
    start: { dateTime: "2026-12-01T10:00:00.000Z" },
    end: { dateTime: "2026-12-01T11:00:00.000Z" },
  },
  {
    id: "2",
    status: "cancelled",
    summary: "B",
    start: { dateTime: "2026-12-01T12:00:00.000Z" },
    end: { dateTime: "2026-12-01T13:00:00.000Z" },
  },
];

describe("google calendar facts", () => {
  it("drops cancelled events from upcoming lists", () => {
    assert.equal(upcomingEvents(events).length, 1);
    assert.match(formatUpcomingList(events), /A —/);
    assert.doesNotMatch(formatUpcomingList(events), /B —/);
  });

  it("builds aggregate facts for the window", () => {
    const facts = buildCalendarFacts({
      calendarId: "primary",
      calendarName: "Work",
      range: { start: "2026-11-09", end: "2026-12-06" },
      windowDays: 28,
      events,
    });
    const byKey = new Map(facts.map((f) => [f.key, f]));
    assert.equal(byKey.get("gcal_events_window")?.value, 1);
    assert.equal(byKey.get("gcal_busy_hours_window")?.value, 1);
    assert.equal(byKey.get("gcal_calendar")?.value, "Work");
  });
});
