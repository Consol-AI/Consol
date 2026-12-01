import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  elementsToGraph,
  graphToElements,
} from "@/components/flow-editor/rf-mapping";
import { nodeRegistry, starterGraph } from "@/lib/flows/graph";

describe("React Flow mapping", () => {
  it("round-trips the stored graph, including positions, entry and inputs", () => {
    const graph = starterGraph(nodeRegistry);
    graph.nodes[0]!.endPorts = ["done"];
    const { nodes, edges, meta } = graphToElements(graph);
    assert.deepEqual(elementsToGraph(nodes, edges, meta), graph);
  });

  it("drops a first step that was deleted from the canvas", () => {
    const { edges, meta } = graphToElements(starterGraph(nodeRegistry));
    assert.equal(elementsToGraph([], edges, meta).entry, undefined);
  });
});
