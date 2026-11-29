import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { nodeRegistry, validateGraph } from "@/lib/flows/graph";
import { draftFlowGraph, parseDraftJson } from "@/lib/flows/graph/draft";
import type { TextModel } from "@/lib/models/types";

function scriptedModel(replies: (string | Error)[]) {
  const prompts: string[] = [];
  const model: TextModel = {
    ref: "test:model",
    async generate({ prompt }) {
      prompts.push(prompt);
      const next = replies.shift();
      if (next === undefined) throw new Error("no more replies");
      if (next instanceof Error) throw next;
      return next;
    },
    async *stream() {},
  };
  return { model, prompts };
}

const valid = JSON.stringify({
  nodes: [
    { id: "start", type: "flow.start", config: {} },
    { id: "check", type: "stage.script", config: { name: "Check status", path: "verify-delivery" } },
    {
      id: "notify",
      type: "stage.human",
      // No person was named: left empty for the user.
      config: { name: "Notify on-call", responsible: "", approves: "" },
    },
    { id: "done", type: "flow.done" },
  ],
  edges: [
    { source: "start", sourcePort: "next", target: "check" },
    { source: "check", sourcePort: "success", target: "done" },
    { source: "check", sourcePort: "failure", target: "notify" },
    { source: "notify", sourcePort: "approve", target: "done" },
  ],
});

describe("draftFlowGraph", () => {
  it("returns a laid-out flow and keeps missing values empty and flagged", async () => {
    const { model } = scriptedModel([`Here you go:\n\`\`\`json\n${valid}\n\`\`\``]);
    const result = await draftFlowGraph({ prompt: "check status", model, registry: nodeRegistry });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.attempts, 1);
    const notify = result.graph.nodes.find((n) => n.id === "notify")!;
    assert.equal(notify.config.responsible, "");
    assert.ok(result.issues.some((i) => i.code === "missing_value" && i.nodeId === "notify"));
    const xs = new Set(result.graph.nodes.map((n) => n.position.x));
    assert.ok(xs.size > 1, "nodes were laid out");
  });

  it("feeds validation errors back and retries", async () => {
    const bad = JSON.stringify({
      nodes: [
        { id: "start", type: "flow.start" },
        { id: "x", type: "action.teleport" },
      ],
      edges: [{ source: "start", sourcePort: "next", target: "x" }],
    });
    const { model, prompts } = scriptedModel([bad, valid]);
    const result = await draftFlowGraph({ prompt: "p", model, registry: nodeRegistry });
    assert.equal(result.ok, true);
    assert.equal(result.attempts, 2);
    assert.match(prompts[1]!, /action\.teleport/);
  });

  it("gives up with a clear error after the retry budget", async () => {
    const { model, prompts } = scriptedModel(["nope", "still nope", "{}", "unused"]);
    const result = await draftFlowGraph({ prompt: "p", model, registry: nodeRegistry });
    assert.equal(result.ok, false);
    assert.equal(prompts.length, 3);
  });

  it("reports model failures without retrying", async () => {
    const { model } = scriptedModel([new Error("rate limited")]);
    const result = await draftFlowGraph({ prompt: "p", model, registry: nodeRegistry });
    assert.deepEqual(result, { ok: false, error: "rate limited", attempts: 1 });
  });

  it("keeps existing positions when an edit only changes config", async () => {
    const { model: first } = scriptedModel([valid]);
    const drafted = await draftFlowGraph({ prompt: "p", model: first, registry: nodeRegistry });
    assert.ok(drafted.ok);
    if (!drafted.ok) return;
    const current = {
      ...drafted.graph,
      nodes: drafted.graph.nodes.map((n, i) => ({ ...n, position: { x: i * 7, y: 3 } })),
    };
    const edited = valid.replace("Check status", "Check API status");
    const { model, prompts } = scriptedModel([edited]);
    const result = await draftFlowGraph({ prompt: "rename", current, model, registry: nodeRegistry });
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.deepEqual(
      result.graph.nodes.map((n) => n.position),
      current.nodes.map((n) => n.position),
    );
    assert.match(prompts[0]!, /Current flow/);
    assert.equal(validateGraph(result.graph, nodeRegistry).some((i) => i.code === "cycle"), false);
  });
});

describe("parseDraftJson", () => {
  it("extracts the first object and rejects non-objects", () => {
    assert.deepEqual(parseDraftJson('x {"nodes": []} y'), { nodes: [] });
    assert.equal(parseDraftJson("[1,2]"), null);
    assert.equal(parseDraftJson("no json"), null);
  });
});
