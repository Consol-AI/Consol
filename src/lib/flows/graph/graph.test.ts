import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { aiMeetingFlow } from "@/lib/flows/ai-meeting";
import { productManagementFlow } from "@/lib/flows/product-management";
import { softwareDeliveryFlow } from "@/lib/flows/software-delivery";
import { normalizeTransitions, type FlowDefinition } from "@/lib/flows/types";
import {
  availableNodeTypes,
  BUILTIN_NODE_TYPES,
  checkConnection,
  compileGraph,
  createNodeRegistry,
  diffGraphs,
  FLOW_GRAPH_SCHEMA_VERSION,
  graphFromFlowDefinition,
  layoutGraph,
  nodeRegistry,
  parseGraph,
  resolveEntry,
  starterGraph,
  upgradeGraph,
  upgradeGraphSchema,
  validateGraph,
  WORK_PORT,
  type FlowGraph,
  type GraphNode,
  type NodeTypeSpec,
} from "@/lib/flows/graph";
import { describeNodeTypes, graphFromDraft } from "@/lib/flows/graph/draft";

function node(
  id: string,
  type: string,
  config: Record<string, unknown> = {},
  typeVersion = 1,
): GraphNode {
  const spec = nodeRegistry.get(type);
  return {
    id,
    type,
    typeVersion,
    position: { x: 0, y: 0 },
    config: { ...(spec?.defaults ?? {}), ...config },
  };
}

function edge(source: string, sourcePort: string, target: string) {
  return { id: `e-${source}-${sourcePort}`, source, sourcePort, target, targetPort: "in" };
}

const agentConfig = { name: "Spec", rolePrompt: "Write a spec." };
const humanConfig = { name: "Review", responsible: "Lead", approves: "Spec is good" };
const meta = { key: "k", name: "n", description: "" };

/** v2: spec → review; approve unconnected ends the flow; reject loops back. */
function linear(): FlowGraph {
  return {
    schemaVersion: FLOW_GRAPH_SCHEMA_VERSION,
    nodes: [
      node("spec", "stage.agent", agentConfig),
      node("review", "stage.human", humanConfig),
    ],
    edges: [edge("spec", "done", "review"), edge("review", "reject", "spec")],
    entry: "spec",
  };
}

/** The same flow as saved by the v1 editor, with Start and Done nodes. */
function linearV1(): FlowGraph {
  return {
    schemaVersion: 1,
    nodes: [
      node("start", "flow.start", { briefLabel: "Problem", collectRepo: true }),
      node("spec", "stage.agent", agentConfig),
      node("review", "stage.human", humanConfig),
      node("done", "flow.done"),
    ],
    edges: [
      edge("start", "next", "spec"),
      edge("spec", "done", "review"),
      edge("review", "approve", "done"),
      edge("review", "reject", "spec"),
    ],
  };
}

const errors = (graph: FlowGraph, registry = nodeRegistry) =>
  validateGraph(graph, registry).filter((i) => i.severity === "error");

const transitionsOf = (flow: FlowDefinition) =>
  Object.fromEntries(
    flow.stages.map((s) => [
      s.id,
      normalizeTransitions(flow.transitions, s.id)
        .map((t) => `${t.when}->${t.next}`)
        .sort(),
    ]),
  );

