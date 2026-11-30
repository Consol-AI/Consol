import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KnowledgeBase } from "@/lib/knowledge/base";
import { memorySource } from "@/lib/knowledge/memory-source";
import type { KnowledgeSource } from "@/lib/knowledge/types";
import {
  CONFLICT_ERROR,
  confirmKnowledgeProposalWith,
  dismissKnowledgeProposalWith,
  STALE_WRITING_MS,
  type ConfirmInput,
  type KnowledgeProposalRecord,
  type KnowledgeProposalStore,
} from "@/lib/knowledge-proposals/confirm";
import {
  draftFromModelJson,
  explicitlyRequestsKnowledgeWrite,
  extractWorkItemIds,
  inferKnowledgeProposal,
  mightRequestKnowledgeWrite,
  parseJsonObject,
  type KnowledgeCandidate,
  type WorkItemContext,
} from "@/lib/knowledge-proposals/infer";
import { mightRequestWork } from "@/lib/proposals/infer";
import type { TextModel } from "@/lib/models/types";

// ---------------------------------------------------------------------------
// Detection and drafting
// ---------------------------------------------------------------------------

const LOGIN_ITEM: WorkItemContext = {
  id: "wit_login",
  title: "Require login to access the app",
  goal: "Every /app page needs a signed-in user.",
  acceptance: "- Anonymous visitors are redirected to /login",
  fromSession: true,
};

const RUNBOOK: KnowledgeCandidate = {
  id: "notes:kbn_runbook",
  title: "Deploy runbook",
  snippet: "Deployments go out…",
  body: "Deployments go out from main.",
  updatedAt: "2026-11-01T00:00:00.000Z",
  writable: true,
};

const WIKI_PAGE: KnowledgeCandidate = {
  id: "wiki:page-1",
  title: "Auth overview",
  snippet: "",
  body: "Read-only page",
  updatedAt: "2026-11-01T00:00:00.000Z",
  writable: false,
};

const CONTEXT = { candidates: [RUNBOOK, WIKI_PAGE], workItems: [LOGIN_ITEM] };

function fakeModel(reply: string | Error): TextModel & { calls: number } {
  const model = {
    ref: "test:model",
    calls: 0,
    async generate() {
      model.calls += 1;
      if (reply instanceof Error) throw reply;
      return reply;
    },
    async *stream() {
      throw new Error("not used");
    },
  };
  return model as unknown as TextModel & { calls: number };
}

describe("knowledge request detection", () => {
  it("spots requests to document things", () => {
    for (const message of [
      "document the 'Require login to access the app' work item in the knowledge base",
      "Can you add this to the knowledge base?",
      "please write this up",
      "note that down",
      "record this decision",
      "update the note about deploys",
      "save this in the kb",
    ]) {
      assert.equal(mightRequestKnowledgeWrite(message), true, message);
    }
  });

  it("ignores questions and ordinary work requests", () => {
    for (const message of [
      "What needs my decision today?",
      "Implement a subtle footer changelog link",
      "fix the login bug in consol",
    ]) {
      assert.equal(mightRequestKnowledgeWrite(message), false, message);
    }
  });

  it("knowledge requests also look like work, so they must be checked first", () => {
    const message = "add this to the knowledge base";
    assert.equal(mightRequestWork(message), true);
    assert.equal(mightRequestKnowledgeWrite(message), true);
  });

  it("needs an explicit signal before drafting without a model", () => {
    assert.equal(explicitlyRequestsKnowledgeWrite("document this in the kb"), true);
    assert.equal(explicitlyRequestsKnowledgeWrite("implement document upload"), false);
  });

  it("extracts linked work items from chat", () => {
    assert.deepEqual(
      extractWorkItemIds([
        "Started **X** → [Open work item](/app/work/wit_abc123)",
        "see /app/work/wit_def and /app/work/wit_abc123",
      ]),
      ["wit_abc123", "wit_def"],
    );
  });

  it("parses JSON wrapped in prose or code fences", () => {
    assert.deepEqual(parseJsonObject('```json\n{"propose": false}\n```'), { propose: false });
    assert.equal(parseJsonObject("no json here"), null);
    assert.equal(parseJsonObject("{broken"), null);
  });
});

