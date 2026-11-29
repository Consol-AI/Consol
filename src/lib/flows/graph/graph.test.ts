import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { softwareDeliveryFlow } from "@/lib/flows/software-delivery";
import { normalizeTransitions } from "@/lib/flows/types";
import {
  BUILTIN_NODE_TYPES,
  checkConnection,
  compileGraph,
  createNodeRegistry,
  diffGraphs,
  graphFromFlowDefinition,
  layoutGraph,
  nodeRegistry,
  parseGraph,
  starterGraph,
  upgradeGraph,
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

function linear(): FlowGraph {
  return {
    schemaVersion: 1,
    nodes: [
      node("start", "flow.start"),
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

describe("validateGraph", () => {
  it("accepts the starter graph and a flow with a human reject loop", () => {
    assert.deepEqual(errors(starterGraph(nodeRegistry)), []);
    assert.deepEqual(validateGraph(linear(), nodeRegistry), []);
  });

  it("requires exactly one Start node", () => {
    const graph = linear();
    graph.nodes = graph.nodes.filter((n) => n.id !== "start");
    graph.edges = graph.edges.filter((e) => e.source !== "start");
    assert.ok(errors(graph).some((i) => i.code === "trigger_count"));
  });

  it("flags missing required config as needing input, per field", () => {
    const graph = linear();
    graph.nodes[2]!.config.responsible = "";
    const issue = errors(graph).find((i) => i.code === "missing_value");
    assert.equal(issue?.nodeId, "review");
    assert.equal(issue?.field, "responsible");
  });

  it("rejects invalid select values", () => {
    const graph = linear();
    graph.nodes[1]!.config.agentKey = "nobody";
    assert.ok(errors(graph).some((i) => i.code === "invalid_value" && i.field === "agentKey"));
  });

  it("blocks loops from nodes that don't allow them", () => {
    const graph = linear();
    graph.edges = graph.edges.filter((e) => e.id !== "e-review-approve");
    graph.nodes.push(node("polish", "stage.agent", { name: "Polish", rolePrompt: "Polish." }));
    graph.edges.push(edge("review", "approve", "polish"), edge("polish", "done", "spec"));
    const cycle = errors(graph).find((i) => i.code === "cycle");
    assert.equal(cycle?.edgeId, "e-polish-done");
  });

  it("warns about unreachable nodes and dangling reject ports", () => {
    const graph = linear();
    graph.edges = graph.edges.filter((e) => e.id !== "e-review-reject");
    graph.nodes.push(node("orphan", "stage.agent", { name: "Orphan", rolePrompt: "x" }));
    const issues = validateGraph(graph, nodeRegistry);
    assert.ok(issues.some((i) => i.code === "unreachable" && i.nodeId === "orphan" && i.severity === "warning"));
    assert.ok(issues.some((i) => i.code === "unconnected_output" && i.nodeId === "review" && i.severity === "warning"));
    assert.deepEqual(errors(graph), []);
  });

  it("reports unknown types and nodes saved by a newer registry version", () => {
    const graph = linear();
    graph.nodes.push(node("mystery", "action.mystery"));
    graph.nodes[1]!.typeVersion = 99;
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
      { source: "spec", sourcePort: "done", target: "done", targetPort: "in" },
      nodeRegistry,
    );
    assert.equal(check.ok, false);
    assert.equal(check.ok ? null : check.code, "port_limit");
  });

  it("rejects ports that don't exist and inputs on the Start node", () => {
    const noPort = checkConnection(
      graph,
      { source: "spec", sourcePort: "approve", target: "review", targetPort: "in" },
      nodeRegistry,
    );
    const intoStart = checkConnection(
      graph,
      { source: "review", sourcePort: "reject", target: "start", targetPort: "in" },
      nodeRegistry,
    );
    assert.equal(noPort.ok, false);
    assert.equal(intoStart.ok, false);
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
  it("compiles stages, outcomes, terminal edges, and start inputs", () => {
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

  it("refuses to compile invalid graphs", () => {
    const graph = linear();
    graph.nodes[1]!.config.rolePrompt = "";
    assert.throws(() => compileGraph(graph, { key: "k", name: "n", description: "" }, nodeRegistry));
  });

  it("round-trips a built-in template through the graph format", () => {
    const graph = graphFromFlowDefinition(softwareDeliveryFlow, nodeRegistry);
    assert.deepEqual(errors(graph), []);
    const compiled = compileGraph(
      graph,
      { key: "k", name: "n", description: "" },
      nodeRegistry,
    );
    assert.equal(compiled.entry, softwareDeliveryFlow.entry);
    assert.deepEqual(
      compiled.stages.map((s) => s.id),
      softwareDeliveryFlow.stages.map((s) => s.id),
    );
    for (const stage of softwareDeliveryFlow.stages) {
      const expected = normalizeTransitions(softwareDeliveryFlow.transitions, stage.id);
      const actual = normalizeTransitions(compiled.transitions, stage.id);
      assert.deepEqual(
        actual.map((t) => `${t.when}->${t.next}`).sort(),
        expected.map((t) => `${t.when}->${t.next}`).sort(),
        stage.id,
      );
    }
    assert.ok(compiled.inputs.some((f) => f.key === "repo"));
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
      { id: "sent", label: "Sent", dataType: WORK_PORT, outcome: "success", max: 1, required: true },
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
      schemaVersion: 1,
      nodes: [
        node("start", "flow.start"),
        { id: "ping", type: "action.notify", typeVersion: 2, position: { x: 0, y: 0 }, config: { name: "Ping", channel } },
        node("done", "flow.done"),
      ],
      edges: [edge("start", "next", "ping"), edge("ping", "sent", "done")],
    };
  }

  it("is listed with its category for the palette", () => {
    assert.ok(registry.list().some((s) => s.type === "action.notify" && s.category === "Actions"));
  });

  it("validates its config from the field schema", () => {
    assert.deepEqual(errors(withNotify("slack"), registry), []);
    assert.ok(errors(withNotify(""), registry).some((i) => i.field === "channel"));
    assert.ok(errors(withNotify("pager"), registry).some((i) => i.code === "invalid_value"));
  });

  it("enforces its port data types", () => {
    const check = checkConnection(
      withNotify("slack"),
      { source: "ping", sourcePort: "log", target: "done", targetPort: "in" },
      registry,
    );
    assert.equal(check.ok ? null : check.code, "type_mismatch");
  });

  it("compiles through its own stage mapping", () => {
    const flow = compileGraph(withNotify("slack"), { key: "k", name: "n", description: "" }, registry);
    assert.deepEqual(flow.stages[0], { id: "ping", type: "script", name: "Ping", path: "notify-slack" });
    assert.deepEqual(flow.transitions.ping, [{ next: "done", when: "success" }]);
  });

  it("is offered to and accepted from the AI drafter", () => {
    assert.match(describeNodeTypes(registry), /action\.notify/);
    const graph = graphFromDraft(
      {
        nodes: [
          { id: "start", type: "flow.start", config: {} },
          { id: "ping", type: "action.notify", config: { name: "Ping", channel: "email", bogus: 1 } },
          { id: "done", type: "flow.done" },
        ],
        edges: [
          { source: "start", sourcePort: "next", target: "ping" },
          { source: "ping", sourcePort: "sent", target: "done" },
        ],
      },
      registry,
    );
    assert.deepEqual(errors(graph, registry), []);
    assert.deepEqual(graph.nodes[1]!.config, { name: "Ping", channel: "email" });
  });

  it("upgrades flows saved under an older node version", () => {
    const old = withNotify("");
    old.nodes[1] = { ...old.nodes[1]!, typeVersion: 1, config: { name: "Ping", target: "slack" } };
    const upgraded = upgradeGraph(old, registry);
    assert.equal(upgraded.nodes[1]!.typeVersion, 2);
    assert.equal(upgraded.nodes[1]!.config.channel, "slack");
    assert.deepEqual(errors(upgraded, registry), []);
  });
});

describe("layout, diff, parse", () => {
  it("lays nodes out left to right, ignoring loop-back edges", () => {
    const positions = layoutGraph(linear(), "start");
    assert.ok(positions.start!.x < positions.spec!.x);
    assert.ok(positions.spec!.x < positions.review!.x);
    assert.ok(positions.review!.x < positions.done!.x);
  });

  it("diffs added, removed, and changed nodes", () => {
    const before = linear();
    const after = linear();
    after.nodes = after.nodes.filter((n) => n.id !== "review");
    after.nodes[1] = { ...after.nodes[1]!, config: { ...after.nodes[1]!.config, name: "Spec v2" } };
    after.nodes.push(node("retry", "stage.script", { name: "Retry", path: "coding-agent" }));
    after.nodes[0] = { ...after.nodes[0]!, position: { x: 500, y: 500 } };
    const diff = diffGraphs(before, after);
    assert.deepEqual(diff.addedNodes, ["retry"]);
    assert.deepEqual(diff.removedNodes, ["review"]);
    assert.deepEqual(diff.changedNodes, ["spec"]);
  });

  it("parses stored definitions defensively", () => {
    const parsed = parseGraph(
      JSON.stringify({ nodes: [{ id: "a", type: "flow.start" }, { nope: true }], edges: [{ id: "x" }] }),
    );
    assert.equal(parsed.nodes.length, 1);
    assert.equal(parsed.nodes[0]!.typeVersion, 1);
    assert.deepEqual(parsed.edges, []);
  });
});
