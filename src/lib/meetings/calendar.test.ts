import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { googleCalendarUrl, meetingIcs, toCalendarStamp } from "@/lib/meetings/calendar";
import type { Meeting } from "@/lib/meetings/types";

const meeting: Meeting = {
  id: "mtg_test",
  organization_id: "org_1",
  work_item_id: "wit_1",
  process_id: "prc_1",
  title: "Spec check-in",
  reason: "Align on scope",
  topics: [
    { id: "mtp_1", title: "Scope", detail: "v1 boundaries" },
    { id: "mtp_2", title: "Go-ahead" },
  ],
  suggested_slots: [],
  scheduled_at: "2026-12-09T15:00:00.000Z",
  duration_minutes: 25,
  status: "confirmed",
  outcome: null,
  feedback: null,
  created_by: "user",
  created_at: "2026-12-08T00:00:00.000Z",
  updated_at: "2026-12-08T00:00:00.000Z",
};

describe("calendar helpers", () => {
  it("formats UTC stamps", () => {
    assert.equal(toCalendarStamp("2026-12-09T15:00:00.000Z"), "20261209T150000Z");
  });

  it("builds a Google Calendar template URL", () => {
    const url = googleCalendarUrl(meeting);
    assert.ok(url);
    const parsed = new URL(url!);
    assert.equal(parsed.hostname, "calendar.google.com");
    assert.equal(parsed.searchParams.get("action"), "TEMPLATE");
    assert.equal(parsed.searchParams.get("text"), "Spec check-in");
    assert.match(parsed.searchParams.get("dates") ?? "", /20261209T150000Z\/20261209T152500Z/);
    assert.match(parsed.searchParams.get("details") ?? "", /Scope/);
  });

  it("builds an ICS payload", () => {
    const ics = meetingIcs(meeting);
    assert.ok(ics);
    assert.match(ics!, /BEGIN:VEVENT/);
    assert.match(ics!, /SUMMARY:Spec check-in/);
    assert.match(ics!, /DTSTART:20261209T150000Z/);
  });

  it("returns null without a scheduled time", () => {
    assert.equal(googleCalendarUrl({ ...meeting, scheduled_at: null }), null);
    assert.equal(meetingIcs({ ...meeting, scheduled_at: null }), null);
  });
});