describe("validateGraph", () => {
  it("accepts the starter graph and a flow with a human reject loop", () => {
    assert.deepEqual(validateGraph(starterGraph(nodeRegistry), nodeRegistry), []);
    assert.deepEqual(validateGraph(linear(), nodeRegistry), []);
  });

  it("starts new flows with a single Agent step and no Start/Done", () => {
    const graph = starterGraph(nodeRegistry);
    assert.deepEqual(graph.nodes.map((n) => n.type), ["stage.agent"]);
    assert.equal(graph.entry, graph.nodes[0]!.id);
  });

  it("asks for a step when the canvas is empty", () => {
    const issues = errors({ schemaVersion: 2, nodes: [], edges: [] });
    assert.deepEqual(issues.map((i) => i.message), ["Add a step to begin"]);
  });

  it("infers the first step, and requires a choice when ambiguous", () => {
    const graph = linear();
    delete graph.entry;
    // spec has an incoming loop-back edge, review has one from spec: no root.
    assert.ok(errors(graph).some((i) => i.code === "entry"));

    graph.edges = [edge("spec", "done", "review")];
    assert.deepEqual(resolveEntry(graph, nodeRegistry), { ok: true, id: "spec", explicit: false });

    graph.nodes.push(node("other", "stage.agent", { name: "Other", rolePrompt: "x" }));
    const issue = errors(graph).find((i) => i.code === "entry");
    assert.equal(issue?.message, "Choose the first step");

    graph.entry = "other";
    assert.deepEqual(errors(graph), []);
  });

  it("flags a first step that no longer exists", () => {
    const graph = linear();
    graph.entry = "gone";
    assert.ok(errors(graph).some((i) => i.code === "entry"));
  });

  it("flags missing required config as needing input, per field", () => {
    const graph = linear();
    graph.nodes[1]!.config.responsible = "";
    const issue = errors(graph).find((i) => i.code === "missing_value");
    assert.equal(issue?.nodeId, "review");
    assert.equal(issue?.field, "responsible");
  });

  it("validates the flow-level start form settings", () => {
    const graph = linear();
    graph.inputs = { briefLabel: "", briefPlaceholder: "", collectRepo: false };
    const issue = errors(graph).find((i) => i.field === "inputs.briefLabel");
    assert.equal(issue?.code, "missing_value");
  });

  it("rejects invalid select values", () => {
    const graph = linear();
    graph.nodes[0]!.config.agentKey = "nobody";
    assert.ok(errors(graph).some((i) => i.code === "invalid_value" && i.field === "agentKey"));
  });

  it("blocks loops from nodes that don't allow them", () => {
    const graph = linear();
    graph.nodes.push(node("polish", "stage.agent", { name: "Polish", rolePrompt: "Polish." }));
    graph.edges.push(edge("review", "approve", "polish"), edge("polish", "done", "spec"));
    const cycle = errors(graph).find((i) => i.code === "cycle");
    assert.equal(cycle?.edgeId, "e-polish-done");
  });

  it("warns about unreachable nodes and dangling reject ports, unless set to end", () => {
    const graph = linear();
    graph.edges = graph.edges.filter((e) => e.id !== "e-review-reject");
    graph.nodes.push(node("orphan", "stage.agent", { name: "Orphan", rolePrompt: "x" }));
    const issues = validateGraph(graph, nodeRegistry);
    assert.ok(issues.some((i) => i.code === "unreachable" && i.nodeId === "orphan" && i.severity === "warning"));
    assert.ok(issues.some((i) => i.code === "unconnected_output" && i.nodeId === "review" && i.severity === "warning"));
    assert.deepEqual(errors(graph), []);

    graph.nodes[1]!.endPorts = ["reject"];
    assert.equal(
      validateGraph(graph, nodeRegistry).some((i) => i.code === "unconnected_output"),
      false,
    );
  });

  it("does not warn about unconnected success/approve/default outputs", () => {
    const graph: FlowGraph = {
      schemaVersion: 2,
      nodes: [node("build", "stage.script", { name: "Build", path: "coding-agent" })],
      edges: [],
    };
    const issues = validateGraph(graph, nodeRegistry);
    assert.deepEqual(
      issues.map((i) => i.message),
      ["Build: Failure isn't connected — work stops there. Connect it or set it to end the flow."],
    );
  });

  it("reports unknown types and nodes saved by a newer registry version", () => {
    const graph = linear();
    graph.nodes.push(node("mystery", "action.mystery"));
    graph.nodes[0]!.typeVersion = 99;
    const codes = errors(graph).map((i) => i.code);
    assert.ok(codes.includes("unknown_type"));
    assert.ok(codes.includes("newer_version"));
  });
});

