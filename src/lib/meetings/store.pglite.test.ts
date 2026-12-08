/**
 * Meeting proposals against real SQL on in-memory PGlite.
 * Skipped when DATABASE_URL is set so it never touches a real DB.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

describe("meetings store (PGlite)", { skip }, () => {
  before(async () => {
    const db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("creates a meeting from a proposal fence and confirms a slot", async () => {
    const { sql } = await import("@/lib/db");
    const { createId } = await import("@/lib/id");
    const {
      ensureMeetingForWorkItem,
      confirmMeetingSlot,
      startMeetingNow,
      completeMeeting,
    } = await import("@/lib/meetings/store");

    const orgId = createId("org");
    const processId = createId("prc");
    const stageId = createId("stg");
    const itemId = createId("wit");

    await sql(
      `insert into organizations (id, name, slug, created_by) values ($1, $2, $3, $4)`,
      [orgId, "Meet Org", `meet-${orgId.slice(-8)}`, "test"],
    );
    await sql(
      `insert into processes (id, organization_id, name, domain, template_key, created_by)
       values ($1, $2, 'AI meeting', 'product', 'ai-meeting', $3)`,
      [processId, orgId, "test"],
    );
    await sql(
      `insert into stages (id, process_id, stage_key, name, stage_type, position, config)
       values ($1, $2, 'meet', 'Discuss', 'human', 1, '{"kind":"meeting"}'::jsonb)`,
      [stageId, processId],
    );
    await sql(
      `insert into work_items (id, process_id, stage_id, title, body, status, created_by)
       values ($1, $2, $3, 'Ship check-in', 'Goal: align', 'open', $4)`,
      [itemId, processId, stageId, "test"],
    );

    const meeting = await ensureMeetingForWorkItem({
      organizationId: orgId,
      workItemId: itemId,
      processId,
      createdBy: "test",
      workItemTitle: "Ship check-in",
      agentContent: `Let's sync.

\`\`\`meeting-proposal
{
  "title": "Ship check-in",
  "reason": "Need a go-ahead on scope",
  "durationMinutes": 20,
  "topics": [{ "title": "Scope" }, { "title": "Risks", "detail": "Launch blockers" }],
  "suggestedSlots": [
    { "start": "2026-12-09T15:00:00.000Z", "end": "2026-12-09T15:20:00.000Z", "label": "Tue 3pm" }
  ]
}
\`\`\``,
    });

    assert.equal(meeting.title, "Ship check-in");
    assert.equal(meeting.status, "proposed");
    assert.equal(meeting.topics.length, 2);
    assert.equal(meeting.suggested_slots.length, 1);

    const again = await ensureMeetingForWorkItem({
      organizationId: orgId,
      workItemId: itemId,
      processId,
      createdBy: "test",
      workItemTitle: "Ship check-in",
    });
    assert.equal(again.id, meeting.id);

    const confirmed = await confirmMeetingSlot({
      meetingId: meeting.id,
      slotStart: meeting.suggested_slots[0]!.start,
      actorSub: "test",
    });
    assert.equal(confirmed.status, "confirmed");
    assert.ok(confirmed.scheduled_at);

    const active = await startMeetingNow({
      meetingId: meeting.id,
      actorSub: "test",
    });
    assert.equal(active.status, "active");

    const done = await completeMeeting({
      meetingId: meeting.id,
      outcome: "approve",
    });
    assert.equal(done.status, "completed");
    assert.equal(done.outcome, "approve");
  });
});