describe("draftFromModelJson", () => {
  it("accepts a valid create and drops unknown work items", () => {
    const draft = draftFromModelJson(
      {
        propose: true,
        action: "create",
        title: "Require login",
        body: "## Goal\nLogin.",
        tags: ["Auth", "auth"],
        workItemIds: ["wit_login", "wit_invented"],
      },
      CONTEXT,
    );
    assert.equal(draft?.action, "create");
    assert.equal(draft?.targetId, null);
    assert.deepEqual(draft?.tags, ["auth"]);
    assert.deepEqual(draft?.workItemIds, ["wit_login"]);
  });

  it("returns null when the model declines or the draft is empty", () => {
    assert.equal(draftFromModelJson({ propose: false }, CONTEXT), null);
    assert.equal(draftFromModelJson(null, CONTEXT), null);
    assert.equal(
      draftFromModelJson({ propose: true, action: "create", title: "", body: "x" }, CONTEXT),
      null,
    );
  });

  it("only updates offered, writable candidates", () => {
    const base = { propose: true, action: "update", title: "T", body: "B" };
    assert.equal(draftFromModelJson({ ...base, targetId: "notes:kbn_other" }, CONTEXT), null);
    assert.equal(draftFromModelJson({ ...base, targetId: WIKI_PAGE.id }, CONTEXT), null);
    const ok = draftFromModelJson({ ...base, targetId: RUNBOOK.id }, CONTEXT);
    assert.equal(ok?.action, "update");
    assert.equal(ok?.targetId, RUNBOOK.id);
    assert.equal(ok?.targetTitle, "Deploy runbook");
    assert.equal(ok?.baseUpdatedAt, RUNBOOK.updatedAt);
  });

  it("turns a create with an existing title into an update with a merged body", () => {
    const draft = draftFromModelJson(
      { propose: true, action: "create", title: "deploy  RUNBOOK!", body: "Roll back with the previous image." },
      CONTEXT,
    );
    assert.equal(draft?.action, "update");
    assert.equal(draft?.targetId, RUNBOOK.id);
    assert.equal(
      draft?.body,
      "Deployments go out from main.\n\nRoll back with the previous image.",
    );
  });

  it("caps the title length", () => {
    const draft = draftFromModelJson(
      { propose: true, action: "create", title: "x".repeat(500), body: "b" },
      CONTEXT,
    );
    assert.equal(draft?.title.length, 200);
  });
});

