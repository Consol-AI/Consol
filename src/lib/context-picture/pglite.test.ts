/**
 * Context Picture + Workspace Room against in-memory PGlite.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());
const ORG = "org_room";
const MEMBER = "u_room";

describe("workspace room + context picture (PGlite)", { skip }, () => {
  before(async () => {
    const db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir))
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    await db.exec(`
      insert into organizations (id, name, slug, created_by)
        values ('${ORG}', 'Room Org', 'room-org', '${MEMBER}');
      insert into memberships (id, organization_id, user_sub, display_name)
        values ('mem_room', '${ORG}', '${MEMBER}', 'Room Member');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("ensures one shared Room and applies confirmed picture patches", async () => {
    const { ensureWorkspaceRoom } = await import("@/lib/sessions");
    const {
      confirmContextPictureProposal,
      createContextPictureProposal,
      getOrCreateContextPicture,
    } = await import("@/lib/context-picture");
    const { addMessage } = await import("@/lib/factory");

    const room = await ensureWorkspaceRoom(ORG);
    assert.equal(room.kind, "room");
    assert.equal(room.created_by, null);
    const again = await ensureWorkspaceRoom(ORG);
    assert.equal(again.id, room.id);

    const picture = await getOrCreateContextPicture(ORG);
    assert.equal(picture.revision, 1);
    assert.deepEqual(picture.content.decisions, []);

    const user = await addMessage({
      organizationId: ORG,
      sessionId: room.id,
      role: "user",
      content: "Decision: ship the shared room first",
      authorSub: MEMBER,
      authorName: "Room Member",
    });
    const ai = await addMessage({
      organizationId: ORG,
      sessionId: room.id,
      role: "assistant",
      content: "Propose picture update",
      authorName: "Forge AI",
    });

    const proposal = await createContextPictureProposal({
      organizationId: ORG,
      sessionId: room.id,
      messageId: ai.id,
      sourceMessageId: user.id,
      patch: { addDecisions: ["Ship the shared room first"] },
      createdBy: MEMBER,
    });
    assert.equal(proposal.state, "proposed");

    const confirmed = await confirmContextPictureProposal({
      id: proposal.id,
      confirmedBy: MEMBER,
    });
    assert.equal(confirmed.ok, true);
    if (!confirmed.ok) return;
    assert.equal(confirmed.picture.revision, 2);
    assert.equal(
      confirmed.picture.content.decisions[0]?.text,
      "Ship the shared room first",
    );
  });
});
