import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  elementsToGraph,
  graphToElements,
} from "@/components/flow-editor/rf-mapping";
import { nodeRegistry, starterGraph } from "@/lib/flows/graph";

describe("React Flow mapping", () => {
  it("round-trips the stored graph, including positions", () => {
    const graph = starterGraph(nodeRegistry);
    const { nodes, edges } = graphToElements(graph);
    assert.deepEqual(elementsToGraph(nodes, edges), graph);
  });
});
