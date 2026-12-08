import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildForgeSystemPrompt, mockAssistantReply } from "@/lib/ai";
import { listFlows } from "@/lib/flows";
import {
  analyzeFlowDefinition,
  formatFlowDefinitionForPrompt,
  formatRegisteredFlowsForPrompt,
  messageAsksToReviewFlows,
  selectFlowsForReview,
} from "@/lib/flows/catalog-prompt";
import {
  normalizeTransitions,
  type FlowDefinition,
  type FlowStage,
} from "@/lib/flows/types";

const REGISTERED_KEYS = [
  "product-management",
  "software-delivery",
  "design",
  "data-analysis",
];

function loopBack(flow: FlowDefinition, fromId: string, toId: string): boolean {
  if (toId === "done") return false;
  if (toId === fromId) return true;
  const from = flow.stages.findIndex((stage) => stage.id === fromId);
  const to = flow.stages.findIndex((stage) => stage.id === toId);
  if (from < 0 || to < 0) return false;
  return to < from;
}

function sampleFlow(stages: FlowStage[], transitions: FlowDefinition["transitions"]): FlowDefinition {
  return {
    key: "sample-flow",
    name: "Sample flow",
    description: "A definition that exists only in this test.",
    domain: "test",
    entry: stages[0]!.id,
    stages,
    transitions,
    inputs: [],
  };
}