describe("checkConnection", () => {
  const graph = linear();

  it("enforces one connection per output port", () => {
    const check = checkConnection(
      graph,
      { source: "spec", sourcePort: "done", target: "spec", targetPort: "in" },
      nodeRegistry,
    );
    assert.equal(check.ok, false);
  });

  it("rejects ports that don't exist", () => {
    const noPort = checkConnection(
      graph,
      { source: "spec", sourcePort: "approve", target: "review", targetPort: "in" },
      nodeRegistry,
    );
    assert.equal(noPort.ok, false);
  });

  it("allows self-loops only on loop-capable nodes", () => {
    const script: FlowGraph = {
      ...graph,
      nodes: [...graph.nodes, node("build", "stage.script", { name: "Build", path: "coding-agent" })],
    };
    assert.equal(
      checkConnection(script, { source: "build", sourcePort: "failure", target: "build", targetPort: "in" }, nodeRegistry).ok,
      true,
    );
    const agentSelf = checkConnection(
      { ...graph, edges: [] },
      { source: "spec", sourcePort: "done", target: "spec", targetPort: "in" },
      nodeRegistry,
    );
    assert.equal(agentSelf.ok, false);
  });
});

describe("compileGraph", () => {
  it("compiles stages, outcomes, unconnected ends, and start inputs", () => {
    const flow = compileGraph(
      linear(),
      { key: "custom:cfl_1:v1", name: "Review loop", description: "" },
      nodeRegistry,
    );
    assert.equal(flow.entry, "spec");
    assert.deepEqual(flow.stages.map((s) => [s.id, s.type]), [
      ["spec", "agent"],
      ["review", "human"],
    ]);
    assert.deepEqual(flow.transitions.review, [
      { next: "done", when: "approve" },
      { next: "spec", when: "reject" },
    ]);
    assert.deepEqual(flow.transitions.spec, [{ next: "review", when: "default" }]);
    assert.deepEqual(flow.inputs.map((f) => f.key), ["title", "brief"]);
  });

  it("compiles HTTP request nodes with method, url, and success/failure routes", () => {
    const graph: FlowGraph = {
      schemaVersion: 2,
      nodes: [
        node("ping", "stage.http", {
          name: "Notify",
          method: "POST",
          url: "https://hooks.example.com/{{brief}}",
          headers: "Content-Type: application/json",
          body: '{"ok":true}',
        }),
        node("after", "stage.agent", { name: "After", rolePrompt: "x" }),
      ],
      edges: [edge("ping", "success", "after")],
      entry: "ping",
    };
    assert.deepEqual(errors(graph), []);
    const flow = compileGraph(graph, meta, nodeRegistry);
    const stage = flow.stages[0];
    assert.equal(stage?.type, "http");
    if (stage?.type !== "http") throw new Error("expected http stage");
    assert.equal(stage.name, "Notify");
    assert.equal(stage.method, "POST");
    assert.equal(stage.url, "https://hooks.example.com/{{brief}}");
    assert.equal(stage.headers, "Content-Type: application/json");
    assert.equal(stage.body, '{"ok":true}');
    // Failure stays unconnected unless the editor marks it as an end port.
    assert.deepEqual(flow.transitions.ping, [{ next: "after", when: "success" }]);
    assert.ok(availableNodeTypes(nodeRegistry).some((s) => s.type === "stage.http"));
  });

  it("ends the flow on an unconnected success, and on failure only when set", () => {
    const graph: FlowGraph = {
      schemaVersion: 2,
      nodes: [node("build", "stage.script", { name: "Build", path: "coding-agent" })],
      edges: [],
    };
    assert.deepEqual(compileGraph(graph, meta, nodeRegistry).transitions.build, [
      { next: "done", when: "success" },
    ]);
    graph.nodes[0]!.endPorts = ["failure"];
    assert.deepEqual(compileGraph(graph, meta, nodeRegistry).transitions.build, [
      { next: "done", when: "success" },
      { next: "done", when: "failure" },
    ]);
  });

  it("refuses to compile invalid graphs", () => {
    const graph = linear();
    graph.nodes[0]!.config.rolePrompt = "";
    assert.throws(() => compileGraph(graph, meta, nodeRegistry));
  });

  it("refuses to compile when the first step is ambiguous", () => {
    const graph = linear();
    delete graph.entry;
    assert.throws(() => compileGraph(graph, meta, nodeRegistry), /first step/);
  });

  it("compiles an AI meeting node to a human stage with kind meeting", () => {
    const graph: FlowGraph = {
      schemaVersion: 2,
      nodes: [
        node("brief", "stage.agent", {
          name: "Prepare",
          rolePrompt: "Brief the meeting.",
          agentKey: "forge",
          allowedTools: ["read_work_item"],
        }),
        node("meet", "stage.meeting", {
          name: "Review meeting",
          responsible: "You",
          approves: "Ready to ship",
          agenda: "Present and decide",
        }),
      ],
      edges: [
        edge("brief", "done", "meet"),
        // approve left unconnected → ends the flow
        edge("meet", "reject", "brief"),
      ],
      entry: "brief",
    };
    assert.deepEqual(errors(graph), []);
    const flow = compileGraph(graph, meta, nodeRegistry);
    const meet = flow.stages.find((stage) => stage.id === "meet");
    assert.equal(meet?.type, "human");
    if (meet?.type !== "human") throw new Error("expected human stage");
    assert.equal(meet.kind, "meeting");
    assert.equal(meet.agenda, "Present and decide");
    assert.deepEqual(flow.transitions.meet, [
      { next: "done", when: "approve" },
      { next: "brief", when: "reject" },
    ]);
  });

  for (const template of [softwareDeliveryFlow, productManagementFlow, aiMeetingFlow]) {
    it(`round-trips the ${template.key} template through the graph format`, () => {
      const graph = graphFromFlowDefinition(template, nodeRegistry);
      assert.equal(graph.nodes.some((n) => nodeRegistry.get(n.type)?.deprecated), false);
      assert.deepEqual(errors(graph), []);
      const compiled = compileGraph(graph, meta, nodeRegistry);
      assert.equal(compiled.entry, template.entry);
      assert.deepEqual(
        compiled.stages.map((s) => s.id),
        template.stages.map((s) => s.id),
      );
      for (const stage of template.stages) {
        if (stage.type === "human" && stage.kind === "meeting") {
          assert.equal(
            graph.nodes.find((n) => n.id === stage.id)?.type,
            "stage.meeting",
          );
          const compiledStage = compiled.stages.find((s) => s.id === stage.id);
          assert.equal(compiledStage?.type, "human");
          if (compiledStage?.type === "human") {
            assert.equal(compiledStage.kind, "meeting");
            assert.equal(compiledStage.agenda, stage.agenda);
          }
        }
        const expected = normalizeTransitions(template.transitions, stage.id).map(
          (t) => `${t.when === "done" ? "default" : t.when}->${t.next}`,
        );
        const actual = normalizeTransitions(compiled.transitions, stage.id).map(
          (t) => `${t.when}->${t.next}`,
        );
        // Every template transition survives; an agent stage with no edges
        // gains an explicit default → done (the runtime already did that).
        for (const transition of expected) {
          assert.ok(actual.includes(transition), `${stage.id}: ${transition}`);
        }
        for (const extra of actual.filter((t) => !expected.includes(t))) {
          assert.equal(extra, "default->done", `${stage.id}: ${extra}`);
        }
      }
      assert.deepEqual(
        compiled.inputs.map((f) => f.key).includes("repo"),
        template.inputs.some((f) => f.key === "repo"),
      );
    });
  }
});

