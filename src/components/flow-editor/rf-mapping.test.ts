import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildTriggerElements,
  elementsToGraph,
  graphToElements,
  TRIGGER_COLUMN_OFFSET,
  TRIGGER_NODE_TYPE,
  TRIGGER_ROW_GAP,
  triggerNodeId,
  type CanvasNode,
} from "@/components/flow-editor/rf-mapping";
import { nodeRegistry, starterGraph } from "@/lib/flows/graph";
import type { FlowTriggerSummary } from "@/lib/flows/triggers";

function trigger(
  id: string,
  kind: "api" | "schedule",
  overrides: Partial<FlowTriggerSummary> = {},
): FlowTriggerSummary {
  return {
    id,
    organizationId: "org_1",
    flowKey: "custom:cfl_1",
    kind,
    name: id,
    enabled: true,
    config:
      kind === "schedule"
        ? { cron: "0 9 * * 1-5", timezone: "UTC", inputs: { title: "t", brief: "", repo: "" } }
        : {},
    createdBy: "user",
    lastFiredAt: null,
    nextRunAt: null,
    lastError: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    hasToken: kind === "api",
    events: [],
    ...overrides,
  };
}

const steps = [
  { id: "spec", position: { x: 400, y: 200 } },
  { id: "review", position: { x: 100, y: 50 } },
];

describe("React Flow mapping", () => {
  it("round-trips the stored graph, including positions and inputs", () => {
    const graph = starterGraph(nodeRegistry);
    const { nodes, edges, meta } = graphToElements(graph);
    assert.deepEqual(elementsToGraph(nodes, edges, meta), graph);
  });

  it("drops a legacy pinned first step, so the editor infers it", () => {
    const graph = { ...starterGraph(nodeRegistry), entry: "draft" };
    const { nodes, edges, meta } = graphToElements(graph);
    assert.equal(elementsToGraph(nodes, edges, meta).entry, undefined);
  });

  it("keeps triggerLayout and never saves trigger nodes or edges", () => {
    const graph = {
      ...starterGraph(nodeRegistry),
      triggerLayout: { manual: { x: -300, y: 0 }, ftr_1: { x: -300, y: 120 } },
    };
    const { nodes, edges, meta } = graphToElements(graph);
    const triggers = buildTriggerElements({
      triggers: [trigger("ftr_1", "api")],
      steps: graph.nodes,
      entryId: graph.nodes[0]!.id,
      layout: meta.triggerLayout,
      flowActive: true,
    });
    assert.equal(triggers.edges.length, 2);
    const canvas: CanvasNode[] = [...triggers.nodes, ...nodes];
    assert.deepEqual(
      elementsToGraph(canvas, [...triggers.edges, ...edges], meta),
      graph,
    );
  });

  it("rounds dragged trigger positions", () => {
    const graph = elementsToGraph([], [], { triggerLayout: { manual: { x: 1.6, y: -2.4 } } });
    assert.deepEqual(graph.triggerLayout, { manual: { x: 2, y: -2 } });
    assert.equal(elementsToGraph([], [], { triggerLayout: {} }).triggerLayout, undefined);
  });
});

describe("buildTriggerElements", () => {
  it("adds an undeletable Manual start first, then one node per trigger", () => {
    const { nodes } = buildTriggerElements({
      triggers: [trigger("ftr_a", "api"), trigger("ftr_s", "schedule", { enabled: false })],
      steps,
      entryId: "spec",
      flowActive: true,
    });
    assert.deepEqual(
      nodes.map((n) => [n.id, n.type, n.data.kind, n.deletable]),
      [
        ["trigger:manual", TRIGGER_NODE_TYPE, "manual", false],
        ["trigger:ftr_a", TRIGGER_NODE_TYPE, "api", false],
        ["trigger:ftr_s", TRIGGER_NODE_TYPE, "schedule", false],
      ],
    );
    assert.equal(nodes[2]!.data.enabled, false);
    assert.equal(nodes[2]!.data.schedule, "0 9 * * 1-5 · UTC");
  });

  it("stacks untouched triggers in a column left of the first step", () => {
    const { nodes } = buildTriggerElements({
      triggers: [trigger("ftr_a", "api"), trigger("ftr_b", "api")],
      steps,
      entryId: "spec",
      layout: { ftr_b: { x: 9, y: 9 } },
      flowActive: true,
    });
    const x = 400 - TRIGGER_COLUMN_OFFSET;
    assert.deepEqual(
      nodes.map((n) => n.position),
      [
        { x, y: 200 - TRIGGER_ROW_GAP },
        { x, y: 200 },
        { x: 9, y: 9 },
      ],
    );
  });

  it("connects every trigger to the first step's input", () => {
    const { edges } = buildTriggerElements({
      triggers: [trigger("ftr_a", "api")],
      steps,
      entryId: "spec",
      flowActive: true,
      entryPort: "in",
    });
    assert.deepEqual(
      edges.map((e) => [e.source, e.sourceHandle, e.target, e.targetHandle, e.deletable]),
      [
        [triggerNodeId("manual"), "start", "spec", "in", false],
        [triggerNodeId("ftr_a"), "start", "spec", "in", false],
      ],
    );
  });

  it("leaves outputs unconnected without a valid first step, anchored on the leftmost step", () => {
    for (const entryId of [null, "deleted"]) {
      const { nodes, edges } = buildTriggerElements({
        triggers: [],
        steps,
        entryId,
        flowActive: true,
      });
      assert.deepEqual(edges, []);
      assert.deepEqual(nodes[0]!.position, { x: 100 - TRIGGER_COLUMN_OFFSET, y: 50 });
    }
    const empty = buildTriggerElements({ triggers: [], steps: [], entryId: null, flowActive: true });
    assert.deepEqual(empty.nodes[0]!.position, { x: -TRIGGER_COLUMN_OFFSET, y: 0 });
  });

  it("marks every trigger paused while the flow is inactive", () => {
    const { nodes } = buildTriggerElements({
      triggers: [trigger("ftr_a", "api")],
      steps,
      entryId: "spec",
      flowActive: false,
    });
    assert.deepEqual(
      nodes.map((n) => n.data.flowActive),
      [false, false],
    );
  });
});
