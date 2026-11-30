/**
 * Runs the real SQL (migrations, notes source, proposal store) against an
 * in-memory PGlite. No external database; skipped when DATABASE_URL is set
 * so it never touches a real one.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_t";
const OTHER_ORG = "org_other";
const MEMBER = "u_member";

describe("knowledge writes against Postgres (PGlite)", { skip }, () => {
  before(async () => {
    const db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    await db.exec(`
      insert into organizations (id, name, slug, created_by) values
        ('${ORG}', 'T', 't', '${MEMBER}'), ('${OTHER_ORG}', 'O', 'o', 'x');
      insert into memberships (id, organization_id, user_sub, display_name)
        values ('mem_1', '${ORG}', '${MEMBER}', 'Ada Member');
      insert into processes (id, organization_id, name, domain, created_by) values
        ('prc_1', '${ORG}', 'Delivery', 'software', '${MEMBER}'),
        ('prc_2', '${OTHER_ORG}', 'Other', 'software', 'x');
      insert into stages (id, process_id, name, position) values
        ('stg_1', 'prc_1', 'Spec', 0), ('stg_2', 'prc_2', 'Spec', 0);
      insert into work_items (id, process_id, stage_id, title, created_by) values
        ('wit_login', 'prc_1', 'stg_1', 'Require login to access the app', '${MEMBER}'),
        ('wit_two', 'prc_1', 'stg_1', 'Second item', '${MEMBER}'),
        ('wit_foreign', 'prc_2', 'stg_2', 'Other org item', 'x');
      insert into chat_sessions (id, organization_id, created_by, title)
        values ('ses_1', '${ORG}', '${MEMBER}', 'Session');
      insert into messages (id, organization_id, session_id, role, content, author_sub, created_at) values
        ('msg_user', '${ORG}', 'ses_1', 'user', 'document this in the kb', '${MEMBER}', '2026-11-30T09:00:00Z'),
        ('msg_ai', '${ORG}', 'ses_1', 'assistant', 'Here is what I will add', null, '2026-11-30T09:00:01Z');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("notes source stores provenance and links only this workspace's work items", async () => {
    const { notesSource } = await import("@/lib/knowledge/notes-source");
    const notes = notesSource(ORG);
    const created = await notes.write!({
      title: "Login",
      body: "v1",
      tags: ["Auth"],
      actorSub: MEMBER,
      provenance: {
        requestedBy: MEMBER,
        requestedAt: "2026-11-30T09:00:00.000Z",
        origin: { type: "forge-chat", proposal_id: "kbp_x" },
      },
      workItemIds: ["wit_login", "wit_foreign", "wit_missing"],
    });
    let read = await notes.read(created.localId);
    assert.equal(read?.provenance?.requestedBy, MEMBER);
    assert.equal(read?.provenance?.requestedAt, "2026-11-30T09:00:00.000Z");
    assert.equal(read?.provenance?.origin.proposal_id, "kbp_x");
    assert.deepEqual(read?.workItemIds, ["wit_login"]);

    // Plain UI edit: provenance and links untouched.
    await notes.write!({ localId: created.localId, title: "Login", body: "v2", tags: [], actorSub: MEMBER });
    read = await notes.read(created.localId);
    assert.equal(read?.body, "v2");
    assert.equal(read?.provenance?.origin.proposal_id, "kbp_x");
    assert.deepEqual(read?.workItemIds, ["wit_login"]);

    // Forge update: links replaced, latest request recorded.
    await notes.write!({
      localId: created.localId,
      title: "Login",
      body: "v3",
      tags: [],
      actorSub: MEMBER,
      provenance: {
        requestedBy: "u_second",
        requestedAt: "2026-12-01T00:00:00.000Z",
        origin: { type: "forge-chat", proposal_id: "kbp_y" },
      },
      workItemIds: ["wit_two"],
    });
    read = await notes.read(created.localId);
    assert.equal(read?.provenance?.requestedBy, "u_second");
    assert.deepEqual(read?.workItemIds, ["wit_two"]);

    await assert.rejects(
      notes.write!({ localId: "kbn_missing", title: "x", body: "", tags: [], actorSub: MEMBER }),
      (error: unknown) => (error as { code?: string }).code === "not_found",
    );
    // UI-style creates (no provenance) still work.
    const plain = await notes.write!({ title: "Plain", body: "b", tags: [], actorSub: MEMBER });
    assert.equal((await notes.read(plain.localId))?.provenance, undefined);
  });

  it("proposes, confirms once, and records the write end to end", async () => {
    const kp = await import("@/lib/knowledge-proposals");
    const view = await kp.createKnowledgeProposal({
      organizationId: ORG,
      sessionId: "ses_1",
      messageId: "msg_ai",
      sourceMessageId: "msg_user",
      createdBy: MEMBER,
      draft: {
        action: "create",
        targetId: null,
        targetTitle: null,
        baseUpdatedAt: null,
        title: "Require login to access the app",
        body: "## Goal\n\nLogin.",
        tags: ["work-item"],
        workItemIds: ["wit_login"],
      },
    });
    assert.equal(view.state, "proposed");
    assert.deepEqual(view.work_items.map((w) => w.title), ["Require login to access the app"]);

    const stranger = await kp.confirmKnowledgeProposal({
      id: view.id,
      viewerSub: "u_stranger",
      action: "create",
      title: "x",
      body: "x",
      tags: [],
      workItemIds: [],
    });
    assert.equal(!stranger.ok && stranger.status, 403);

    const input = {
      id: view.id,
      viewerSub: MEMBER,
      action: "create" as const,
      title: "Require login (edited)",
      body: "Edited body",
      tags: ["auth"],
      workItemIds: ["wit_login"],
    };
    const first = await kp.confirmKnowledgeProposal(input);
    assert.ok(first.ok, !first.ok ? first.error : "");
    assert.equal(first.proposal.state, "confirmed");
    assert.match(first.message?.content ?? "", /Saved \*\*Require login \(edited\)\*\*/);
    const again = await kp.confirmKnowledgeProposal(input);
    assert.ok(again.ok);
    assert.equal(again.proposal.note?.id, first.proposal.note?.id);

    const { sql } = await import("@/lib/db");
    const rows = await sql<{ id: string; requested_by: string; requested_at: Date; origin: Record<string, string> }>(
      `select id, requested_by, requested_at, origin from knowledge_notes where title = $1`,
      ["Require login (edited)"],
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.requested_by, MEMBER);
    assert.equal(new Date(rows[0]!.requested_at).toISOString(), "2026-11-30T09:00:00.000Z");
    assert.equal(rows[0]!.origin.proposal_id, view.id);
    assert.equal(rows[0]!.origin.confirmed_by, MEMBER);
    const links = await sql<{ work_item_id: string }>(
      `select work_item_id from knowledge_note_links where note_id = $1`,
      [rows[0]!.id],
    );
    assert.deepEqual(links.map((l) => l.work_item_id), ["wit_login"]);

    const listed = await kp.listKnowledgeProposals(ORG, { sessionId: "ses_1" });
    assert.equal(listed.length, 1);
    assert.equal(listed[0]!.note?.href, `/app/knowledge/${rows[0]!.id}`);

    const page = await kp.describeEntryLinks(ORG, {
      provenance: { requestedBy: MEMBER },
      workItemIds: ["wit_login"],
    });
    assert.equal(page.requesterName, "Ada Member");
    assert.deepEqual(page.workItems.map((w) => w.id), ["wit_login"]);
  });

  it("supersedes the open draft and keeps write errors on the proposal", async () => {
    const kp = await import("@/lib/knowledge-proposals");
    const draft = {
      action: "create" as const,
      targetId: null,
      targetTitle: null,
      baseUpdatedAt: null,
      title: "Draft",
      body: "Body",
      tags: [],
      workItemIds: [],
    };
    const base = {
      organizationId: ORG,
      sessionId: "ses_1",
      messageId: "msg_ai",
      sourceMessageId: "msg_user",
      createdBy: MEMBER,
    };
    const older = await kp.createKnowledgeProposal({ ...base, draft });
    const newer = await kp.createKnowledgeProposal({ ...base, draft });
    const superseded = await kp.confirmKnowledgeProposal({
      id: older.id,
      viewerSub: MEMBER,
      action: "create",
      title: "Draft",
      body: "Body",
      tags: [],
      workItemIds: [],
    });
    assert.equal(!superseded.ok && superseded.status, 409);

    const invalid = await kp.confirmKnowledgeProposal({
      id: newer.id,
      viewerSub: MEMBER,
      action: "create",
      title: "  ",
      body: "Body",
      tags: [],
      workItemIds: [],
    });
    assert.equal(!invalid.ok && invalid.status, 400);
    const reloaded = await kp.getKnowledgeProposalForViewer(newer.id, MEMBER);
    assert.ok(reloaded.ok);
    assert.equal(reloaded.proposal.state, "proposed");
    assert.match(reloaded.proposal.error ?? "", /needs a title/);

    const dismissed = await kp.dismissKnowledgeProposal(newer.id, MEMBER);
    assert.ok(dismissed.ok);
    assert.equal(dismissed.proposal.state, "dismissed");
  });
});
