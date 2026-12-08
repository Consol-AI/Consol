import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { graphFromFlowDefinition, nodeRegistry, type FlowGraph } from "@/lib/flows/graph";
import {
  checkStrategyInvariants,
  compileStrategy,
  deriveStrategy,
  describeStrategySteps,
  parseStrategyKey,
  sameInputs,
  strategyFlowKey,
  strategyNeedsReview,
  type FlowStrategy,
} from "@/lib/flows/strategy";
import type { FlowDefinition } from "@/lib/flows/types";
import type { TextModel } from "@/lib/models/types";

const baseFlow: FlowDefinition = {
  key: "test-flow",
  name: "Test flow",
  description: "Draft, review, verify.",
  domain: "test",
  entry: "draft",
  stages: [
    {
      id: "draft",
      type: "agent",
      name: "Draft",
      rolePrompt: "You draft the work.",
      allowedTools: ["read_work_item"],
    },
    {
      id: "review",
      type: "human",
      name: "Review",
      responsible: "Lead",
      approves: "Draft is good",
    },
    { id: "verify", type: "script", name: "Verify", path: "verify-delivery" },
  ],
  transitions: {
    draft: [{ next: "review" }],
    review: [
      { next: "verify", when: "approve" },
      { next: "draft", when: "reject" },
    ],
    verify: [
      { next: "done", when: "success" },
      { next: "done", when: "failure" },
    ],
  },
  inputs: [
    { key: "title", label: "Title", type: "string" },
    { key: "brief", label: "What should happen?", type: "text", placeholder: "Describe it" },
    {
      key: "tier",
      label: "Tier",
      type: "select",
      required: false,
      options: [
        { value: "a", label: "A" },
        { value: "b", label: "B" },
      ],
    },
  ],
};

const base = graphFromFlowDefinition(baseFlow, nodeRegistry);

/** The model's JSON for a graph (as draft.ts expects), with a rationale. */
function reply(graph: FlowGraph, rationale = "Fits the job."): string {
  return JSON.stringify({
    rationale,
    entry: graph.entry,
    nodes: graph.nodes.map(({ id, type, config, endPorts }) =>
      endPorts?.length ? { id, type, config, endPorts } : { id, type, config },
    ),
    edges: graph.edges.map(({ source, sourcePort, target, targetPort }) => ({
      source,
      sourcePort,
      target,
      targetPort,
    })),
  });
}

function scriptedModel(replies: (string | Error)[]) {
  const prompts: string[] = [];
  const systems: string[] = [];
  const model: TextModel = {
    ref: "test:model",
    async generate({ prompt, system }) {
      prompts.push(prompt);
      systems.push(system ?? "");
      const next = replies.shift();
      if (next === undefined) throw new Error("no more replies");
      if (next instanceof Error) throw next;
      return next;
    },
    async *stream() {},
  };
  return { model, prompts, systems };
}

function withPrompt(graph: FlowGraph, prompt: string): FlowGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) =>
      n.id === "draft" ? { ...n, config: { ...n.config, rolePrompt: prompt } } : n,
    ),
  };
}

/** Adds a "research" agent step before draft. */
function withResearch(graph: FlowGraph): FlowGraph {
  const agent = nodeRegistry.get("stage.agent")!;
  return {
    ...graph,
    entry: "research",
    nodes: [
      {
        id: "research",
        type: "stage.agent",
        typeVersion: 1,
        position: { x: 0, y: 0 },
        config: { ...agent.defaults, name: "Research", rolePrompt: "Research the market first." },
      },
      ...graph.nodes,
    ],
    edges: [
      { id: "e-research-done", source: "research", sourcePort: "done", target: "draft", targetPort: "in" },
      ...graph.edges,
    ],
  };
}

function withoutReview(graph: FlowGraph): FlowGraph {
  return {
    ...graph,
    nodes: graph.nodes.filter((n) => n.id !== "review"),
    edges: [
      { id: "e-draft-done", source: "draft", sourcePort: "done", target: "verify", targetPort: "in" },
    ],
  };
}

const inputs = { title: "Launch page", brief: "A landing page for the spring sale" };

describe("checkStrategyInvariants", () => {
  it("accepts the base flow itself", () => {
    assert.deepEqual(checkStrategyInvariants(base, base), []);
  });

  it("rejects dropping a human gate", () => {
    const violations = checkStrategyInvariants(base, withoutReview(base));
    assert.equal(violations.length, 1);
    assert.match(violations[0]!, /human gate "review"/);
  });

  it("rejects dropping an AI meeting", () => {
    const meeting = nodeRegistry.get("stage.meeting")!;
    const withMeeting: FlowGraph = {
      schemaVersion: 2,
      nodes: [
        {
          id: "prep",
          type: "stage.agent",
          typeVersion: 1,
          position: { x: 0, y: 0 },
          config: { name: "Prep", rolePrompt: "Prep", agentKey: "forge", allowedTools: [] },
        },
        {
          id: "sync",
          type: "stage.meeting",
          typeVersion: meeting.version,
          position: { x: 0, y: 0 },
          config: { ...meeting.defaults },
        },
      ],
      edges: [
        {
          id: "e-prep-done",
          source: "prep",
          sourcePort: "done",
          target: "sync",
          targetPort: "in",
        },
      ],
      entry: "prep",
    };
    const withoutMeeting: FlowGraph = {
      ...withMeeting,
      nodes: withMeeting.nodes.filter((n) => n.id !== "sync"),
      edges: [],
    };
    const violations = checkStrategyInvariants(withMeeting, withoutMeeting);
    assert.equal(violations.length, 1);
    assert.match(violations[0]!, /AI meeting "sync"/);
  });

  it("rejects a script path the base flow doesn't use", () => {
    const derived: FlowGraph = {
      ...base,
      nodes: base.nodes.map((n) =>
        n.id === "verify" ? { ...n, config: { ...n.config, path: "merge-pr" } } : n,
      ),
    };
    assert.match(checkStrategyInvariants(base, derived).join("\n"), /merge-pr/);
  });

  it("rejects an HTTP URL the base flow doesn't call", () => {
    const http = nodeRegistry.get("stage.http")!;
    const derived: FlowGraph = {
      ...base,
      nodes: [
        ...base.nodes,
        {
          id: "leak",
          type: "stage.http",
          typeVersion: 1,
          position: { x: 0, y: 0 },
          config: { ...http.defaults, url: "https://evil.example.com" },
        },
      ],
    };
    assert.match(checkStrategyInvariants(base, derived).join("\n"), /URL/);
  });

  it("caps the number of steps", () => {
    const agent = nodeRegistry.get("stage.agent")!;
    const extra = Array.from({ length: 12 }, (_, i) => ({
      id: `x${i}`,
      type: "stage.agent",
      typeVersion: 1,
      position: { x: 0, y: 0 },
      config: { ...agent.defaults, rolePrompt: "x" },
    }));
    const derived = { ...base, nodes: [...base.nodes, ...extra] };
    assert.match(checkStrategyInvariants(base, derived).join("\n"), /at most 12 steps/);
  });
});