describe("v1 graphs (Start/Done nodes)", () => {
  it("upgrade on read: inputs from Start, entry from Start's target, no Start/Done", () => {
    const upgraded = parseGraph(JSON.stringify(linearV1()));
    assert.equal(upgraded.schemaVersion, FLOW_GRAPH_SCHEMA_VERSION);
    assert.deepEqual(upgraded.nodes.map((n) => n.id), ["spec", "review"]);
    assert.deepEqual(upgraded.edges.map((e) => e.id), ["e-spec-done", "e-review-reject"]);
    assert.equal(upgraded.entry, "spec");
    assert.deepEqual(upgraded.inputs, {
      briefLabel: "Problem",
      briefPlaceholder: "Context, constraints, and desired outcome",
      collectRepo: true,
    });
  });

  it("compile to the same entry, inputs and transitions as before", () => {
    // Expected output of the v1 compiler for linearV1(), captured verbatim.
    const flow = compileGraph(linearV1(), meta, nodeRegistry);
    assert.equal(flow.entry, "spec");
    assert.deepEqual(flow.transitions, {
      spec: [{ next: "review", when: "default" }],
      review: [
        { next: "done", when: "approve" },
        { next: "spec", when: "reject" },
      ],
    });
    assert.deepEqual(flow.inputs, [
      { key: "title", label: "Title", type: "string", required: true, placeholder: "What should this flow deliver?" },
      { key: "brief", label: "Problem", type: "text", required: true, placeholder: "Context, constraints, and desired outcome" },
      { key: "repo", label: "Repository", type: "string", required: false, placeholder: "owner/repo" },
    ]);
    // Upgraded-then-compiled matches compiled-from-v1.
    assert.deepEqual(
      compileGraph(parseGraph(linearV1()), meta, nodeRegistry),
      flow,
    );
  });

  it("keep failure → Done finishing the flow", () => {
    const graph: FlowGraph = {
      schemaVersion: 1,
      nodes: [
        node("start", "flow.start"),
        node("build", "stage.script", { name: "Build", path: "coding-agent" }),
        node("fix", "stage.agent", { name: "Fix", rolePrompt: "Fix it." }),
        node("done", "flow.done"),
      ],
      edges: [
        edge("start", "next", "build"),
        edge("build", "success", "fix"),
        edge("build", "failure", "done"),
        edge("fix", "done", "done"),
      ],
    };
    const upgraded = upgradeGraphSchema(graph);
    assert.deepEqual(upgraded.nodes.find((n) => n.id === "build")!.endPorts, ["failure"]);
    const flow = compileGraph(graph, meta, nodeRegistry);
    assert.equal(flow.entry, "build");
    assert.deepEqual(transitionsOf(flow), {
      build: ["failure->done", "success->fix"],
      fix: ["default->done"],
    });
    assert.deepEqual(validateGraph(upgraded, nodeRegistry), []);
  });

  it("are idempotent to upgrade and survive a save round-trip", () => {
    const once = upgradeGraph(linearV1(), nodeRegistry);
    assert.deepEqual(upgradeGraph(once, nodeRegistry), once);
    assert.deepEqual(parseGraph(JSON.stringify(once)), once);
  });
});