describe("registered flow catalog for Forge", () => {
  it("loads the built-in flows from the registry", () => {
    const keys = listFlows().map((flow) => flow.key);
    for (const key of REGISTERED_KEYS) {
      assert.ok(keys.includes(key), key);
    }
  });

  it("exposes every registered stage, gate, owner, and loop-back from the live config", () => {
    const catalog = formatRegisteredFlowsForPrompt();
    assert.match(catalog, /^Registered flows:/);

    for (const flow of listFlows()) {
      const text = formatFlowDefinitionForPrompt(flow);
      assert.ok(catalog.includes(text), flow.key);
      assert.ok(text.includes(`${flow.key} — ${flow.name}`));
      assert.ok(text.includes(flow.description));
      assert.ok(text.includes(`Entry: ${flow.entry}.`));

      for (const stage of flow.stages) {
        assert.ok(text.includes(stage.id), `${flow.key} ${stage.id}`);
        assert.ok(text.includes(stage.name));
        if (stage.type === "human") {
          assert.ok(text.includes(stage.responsible));
          assert.ok(text.includes(stage.approves));
          if (stage.kind === "meeting") {
            assert.match(text, /AI meeting/);
          } else {
            assert.match(text, /human gate/);
          }
        }
        if (stage.type === "agent") {
          assert.ok(text.includes(stage.agentKey ?? "forge"));
          for (const tool of stage.allowedTools) {
            assert.ok(text.includes(tool));
          }
        }
        if (stage.type === "script") {
          if (stage.path) assert.ok(text.includes(stage.path));
          if (stage.agent) assert.ok(text.includes(`coding agent ${stage.agent}`));
        }
        if (stage.type === "http") {
          assert.ok(text.includes(stage.method));
          assert.ok(text.includes(stage.url));
        }
      }

      const lines = text.split("\n");
      let sawLoop = false;
      for (const stage of flow.stages) {
        for (const edge of normalizeTransitions(flow.transitions, stage.id)) {
          const line = lines.find((entry) =>
            entry.startsWith(`- ${stage.id} → ${edge.next} (${edge.when})`),
          );
          assert.ok(line, `${flow.key} ${stage.id} → ${edge.next} (${edge.when})`);
          const loop = loopBack(flow, stage.id, edge.next);
          assert.equal(line.includes("[loop back]"), loop, line);
          sawLoop = sawLoop || loop;
        }
      }

      const signals = text.slice(text.indexOf("Review signals:"));
      if (sawLoop) {
        assert.match(signals, /loops back to|retries itself/);
      } else {
        assert.match(signals, /No reject or retry loop/);
      }
      const humans = flow.stages.filter((stage) => stage.type === "human");
      if (humans.length >= 2) {
        assert.match(
          signals,
          new RegExp(`${humans.length} human gates(?: / AI meetings)?`),
        );
      }
    }
  });

  it("follows the definition it is given instead of a hardcoded catalog", () => {
    const flow = sampleFlow(
      [
        {
          id: "uniq-draft-step",
          type: "agent",
          name: "Draft uniquely",
          agentKey: "scout",
          rolePrompt: "Draft.",
          allowedTools: ["search_context"],
        },
        {
          id: "uniq-gate-step",
          type: "human",
          name: "Unique gate",
          responsible: "Pat Example",
          approves: "Unique approval phrase",
        },
        {
          id: "uniq-check-step",
          type: "http",
          name: "Unique check",
          method: "POST",
          url: "https://example.test/uniq-hook",
        },
      ],
      {
        "uniq-draft-step": "uniq-gate-step",
        "uniq-gate-step": [
          { next: "uniq-check-step", when: "approve" },
          { next: "uniq-draft-step", when: "reject" },
        ],
        "uniq-check-step": [
          { next: "done", when: "success" },
          { next: "uniq-check-step", when: "failure" },
        ],
      },
    );

    const text = formatFlowDefinitionForPrompt(flow);
    assert.ok(text.includes("uniq-draft-step"));
    assert.ok(text.includes("Pat Example"));
    assert.ok(text.includes("Unique approval phrase"));
    assert.ok(text.includes("https://example.test/uniq-hook"));
    assert.ok(text.includes("uniq-gate-step → uniq-draft-step (reject) [loop back]"));
    assert.ok(text.includes("uniq-check-step → uniq-check-step (failure) [loop back]"));
    assert.ok(text.includes("loops back to Draft uniquely (uniq-draft-step) on reject"));
    assert.ok(text.includes("Unique check (uniq-check-step) retries itself on failure"));
    assert.equal(text.includes("software-delivery"), false);

    const prompt = buildForgeSystemPrompt({
      workspaceBrief: "Open work — 0 need you, 0 failed, 0 with agents:\n- No open work items.",
      contextLabel: "your factory floor",
      flows: [flow],
    });
    assert.ok(prompt.includes("uniq-draft-step"));
    assert.ok(prompt.includes("Pat Example"));
    assert.equal(prompt.includes("### software-delivery"), false);
    assert.equal(prompt.includes("spec-approve"), false);
    assert.match(prompt, /review software-delivery unless/);
    assert.match(prompt, /do not ask the user to paste/i);
    assert.match(prompt, /Open work — 0 need you/);
  });

  it("puts the live catalog in Forge's system prompt", () => {
    const prompt = buildForgeSystemPrompt({
      workspaceBrief: "Open work — 1 need you, 0 failed, 2 with agents:\n- [needs you] Footer · Software delivery · Approve spec",
      contextLabel: "your factory floor",
    });
    assert.match(prompt, /You are Forge, the AI coordinator/);
    assert.match(prompt, /Workspace brief:/);
    assert.match(prompt, /Footer/);
    assert.match(prompt, /do not ask the user to paste/i);
    assert.match(prompt, /development flow/i);

    for (const flow of listFlows()) {
      assert.ok(prompt.includes(formatFlowDefinitionForPrompt(flow)), flow.key);
    }

    const scoped = buildForgeSystemPrompt({
      contextLabel: "Footer link",
      stageNames: ["Spec", "Approve spec"],
    });
    assert.match(scoped, /Current context: Footer link/);
    assert.match(scoped, /Lifecycle stages: Spec → Approve spec/);
    assert.ok(scoped.includes(formatRegisteredFlowsForPrompt()));
  });
});

