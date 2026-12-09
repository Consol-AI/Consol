/**
 * startAiMeetingNow against in-memory PGlite.
 * Skipped when DATABASE_URL is set so it never touches a real DB.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

describe("startAiMeetingNow (PGlite)", { skip }, () => {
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

  it("opens the discuss stage with an active meeting", async () => {
    const { sql } = await import("@/lib/db");
    const { createId } = await import("@/lib/id");
    const { startAiMeetingNow } = await import("@/lib/meetings/start");
    const { getOpenMeetingForWorkItem } = await import("@/lib/meetings/store");

    const orgId = createId("org");
    await sql(
      `insert into organizations (id, name, slug, created_by) values ($1, $2, $3, $4)`,
      [orgId, "Start Meet Org", `start-meet-${orgId.slice(-8)}`, "test"],
    );

    const { item, meeting } = await startAiMeetingNow({
      organizationId: orgId,
      actorSub: "user-1",
      title: "Launch check-in",
      goal: "Agree scope for v1",
      topicsText: "Scope\nRisks: blockers\nNext steps",
    });

    assert.equal(item.title, "Launch check-in");
    assert.equal(meeting.status, "active");
    assert.equal(meeting.title, "Launch check-in");
    assert.equal(meeting.topics.length, 3);
    assert.equal(meeting.topics[1]?.title, "Risks");
    assert.equal(meeting.topics[1]?.detail, "blockers");
    assert.ok(meeting.scheduled_at);

    const stage = (
      await sql<{ stage_key: string }>(
        `select stage_key from stages where id = $1`,
        [item.stage_id],
      )
    )[0];
    assert.equal(stage?.stage_key, "meet");

    const open = await getOpenMeetingForWorkItem(item.id);
    assert.equal(open?.id, meeting.id);
  });

  it("falls back to default topics when none are provided", async () => {
    const { sql } = await import("@/lib/db");
    const { createId } = await import("@/lib/id");
    const { startAiMeetingNow } = await import("@/lib/meetings/start");

    const orgId = createId("org");
    await sql(
      `insert into organizations (id, name, slug, created_by) values ($1, $2, $3, $4)`,
      [orgId, "Default Topics Org", `default-meet-${orgId.slice(-8)}`, "test"],
    );

    const { meeting } = await startAiMeetingNow({
      organizationId: orgId,
      actorSub: "user-1",
      title: "Quick sync",
      goal: "Decide whether to ship",
    });

    assert.equal(meeting.status, "active");
    assert.ok(meeting.topics.length >= 2);
    assert.match(meeting.topics[0]!.detail ?? "", /Decide whether to ship/);
  });
});