describe("extensibility", () => {
  // AC14: a node type added only through a registry entry works across the
  // palette data, config validation, connection checks, compile, and drafter.
  const notify: NodeTypeSpec = {
    type: "action.notify",
    version: 2,
    label: "Notify",
    category: "Actions",
    icon: "bell",
    description: "Send a notification",
    role: "step",
    inputs: [{ id: "in", label: "In", dataType: WORK_PORT }],
    outputs: [
      { id: "sent", label: "Sent", dataType: WORK_PORT, outcome: "success", max: 1 },
      { id: "log", label: "Log", dataType: "log", outcome: "default" },
    ],
    fields: [
      { key: "name", label: "Name", kind: "string", required: true },
      {
        key: "channel",
        label: "Channel",
        kind: "select",
        required: true,
        options: [
          { value: "slack", label: "Slack" },
          { value: "email", label: "Email" },
        ],
      },
    ],
    defaults: { name: "Notify", channel: "" },
    migrate: (config, from) =>
      from < 2 ? { ...config, channel: config.target ?? "" } : config,
    toStage: ({ node, name }) => ({
      id: node.id,
      type: "script",
      name,
      path: `notify-${String(node.config.channel)}`,
    }),
  };
  const registry = createNodeRegistry([...BUILTIN_NODE_TYPES, notify]);

  function withNotify(channel: string): FlowGraph {
    return {
      schemaVersion: 2,
      nodes: [
        { id: "ping", type: "action.notify", typeVersion: 2, position: { x: 0, y: 0 }, config: { name: "Ping", channel } },
        node("after", "stage.agent", { name: "After", rolePrompt: "x" }),
      ],
      edges: [edge("ping", "sent", "after")],
    };
  }

  it("is listed with its category for the palette, without deprecated types", () => {
    const types = availableNodeTypes(registry).map((s) => s.type);
    assert.ok(types.includes("action.notify"));
    assert.equal(types.includes("flow.start"), false);
    assert.equal(types.includes("flow.done"), false);
  });

  it("validates its config from the field schema", () => {
    assert.deepEqual(errors(withNotify("slack"), registry), []);
    assert.ok(errors(withNotify(""), registry).some((i) => i.field === "channel"));
    assert.ok(errors(withNotify("pager"), registry).some((i) => i.code === "invalid_value"));
  });

  it("enforces its port data types", () => {
    const check = checkConnection(
      withNotify("slack"),
      { source: "ping", sourcePort: "log", target: "after", targetPort: "in" },
      registry,
    );
    assert.equal(check.ok ? null : check.code, "type_mismatch");
  });

  it("compiles through its own stage mapping", () => {
    const flow = compileGraph(withNotify("slack"), meta, registry);
    assert.equal(flow.entry, "ping");
    assert.deepEqual(flow.stages[0], { id: "ping", type: "script", name: "Ping", path: "notify-slack" });
    // The non-work "log" port never routes work, connected or not.
    assert.deepEqual(flow.transitions.ping, [{ next: "after", when: "success" }]);
  });

  it("is offered to and accepted from the AI drafter, which never offers Start/Done", () => {
    const catalog = describeNodeTypes(registry);
    assert.match(catalog, /action\.notify/);
    assert.doesNotMatch(catalog, /flow\.start|flow\.done/);
    const graph = graphFromDraft(
      {
        entry: "ping",
        nodes: [{ id: "ping", type: "action.notify", config: { name: "Ping", channel: "email", bogus: 1 } }],
        edges: [],
      },
      registry,
    );
    assert.deepEqual(errors(graph, registry), []);
    assert.equal(graph.entry, "ping");
    assert.deepEqual(graph.nodes[0]!.config, { name: "Ping", channel: "email" });
  });

  it("folds Start/Done out of drafts that still use them", () => {
    const graph = graphFromDraft(
      {
        nodes: [
          { id: "start", type: "flow.start", config: {} },
          { id: "ping", type: "action.notify", config: { name: "Ping", channel: "email" } },
          { id: "done", type: "flow.done" },
        ],
        edges: [
          { source: "start", sourcePort: "next", target: "ping" },
          { source: "ping", sourcePort: "sent", target: "done" },
        ],
      },
      registry,
    );
    assert.deepEqual(graph.nodes.map((n) => n.id), ["ping"]);
    assert.equal(graph.entry, "ping");
    assert.deepEqual(errors(graph, registry), []);
  });

  it("upgrades flows saved under an older node version", () => {
    const old = withNotify("");
    old.nodes[0] = { ...old.nodes[0]!, typeVersion: 1, config: { name: "Ping", target: "slack" } };
    const upgraded = upgradeGraph(old, registry);
    assert.equal(upgraded.nodes[0]!.typeVersion, 2);
    assert.equal(upgraded.nodes[0]!.config.channel, "slack");
    assert.deepEqual(errors(upgraded, registry), []);
  });
});

