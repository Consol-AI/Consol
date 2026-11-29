import type { Edge, Node } from "@xyflow/react";
import {
  FLOW_GRAPH_SCHEMA_VERSION,
  type FlowGraph,
} from "@/lib/flows/graph/types";

/**
 * Thin mapping between our stored graph and React Flow's element arrays, so
 * the saved format never depends on the editor library.
 */
export type FlowNodeData = {
  nodeType: string;
  typeVersion: number;
  config: Record<string, unknown>;
};

export type EditorNode = Node<FlowNodeData, "consol">;
export type EditorEdge = Edge;

export const EDITOR_NODE_TYPE = "consol";

export function graphToElements(graph: FlowGraph): {
  nodes: EditorNode[];
  edges: EditorEdge[];
} {
  return {
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      type: EDITOR_NODE_TYPE,
      position: { ...node.position },
      data: {
        nodeType: node.type,
        typeVersion: node.typeVersion,
        config: node.config,
      },
    })),
    edges: graph.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourcePort,
      targetHandle: edge.targetPort,
    })),
  };
}

export function elementsToGraph(
  nodes: EditorNode[],
  edges: EditorEdge[],
): FlowGraph {
  return {
    schemaVersion: FLOW_GRAPH_SCHEMA_VERSION,
    nodes: nodes.map((node) => ({
      id: node.id,
      type: node.data.nodeType,
      typeVersion: node.data.typeVersion,
      position: {
        x: Math.round(node.position.x),
        y: Math.round(node.position.y),
      },
      config: node.data.config,
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourcePort: edge.sourceHandle ?? "",
      targetPort: edge.targetHandle ?? "",
    })),
  };
}