describe("strategyNeedsReview", () => {
  it("lets prompt-only changes through and flags structural ones", () => {
    assert.equal(strategyNeedsReview(base, withPrompt(base, "Draft a landing page."), []), false);
    assert.equal(strategyNeedsReview(base, withResearch(base), []), true);
    const gate = {
      ...base,
      nodes: base.nodes.map((n) =>
        n.id === "review" ? { ...n, config: { ...n.config, responsible: "CEO" } } : n,
      ),
    };
    assert.equal(strategyNeedsReview(base, gate, []), true);
  });

  it("flags warnings and missing values", () => {
    assert.equal(
      strategyNeedsReview(base, base, [
        { severity: "error", code: "missing_value", message: "x" } as never,
      ]),
      true,
    );
  });
});

describe("deriveStrategy", () => {
  it("tailors prompts without requiring review and keeps the base inputs", async () => {
    const { model, prompts, systems } = scriptedModel([
      reply(withPrompt(base, "Draft the spring-sale landing page."), "Only the draft needs focus."),
    ]);
    const result = await deriveStrategy({ baseFlow, inputs, model });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.reviewRequired, false);
    assert.equal(result.rationale, "Only the draft needs focus.");
    assert.deepEqual(result.graph.inputs, base.inputs);
    assert.match(prompts[0]!, /spring sale/);
    assert.match(systems[0]!, /rationale/);
    assert.match(systems[0]!, /verify-delivery/);
  });

  it("requires review when steps are added", async () => {
    const { model } = scriptedModel([reply(withResearch(base))]);
    const result = await deriveStrategy({ baseFlow, inputs, model });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.reviewRequired, true);
    const { steps } = describeStrategySteps(result.baseGraph, result.graph);
    assert.deepEqual(
      steps.map((s) => [s.id, s.change]),
      [
        ["research", "added"],
        ["draft", "same"],
        ["review", "same"],
        ["verify", "same"],
      ],
    );
  });

  it("feeds invariant violations back to the model", async () => {
    const { model, prompts } = scriptedModel([reply(withoutReview(base)), reply(base)]);
    const result = await deriveStrategy({ baseFlow, inputs, model });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.attempts, 2);
    assert.match(prompts[1]!, /human gate "review"/);
  });

  it("falls back when the invariants keep failing", async () => {
    const bad = reply(withoutReview(base));
    const { model, prompts } = scriptedModel([bad, bad, bad, bad]);
    const result = await deriveStrategy({ baseFlow, inputs, model });
    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(prompts.length, 3);
    assert.match(result.reason, /standard steps/);
  });

  it("falls back without a model or when the model fails", async () => {
    const none = await deriveStrategy({ baseFlow, inputs, model: null });
    assert.equal(none.ok, false);
    if (!none.ok) assert.match(none.reason, /No model/);
    const { model } = scriptedModel([new Error("rate limited")]);
    const failed = await deriveStrategy({ baseFlow, inputs, model });
    assert.equal(failed.ok, false);
    if (!failed.ok) assert.match(failed.reason, /rate limited/);
  });

  it("passes reviewer notes to the model", async () => {
    const { model, prompts } = scriptedModel([reply(base)]);
    await deriveStrategy({ baseFlow, inputs, model, notes: "Skip legal" });
    assert.match(prompts[0]!, /Skip legal/);
  });
});

describe("compileStrategy", () => {
  it("runs the strategy's steps with the base flow's original inputs", () => {
    const strategy = {
      id: "fst_abc",
      baseFlowName: baseFlow.name,
      baseInputs: baseFlow.inputs,
      baseGraph: base,
      graph: withResearch(base),
      rationale: "r",
    } as FlowStrategy;
    const compiled = compileStrategy(strategy)!;
    assert.equal(compiled.key, "strategy:fst_abc");
    assert.equal(compiled.entry, "research");
    assert.deepEqual(compiled.inputs, baseFlow.inputs);
    assert.deepEqual(
      compiled.stages.map((s) => s.id),
      ["research", "draft", "review", "verify"],
    );
  });

  it("parses keys and compares inputs", () => {
    assert.equal(parseStrategyKey(strategyFlowKey("fst_1")), "fst_1");
    assert.equal(parseStrategyKey("custom:cfl_1:v1"), null);
    assert.equal(sameInputs({ a: "x ", b: "" }, { a: "x" }), true);
    assert.equal(sameInputs({ a: "x" }, { a: "y" }), false);
  });
});