describe("layout, diff, parse", () => {
  it("lays nodes out left to right, ignoring loop-back edges", () => {
    const graph = linear();
    graph.nodes.push(node("ship", "stage.agent", { name: "Ship", rolePrompt: "x" }));
    graph.edges.push(edge("review", "approve", "ship"));
    const positions = layoutGraph(graph, "spec");
    assert.ok(positions.spec!.x < positions.review!.x);
    assert.ok(positions.review!.x < positions.ship!.x);
  });

  it("diffs added, removed, and changed nodes (including end ports)", () => {
    const before = linear();
    const after = linear();
    after.nodes = after.nodes.filter((n) => n.id !== "review");
    after.nodes[0] = { ...after.nodes[0]!, config: { ...after.nodes[0]!.config, name: "Spec v2" } };
    after.nodes.push(node("retry", "stage.script", { name: "Retry", path: "coding-agent" }));
    after.nodes[0] = { ...after.nodes[0]!, position: { x: 500, y: 500 } };
    const diff = diffGraphs(before, after);
    assert.deepEqual(diff.addedNodes, ["retry"]);
    assert.deepEqual(diff.removedNodes, ["review"]);
    assert.deepEqual(diff.changedNodes, ["spec"]);

    const ended = linear();
    ended.nodes[1] = { ...ended.nodes[1]!, endPorts: ["reject"] };
    assert.deepEqual(diffGraphs(linear(), ended).changedNodes, ["review"]);
  });

  it("parses stored definitions defensively", () => {
    const parsed = parseGraph(
      JSON.stringify({
        nodes: [{ id: "a", type: "stage.agent", endPorts: ["x", 3] }, { nope: true }],
        edges: [{ id: "x" }],
        entry: 4,
      }),
    );
    assert.equal(parsed.nodes.length, 1);
    assert.equal(parsed.nodes[0]!.typeVersion, 1);
    assert.deepEqual(parsed.nodes[0]!.endPorts, ["x"]);
    assert.deepEqual(parsed.edges, []);
    assert.equal(parsed.entry, undefined);
  });

  it("keeps a valid triggerLayout and drops malformed entries", () => {
    const parsed = parseGraph({
      ...linear(),
      triggerLayout: {
        manual: { x: -300.4, y: 10 },
        ftr_abc: { x: 5, y: 6 },
        "bad key!": { x: 1, y: 1 },
        missingY: { x: 1 },
        notNumbers: { x: "1", y: "2" },
        infinite: { x: Infinity, y: 0 },
        nullish: null,
      },
    });
    assert.deepEqual(parsed.triggerLayout, {
      manual: { x: -300, y: 10 },
      ftr_abc: { x: 5, y: 6 },
    });
    for (const junk of [[1, 2], "layout", 7, null, { a: null }]) {
      assert.equal(parseGraph({ ...linear(), triggerLayout: junk }).triggerLayout, undefined);
    }
  });

  it("ignores triggerLayout when validating and compiling", () => {
    const meta = { key: "custom:cfl_1:v1", name: "Review loop", description: "" };
    const withLayout: FlowGraph = {
      ...linear(),
      triggerLayout: { manual: { x: -300, y: 0 }, ftr_1: { x: -300, y: 120 } },
    };
    assert.deepEqual(validateGraph(withLayout, nodeRegistry), validateGraph(linear(), nodeRegistry));
    assert.deepEqual(
      compileGraph(withLayout, meta, nodeRegistry),
      compileGraph(linear(), meta, nodeRegistry),
    );
  });

  it("keeps triggerLayout when upgrading a v1 graph", () => {
    const layout = { manual: { x: 1, y: 2 } };
    assert.deepEqual(parseGraph({ ...linearV1(), triggerLayout: layout }).triggerLayout, layout);
  });
});
