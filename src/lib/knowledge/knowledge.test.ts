import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { KnowledgeBase, KnowledgeError, parseDocumentId } from "@/lib/knowledge/base";
import {
  buildKnowledgeContext,
  contextQuery,
  formatKnowledgeContext,
} from "@/lib/knowledge/context";
import { memorySource } from "@/lib/knowledge/memory-source";
import { makeSnippet, searchDocuments } from "@/lib/knowledge/search";
import type { KnowledgeDocument } from "@/lib/knowledge/types";

function doc(
  localId: string,
  title: string,
  body: string,
  tags: string[] = [],
  updatedAt = "2026-01-01T00:00:00.000Z",
): KnowledgeDocument {
  return { id: `notes:${localId}`, sourceId: "notes", localId, title, body, tags, updatedAt };
}

const DOCS = [
  doc("a", "Deploy runbook", "Deployments go out from main via Railway. Roll back with the previous image.", ["ops"]),
  doc("b", "API conventions", "Endpoints return JSON. Errors use a { error } body.", ["api"]),
  doc("c", "Team lunch", "Fridays we order pizza.", [], "2026-02-01T00:00:00.000Z"),
];

describe("searchDocuments", () => {
  it("ranks title matches above body matches", () => {
    const hits = searchDocuments(
      [...DOCS, doc("d", "Misc", "We once talked about a deploy freeze.")],
      "deploy",
    );
    assert.equal(hits[0]!.document.localId, "a");
    assert.deepEqual(hits.map((h) => h.document.localId).sort(), ["a", "d"]);
  });

  it("matches prefixes and returns snippets", () => {
    const [hit] = searchDocuments(DOCS, "deploy rollback image");
    assert.equal(hit!.document.localId, "a");
    assert.match(hit!.snippet, /Railway/);
  });

  it("filters by tags", () => {
    assert.deepEqual(
      searchDocuments(DOCS, "", { tags: ["api"] }).map((h) => h.document.localId),
      ["b"],
    );
    assert.equal(searchDocuments(DOCS, "deploy", { tags: ["api"] }).length, 0);
  });

  it("lists most recent first for empty queries and respects limit", () => {
    const hits = searchDocuments(DOCS, "  ", { limit: 2 });
    assert.equal(hits.length, 2);
    assert.equal(hits[0]!.document.localId, "c");
  });

  it("returns nothing for unmatched terms", () => {
    assert.equal(searchDocuments(DOCS, "kubernetes").length, 0);
  });

  it("windows long snippets around the hit", () => {
    const body = `${"filler ".repeat(80)}needle here ${"tail ".repeat(80)}`;
    const snippet = makeSnippet(body, ["needle"]);
    assert.ok(snippet.startsWith("…") && snippet.endsWith("…"));
    assert.match(snippet, /needle/);
  });
});

describe("KnowledgeBase", () => {
  it("does CRUD through a writable source", async () => {
    const kb = new KnowledgeBase([memorySource({ id: "notes" })]);
    const created = await kb.write("notes", {
      title: "Glossary",
      body: "SLA means service level agreement",
      tags: ["Reference"],
      actorSub: "u1",
    });
    assert.equal(created.id, `notes:${created.localId}`);
    assert.deepEqual(created.tags, ["reference"]);
    assert.equal((await kb.read(created.id))?.title, "Glossary");

    await kb.write("notes", {
      localId: created.localId,
      title: "Glossary v2",
      body: "SLO means objective",
      tags: [],
      actorSub: "u1",
    });
    assert.equal((await kb.read(created.id))?.title, "Glossary v2");
    assert.equal((await kb.search("objective"))[0]?.document.id, created.id);

    assert.equal(await kb.remove(created.id), true);
    assert.equal(await kb.read(created.id), null);
    assert.equal((await kb.list()).length, 0);
  });

  it("searches a second registered source alongside notes", async () => {
    const kb = new KnowledgeBase([
      memorySource({ id: "notes", documents: [{ localId: "n1", title: "Deploy runbook", body: "Railway" }] }),
    ]);
    kb.register(
      memorySource({
        id: "wiki",
        write: false,
        documents: [{ localId: "page-7", title: "Deploy checklist", body: "Run smoke tests", tags: ["ops"] }],
      }),
    );
    const ids = (await kb.search("deploy")).map((h) => h.document.id).sort();
    assert.deepEqual(ids, ["notes:n1", "wiki:page-7"]);
    assert.equal((await kb.read("wiki:page-7"))?.title, "Deploy checklist");
    assert.deepEqual((await kb.list({ tags: ["ops"] })).map((d) => d.id), ["wiki:page-7"]);
    await assert.rejects(
      kb.write("wiki", { title: "x", body: "", tags: [], actorSub: "u" }),
      KnowledgeError,
    );
    assert.equal(await kb.remove("wiki:page-7"), false);
  });

  it("skips sources that fail to list", async () => {
    const broken = memorySource({ id: "broken" });
    broken.list = async () => {
      throw new Error("offline");
    };
    const kb = new KnowledgeBase([
      memorySource({ id: "notes", documents: [{ localId: "n1", title: "Ok", body: "" }] }),
      broken,
    ]);
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.deepEqual((await kb.list()).map((d) => d.id), ["notes:n1"]);
    } finally {
      console.warn = warn;
    }
  });

  it("rejects bad or duplicate source ids and bad document ids", () => {
    const kb = new KnowledgeBase([memorySource({ id: "notes" })]);
    assert.throws(() => kb.register(memorySource({ id: "notes" })), KnowledgeError);
    assert.throws(() => kb.register(memorySource({ id: "Bad Id" })), KnowledgeError);
    assert.equal(parseDocumentId("nocolon"), null);
    assert.equal(parseDocumentId(":x"), null);
    assert.deepEqual(parseDocumentId("notes:a:b"), { sourceId: "notes", localId: "a:b" });
  });
});

describe("knowledge context for agents", () => {
  it("includes everything when the knowledge base is small", () => {
    const ctx = buildKnowledgeContext(DOCS, contextQuery(["Add a deploy step"]));
    assert.equal(ctx.documents.length, 3);
    assert.equal(ctx.documents[0]!.localId, "a");
    assert.match(ctx.text, /## Knowledge base/);
    assert.match(ctx.text, /### Deploy runbook \(id: notes:a · tags: ops\)/);
  });

  it("picks pinned + relevant notes from a large knowledge base", () => {
    const many = [
      ...DOCS,
      doc("p", "Coding standards", "Use strict TypeScript.", ["pinned"]),
      ...Array.from({ length: 20 }, (_, i) => doc(`x${i}`, `Filler ${i}`, "lorem ipsum ".repeat(100))),
    ];
    const ctx = buildKnowledgeContext(many, contextQuery(["Fix API error responses"]));
    const ids = ctx.documents.map((d) => d.localId);
    assert.equal(ids[0], "p");
    assert.ok(ids.includes("b"));
    assert.ok(!ids.some((id) => id.startsWith("x")));
  });

  it("truncates long notes and says so", () => {
    const text = formatKnowledgeContext([doc("l", "Long", "word ".repeat(2000))], {
      maxNoteChars: 500,
    });
    assert.match(text, /Truncated/);
    assert.ok(text.length < 1200);
  });

  it("is empty when there are no notes", () => {
    assert.deepEqual(buildKnowledgeContext([], "anything"), { text: "", documents: [] });
  });
});