describe("inferKnowledgeProposal", () => {
  const history = [
    { role: "assistant", content: "Started **Require login** → [Open work item](/app/work/wit_login)" },
  ];

  it("uses the model's draft", async () => {
    const model = fakeModel(
      JSON.stringify({
        propose: true,
        action: "create",
        title: "Require login to access the app",
        body: "Body",
        tags: [],
        workItemIds: ["wit_login"],
      }),
    );
    const result = await inferKnowledgeProposal({
      message: "document the 'Require login to access the app' work item in the knowledge base",
      history,
      ...CONTEXT,
      model,
    });
    assert.equal(result?.kind, "draft");
    assert.deepEqual(result?.kind === "draft" && result.draft.workItemIds, ["wit_login"]);
  });

  it("doesn't call the model for unrelated messages", async () => {
    const model = fakeModel('{"propose": true}');
    assert.equal(
      await inferKnowledgeProposal({ message: "What needs my decision?", history, ...CONTEXT, model }),
      null,
    );
    assert.equal(model.calls, 0);
  });

  it("returns null when the model declines, so work inference can run", async () => {
    const result = await inferKnowledgeProposal({
      message: "record the deploy",
      history,
      ...CONTEXT,
      model: fakeModel('{"propose": false}'),
    });
    assert.equal(result, null);
  });

  it("without a model, documents the session's work item", async () => {
    const result = await inferKnowledgeProposal({
      message: "document this in the knowledge base",
      history,
      ...CONTEXT,
      model: null,
    });
    assert.equal(result?.kind, "draft");
    if (result?.kind !== "draft") return;
    assert.equal(result.draft.title, LOGIN_ITEM.title);
    assert.match(result.draft.body, /## Goal/);
    assert.match(result.draft.body, /\[Require login to access the app\]\(\/app\/work\/wit_login\)/);
    assert.deepEqual(result.draft.workItemIds, ["wit_login"]);
  });

  it("without a model or a work item, says a model is needed", async () => {
    const result = await inferKnowledgeProposal({
      message: "document this in the knowledge base",
      history: [],
      candidates: [],
      workItems: [],
      model: null,
    });
    assert.deepEqual(result, { kind: "needs-model" });
  });

  it("falls back to the heuristic when the model fails", async () => {
    const result = await inferKnowledgeProposal({
      message: "document this in the knowledge base",
      history,
      ...CONTEXT,
      model: fakeModel(new Error("offline")),
    });
    assert.equal(result?.kind, "draft");
  });
});

// ---------------------------------------------------------------------------
// Confirm / dismiss
// ---------------------------------------------------------------------------

const MEMBER = "u_member";
const ASKED_AT = "2026-11-30T09:00:00.000Z";
const OLD = "2026-11-01T00:00:00.000Z";

function record(overrides: Partial<KnowledgeProposalRecord> = {}): KnowledgeProposalRecord {
  return {
    id: "kbp_1",
    organization_id: "org_1",
    session_id: "ses_1",
    message_id: "msg_ai",
    action: "create",
    target_note_id: null,
    target_title: null,
    base_updated_at: null,
    title: "Require login",
    body: "Forge's draft",
    tags: [],
    work_item_ids: ["wit_login", "wit_other"],
    state: "proposed",
    error: null,
    note_id: null,
    created_by: "u_asker",
    requested_at: ASKED_AT,
    created_at: ASKED_AT,
    updated_at: ASKED_AT,
    ...overrides,
  };
}

function setup(
  initial: KnowledgeProposalRecord,
  sources: KnowledgeSource[] = [memorySource({ id: "notes" })],
) {
  const records = new Map([[initial.id, { ...initial }]]);
  const messages: string[] = [];
  const kb = new KnowledgeBase(sources);
  const touch = (r: KnowledgeProposalRecord) => {
    r.updated_at = new Date().toISOString();
  };
  const store: KnowledgeProposalStore = {
    async get(id) {
      const r = records.get(id);
      return r ? { ...r } : null;
    },
    async checkAccess(_record, viewerSub) {
      return viewerSub === MEMBER
        ? { ok: true }
        : { ok: false, status: 403, error: "Not a member" };
    },
    async claim(id, draft, viewerSub) {
      const r = records.get(id)!;
      if (r.state !== "proposed") return false;
      Object.assign(r, {
        state: "writing",
        action: draft.action,
        title: draft.title,
        body: draft.body,
        tags: draft.tags,
        work_item_ids: draft.workItemIds,
        error: null,
        confirmed_by: viewerSub,
      });
      touch(r);
      return true;
    },
    async markConfirmed(id, noteId) {
      const r = records.get(id)!;
      Object.assign(r, { state: "confirmed", note_id: noteId, error: null });
      touch(r);
    },
    async release(id, error) {
      const r = records.get(id)!;
      if (r.state !== "writing") return;
      Object.assign(r, { state: "proposed", error });
      touch(r);
    },
    async dismiss(id) {
      const r = records.get(id)!;
      if (r.state !== "proposed") return false;
      r.state = "dismissed";
      return true;
    },
    async findWrittenNoteId(proposalId) {
      const docs = await kb.list();
      return docs.find((d) => d.provenance?.origin.proposal_id === proposalId)?.id ?? null;
    },
    async postMessage(_record, content) {
      messages.push(content);
      return { content };
    },
  };
  const confirm = (input: Partial<ConfirmInput> = {}) =>
    confirmKnowledgeProposalWith(
      { store, kb },
      {
        id: initial.id,
        viewerSub: MEMBER,
        action: initial.action,
        title: initial.title,
        body: initial.body,
        tags: initial.tags,
        workItemIds: initial.work_item_ids,
        ...input,
      },
    );
  return { store, kb, records, messages, confirm };
}

describe("confirmKnowledgeProposal", () => {
  it("creates an entry with the user's edits, provenance and links", async () => {
    const t = setup(record());
    assert.equal((await t.kb.list()).length, 0, "nothing is written before confirm");

    const result = await t.confirm({
      title: "Require login (edited)",
      body: "User's final body",
      tags: ["Auth"],
      workItemIds: ["wit_login", "wit_not_offered"],
    });
    assert.ok(result.ok);
    const docs = await t.kb.list();
    assert.equal(docs.length, 1);
    const doc = docs[0]!;
    assert.equal(doc.title, "Require login (edited)");
    assert.equal(doc.body, "User's final body");
    assert.deepEqual(doc.tags, ["auth"]);
    assert.deepEqual(doc.workItemIds, ["wit_login"], "only offered work items are linked");
    assert.equal(doc.provenance?.requestedBy, "u_asker");
    assert.equal(doc.provenance?.requestedAt, ASKED_AT);
    assert.deepEqual(doc.provenance?.origin, {
      type: "forge-chat",
      proposal_id: "kbp_1",
      session_id: "ses_1",
      message_id: "msg_ai",
      confirmed_by: MEMBER,
    });
    assert.equal(result.record.state, "confirmed");
    assert.equal(result.record.note_id, doc.id);
    assert.equal(t.messages.length, 1);
    assert.match(t.messages[0]!, /^Saved \*\*Require login \(edited\)\*\* to the knowledge base → \[Open entry\]\(/);
  });

  it("updates the target instead of creating a duplicate", async () => {
    const t = setup(
      record({
        action: "update",
        target_note_id: "notes:n1",
        target_title: "Login",
        base_updated_at: OLD,
      }),
      [memorySource({ id: "notes", documents: [{ localId: "n1", title: "Login", body: "old", updatedAt: OLD }] })],
    );
    const result = await t.confirm({ title: "Login", body: "old\n\nnew" });
    assert.ok(result.ok);
    const docs = await t.kb.list();
    assert.equal(docs.length, 1);
    assert.equal(docs[0]!.body, "old\n\nnew");
    assert.equal(docs[0]!.provenance?.requestedBy, "u_asker");
    assert.equal(result.record.note_id, "notes:n1");
    assert.match(t.messages[0]!, /^Updated \*\*Login\*\* in the knowledge base/);
  });

  it("lets the user switch an update to a new entry", async () => {
    const t = setup(
      record({ action: "update", target_note_id: "notes:n1", target_title: "Login", base_updated_at: OLD }),
      [memorySource({ id: "notes", documents: [{ localId: "n1", title: "Login", body: "old", updatedAt: OLD }] })],
    );
    const result = await t.confirm({ action: "create", title: "Login v2" });
    assert.ok(result.ok);
    assert.equal((await t.kb.list()).length, 2);
    assert.equal((await t.kb.read("notes:n1"))?.body, "old");
  });

  it("returns 409 when the entry changed since the draft, and writes nothing", async () => {
    const t = setup(
      record({ action: "update", target_note_id: "notes:n1", target_title: "Login", base_updated_at: OLD }),
      [
        memorySource({
          id: "notes",
          documents: [{ localId: "n1", title: "Login", body: "someone else's edit", updatedAt: "2026-11-15T00:00:00.000Z" }],
        }),
      ],
    );
    const result = await t.confirm({ body: "Forge's merge" });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.status, 409);
    assert.equal(result.error, CONFLICT_ERROR);
    assert.equal(result.latest?.body, "someone else's edit");
    assert.equal((await t.kb.read("notes:n1"))?.body, "someone else's edit");
    const stored = t.records.get("kbp_1")!;
    assert.equal(stored.state, "proposed");
    assert.equal(stored.error, CONFLICT_ERROR, "error survives a reload");

    // After reloading the latest version, the save goes through.
    const retry = await t.confirm({ body: "merged on top", baseUpdatedAt: "2026-11-15T00:00:00.000Z" });
    assert.ok(retry.ok);
    assert.equal((await t.kb.read("notes:n1"))?.body, "merged on top");
  });

  it("is idempotent: double and concurrent confirms write one entry", async () => {
    const t = setup(record());
    const [a, b] = await Promise.all([t.confirm(), t.confirm()]);
    assert.ok(a.ok || b.ok);
    const again = await t.confirm();
    assert.ok(again.ok);
    assert.equal((await t.kb.list()).length, 1);
    assert.equal(t.messages.length, 1);
  });

  it("dismisses, and refuses to confirm dismissed or superseded proposals", async () => {
    const t = setup(record());
    const dismissed = await dismissKnowledgeProposalWith(t.store, "kbp_1", MEMBER);
    assert.ok(dismissed.ok);
    assert.equal(dismissed.record.state, "dismissed");

    const confirm = await t.confirm();
    assert.equal(confirm.ok, false);
    assert.equal(!confirm.ok && confirm.status, 409);

    const twice = await dismissKnowledgeProposalWith(t.store, "kbp_1", MEMBER);
    assert.equal(!twice.ok && twice.status, 409);

    const superseded = setup(record({ state: "superseded" }));
    const result = await superseded.confirm();
    assert.equal(!result.ok && result.status, 409);
    assert.equal((await t.kb.list()).length + (await superseded.kb.list()).length, 0);
  });

  it("forbids non-members", async () => {
    const t = setup(record());
    const result = await t.confirm({ viewerSub: "u_stranger" });
    assert.equal(!result.ok && result.status, 403);
    assert.equal((await t.kb.list()).length, 0);
    assert.equal(t.records.get("kbp_1")!.state, "proposed");
  });

  it("maps knowledge errors to statuses and keeps the error on the proposal", async () => {
    // Read-only target source → 403.
    const readOnly = setup(
      record({ action: "update", target_note_id: "wiki:p1", target_title: "Wiki" }),
      [
        memorySource({ id: "notes" }),
        memorySource({ id: "wiki", write: false, documents: [{ localId: "p1", title: "Wiki", body: "" }] }),
      ],
    );
    let result = await readOnly.confirm();
    assert.equal(!result.ok && result.status, 403);
    assert.match(readOnly.records.get("kbp_1")!.error ?? "", /read-only/);

    // Target deleted → 404.
    const deleted = setup(record({ action: "update", target_note_id: "notes:gone", target_title: "Gone" }));
    result = await deleted.confirm();
    assert.equal(!result.ok && result.status, 404);
    assert.match(deleted.records.get("kbp_1")!.error ?? "", /no longer exists/);

    // Invalid title → 400.
    const invalid = setup(record());
    result = await invalid.confirm({ title: "   " });
    assert.equal(!result.ok && result.status, 400);
    assert.equal(invalid.records.get("kbp_1")!.state, "proposed");
    assert.match(invalid.records.get("kbp_1")!.error ?? "", /needs a title/);

    for (const t of [readOnly, deleted, invalid]) {
      assert.equal((await t.kb.list()).filter((d) => d.sourceId === "notes").length, 0);
    }
  });

  it("returns a failed write to proposed with the error, then retries cleanly", async () => {
    const notes = memorySource({ id: "notes" });
    const realWrite = notes.write!;
    let fail = true;
    notes.write = async (input) => {
      if (fail) throw new Error("connection reset");
      return realWrite(input);
    };
    const t = setup(record(), [notes]);
    const failed = await t.confirm();
    assert.equal(!failed.ok && failed.status, 500);
    assert.equal(!failed.ok && failed.error, "Couldn't save to the knowledge base: connection reset");
    assert.equal(t.records.get("kbp_1")!.state, "proposed");
    assert.match(t.records.get("kbp_1")!.error ?? "", /connection reset/);

    fail = false;
    const retry = await t.confirm();
    assert.ok(retry.ok);
    assert.equal((await t.kb.list()).length, 1);
  });

  it("recovers a proposal stuck in 'writing' without duplicating the entry", async () => {
    const t = setup(record({ state: "writing" }), [
      memorySource({
        id: "notes",
        documents: [
          {
            localId: "n9",
            title: "Require login",
            body: "written before the crash",
            provenance: { requestedBy: "u_asker", requestedAt: ASKED_AT, origin: { proposal_id: "kbp_1" } },
          },
        ],
      }),
    ]);
    const result = await t.confirm();
    assert.ok(result.ok);
    assert.equal(result.record.state, "confirmed");
    assert.equal(result.record.note_id, "notes:n9");
    assert.equal((await t.kb.list()).length, 1);
  });

  it("reopens a stale 'writing' claim that never wrote anything", async () => {
    const stale = new Date(Date.now() - STALE_WRITING_MS - 1000).toISOString();
    const t = setup(record({ state: "writing", updated_at: stale }));
    const result = await t.confirm();
    assert.ok(result.ok);
    assert.equal((await t.kb.list()).length, 1);

    const fresh = setup(record({ state: "writing", updated_at: new Date().toISOString() }));
    const busy = await fresh.confirm();
    assert.equal(!busy.ok && busy.status, 409);
    assert.equal((await fresh.kb.list()).length, 0);
  });
});