describe("asking Forge to review a flow", () => {
  it("recognizes a review of the steps and ignores open-work questions", () => {
    assert.equal(messageAsksToReviewFlows("Is the development flow efficient?"), true);
    assert.equal(messageAsksToReviewFlows("Look at the flow steps themselves"), true);
    assert.equal(messageAsksToReviewFlows("Review the design flow"), true);
    assert.equal(messageAsksToReviewFlows("Summarize open work across flows"), false);
    assert.equal(messageAsksToReviewFlows("What needs my decision today?"), false);

    const flows = listFlows();
    assert.deepEqual(
      selectFlowsForReview("Is the development flow efficient?", flows).map((flow) => flow.key),
      ["software-delivery"],
    );
    assert.deepEqual(
      selectFlowsForReview("Review the design flow", flows).map((flow) => flow.key),
      ["design"],
    );
    assert.deepEqual(
      selectFlowsForReview("Look at the flow steps themselves", flows).map((flow) => flow.key),
      flows.map((flow) => flow.key),
    );
  });

  it("reviews the development flow from its registered definition", () => {
    const reply = mockAssistantReply({
      userMessage: "Is the development flow efficient?",
      contextLabel: "your factory floor",
      workspaceBrief: "Open work — 0 need you, 0 failed, 0 with agents:\n- No open work items.",
    });
    const delivery = listFlows().find((flow) => flow.key === "software-delivery");
    assert.ok(delivery);
    for (const stage of delivery.stages) {
      assert.ok(reply.includes(stage.id), stage.id);
      if (stage.type === "human") {
        assert.ok(reply.includes(stage.responsible));
        assert.ok(reply.includes(stage.approves));
      }
    }
    assert.match(reply, /spec-approve → spec \(reject\) \[loop back\]/);
    assert.match(reply, /build → build \(failure\) \[loop back\]/);
    assert.match(reply, /2 human gates/);
    assert.match(reply, /software-delivery/);
    assert.doesNotMatch(reply, /paste/i);
    assert.doesNotMatch(reply, /No open work items/);
    assert.match(reply, /Other registered flows:/);
    for (const key of ["product-management", "design", "data-analysis"]) {
      assert.ok(reply.includes(key), key);
    }
  });

  it("lists every registered flow when asked to look at the steps", () => {
    const reply = mockAssistantReply({
      userMessage: "Look at the flow steps themselves",
      contextLabel: "your factory floor",
      workspaceBrief: "Open work — 0 need you, 0 failed, 0 with agents:\n- No open work items.",
    });
    for (const flow of listFlows()) {
      for (const stage of flow.stages) {
        assert.ok(reply.includes(stage.id), `${flow.key} ${stage.id}`);
      }
    }
    assert.doesNotMatch(reply, /paste/i);
    assert.doesNotMatch(reply, /No open work items/);
  });

  it("keeps ordinary workspace replies on the open-work brief", () => {
    const reply = mockAssistantReply({
      userMessage: "Summarize open work across flows",
      contextLabel: "your factory floor",
      workspaceBrief: "Open work — 0 need you, 0 failed, 0 with agents:\n- No open work items.",
    });
    assert.match(reply, /No open work items/);
    assert.equal(reply.includes("spec-approve"), false);
    assert.equal(reply.includes("Registered flows:"), false);
  });
});

describe("analyzeFlowDefinition", () => {
  it("reads gates, missing failure paths, and parallel exits from the definition", () => {
    const flow = sampleFlow(
      [
        {
          id: "ask",
          type: "agent",
          name: "Ask",
          rolePrompt: "Ask.",
          allowedTools: [],
        },
        {
          id: "ping",
          type: "http",
          name: "Ping",
          method: "GET",
          url: "https://example.test/ping",
        },
      ],
      {
        ask: [
          { next: "ping", when: "default" },
          { next: "ping", when: "success" },
        ],
        ping: "done",
      },
    );
    const notes = analyzeFlowDefinition(flow);
    assert.ok(notes.some((note) => note.includes("No human gate")));
    assert.ok(notes.some((note) => note.includes("Ping (ping) has no failure path")));
    assert.ok(notes.some((note) => note.includes("No reject or retry loop")));
    assert.equal(
      notes.some((note) => note.includes("strictly sequential")),
      false,
    );
  });
});
