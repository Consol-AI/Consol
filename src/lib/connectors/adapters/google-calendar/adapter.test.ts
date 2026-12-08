/**
 * Google Calendar adapter against a scripted fake fetch (never the real API).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CALENDAR_EVENTS_SCOPE,
  CALENDAR_READONLY_SCOPE,
  CHOOSE_CALENDAR,
  googleCalendarConnector,
} from "@/lib/connectors/adapters/google-calendar/adapter";
import { NO_CALENDAR_ACCESS } from "@/lib/connectors/adapters/google-calendar/api";
import { ConnectorError } from "@/lib/connectors/errors";
import { validateConnectorFacts } from "@/lib/connectors/facts";
import { defineConnector } from "@/lib/connectors/registry";
import { fakeContext, fakeFetch, type FakeRoute } from "@/lib/connectors/testing";
import type { ConnectorFactWrite, OAuth2AuthSpec } from "@/lib/connectors/types";
import type { FactTable } from "@/lib/facts/value-types";

const CALENDAR_ID = "primary";
const RANGE = { start: "2026-11-09", end: "2026-12-06" };
const signal = new AbortController().signal;

const CALENDAR_LIST: FakeRoute = {
  match: "/users/me/calendarList",
  json: {
    items: [
      {
        id: "primary",
        summary: "Work",
        primary: true,
        accessRole: "owner",
      },
      {
        id: "team@example.com",
        summary: "Team",
        accessRole: "reader",
      },
    ],
  },
};

const EVENTS: FakeRoute = {
  match: "/calendars/primary/events",
  json: {
    items: [
      {
        id: "e1",
        status: "confirmed",
        summary: "Standup",
        start: { dateTime: "2026-12-01T15:00:00.000Z" },
        end: { dateTime: "2026-12-01T15:30:00.000Z" },
      },
      {
        id: "e2",
        status: "confirmed",
        summary: "Planning",
        start: { dateTime: "2026-12-02T16:00:00.000Z" },
        end: { dateTime: "2026-12-02T17:00:00.000Z" },
      },
      {
        id: "e3",
        status: "cancelled",
        summary: "Cancelled",
        start: { dateTime: "2026-12-03T10:00:00.000Z" },
        end: { dateTime: "2026-12-03T11:00:00.000Z" },
      },
    ],
  },
};

function byKey(facts: ConnectorFactWrite[]) {
  return new Map(facts.map((f) => [f.key, f]));
}

describe("google calendar connector", () => {
  it("registers with defineConnector and declares read + optional write scopes", () => {
    assert.equal(defineConnector(googleCalendarConnector).key, "google-calendar");
    const auth = googleCalendarConnector.auth as OAuth2AuthSpec;
    assert.deepEqual(auth.scopes.read, [CALENDAR_READONLY_SCOPE]);
    assert.deepEqual(auth.scopes.write, [CALENDAR_EVENTS_SCOPE]);
  });

  it("test() passes and maps 401 to auth", async () => {
    const ok = await googleCalendarConnector.test(
      fakeContext({ fetch: fakeFetch([CALENDAR_LIST]) }),
    );
    assert.equal(ok.ok, true);

    const bad = await googleCalendarConnector.test(
      fakeContext({
        fetch: fakeFetch([{ match: "/users/me/calendarList", status: 401 }]),
      }),
    );
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.error.code, "auth");
  });

  it("settings validate the chosen calendar against the live list", async () => {
    const ctx = fakeContext({
      fetch: fakeFetch([CALENDAR_LIST]),
      config: {},
    });
    const fields = await googleCalendarConnector.settings!.describe(ctx);
    assert.equal(fields[0]?.name, "calendarId");
    assert.ok(fields[0]?.options?.some((o) => o.value === "primary"));

    await assert.rejects(
      () =>
        googleCalendarConnector.settings!.validate(ctx, {
          calendarId: "missing@example.com",
          windowDays: "28",
        }),
      (e: unknown) =>
        e instanceof ConnectorError &&
        e.code === "config" &&
        e.safeMessage === NO_CALENDAR_ACCESS,
    );

    const saved = await googleCalendarConnector.settings!.validate(ctx, {
      calendarId: "primary",
      windowDays: "28",
    });
    assert.deepEqual(saved, {
      calendarId: "primary",
      calendarName: "Work",
      windowDays: 28,
    });
  });

  it("sync() returns valid gcal_ facts and skips cancelled events", async () => {
    const fetch = fakeFetch([CALENDAR_LIST, EVENTS]);
    const result = await googleCalendarConnector.sync(
      fakeContext({
        fetch,
        config: { calendarId: "primary", windowDays: 28 },
      }),
      { range: RANGE, signal },
    );

    assert.deepEqual(validateConnectorFacts(googleCalendarConnector, result.facts), []);
    const facts = byKey(result.facts);
    assert.equal(facts.get("gcal_calendar")?.value, "Work");
    assert.equal(facts.get("gcal_events_window")?.value, 2);
    assert.equal(facts.get("gcal_busy_hours_window")?.value, 1.5);

    const table = facts.get("gcal_upcoming_events")?.value as FactTable;
    assert.equal(table.rows.length, 2);
    assert.equal(table.rows[0]?.title, "Standup");

    assert.ok(fetch.calls.every((c) => (c.init?.method ?? "GET") === "GET"));
  });

  it("sync() requires a calendar", async () => {
    await assert.rejects(
      () =>
        googleCalendarConnector.sync(fakeContext({ fetch: fakeFetch([CALENDAR_LIST]) }), {
          range: RANGE,
          signal,
        }),
      (e: unknown) =>
        e instanceof ConnectorError &&
        e.code === "config" &&
        e.safeMessage === CHOOSE_CALENDAR,
    );
  });
});
