import type { Edge, Node } from "@xyflow/react";
import {
  FLOW_GRAPH_SCHEMA_VERSION,
  type FlowGraph,
  type FlowInputsConfig,
} from "@/lib/flows/graph/types";

/**
 * Thin mapping between our stored graph and React Flow's element arrays, so
 * the saved format never depends on the editor library.
 */
export type FlowNodeData = {
  nodeType: string;
  typeVersion: number;
  config: Record<string, unknown>;
  /** Unconnected failure/reject ports that finish the flow. */
  endPorts?: string[];
};

export type EditorNode = Node<FlowNodeData, "consol">;
export type EditorEdge = Edge;

/** Flow-level settings that live outside the canvas elements. */
export type FlowGraphMeta = {
  entry?: string;
  inputs?: FlowInputsConfig;
};

export const EDITOR_NODE_TYPE = "consol";

export function graphMeta(graph: FlowGraph): FlowGraphMeta {
  const meta: FlowGraphMeta = {};
  if (graph.entry) meta.entry = graph.entry;
  if (graph.inputs) meta.inputs = graph.inputs;
  return meta;
}

export function graphToElements(graph: FlowGraph): {
  nodes: EditorNode[];
  edges: EditorEdge[];
  meta: FlowGraphMeta;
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
        ...(node.endPorts?.length ? { endPorts: node.endPorts } : {}),
      },
    })),
    edges: graph.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourcePort,
      targetHandle: edge.targetPort,
    })),
    meta: graphMeta(graph),
  };
}

export function elementsToGraph(
  nodes: EditorNode[],
  edges: EditorEdge[],
  meta: FlowGraphMeta = {},
): FlowGraph {
  const ids = new Set(nodes.map((node) => node.id));
  const graph: FlowGraph = {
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
      ...(node.data.endPorts?.length ? { endPorts: node.data.endPorts } : {}),
    })),
    edges: edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourcePort: edge.sourceHandle ?? "",
      targetPort: edge.targetHandle ?? "",
    })),
  };
  // Deleting the first step clears it, so the editor falls back to inference.
  if (meta.entry && ids.has(meta.entry)) graph.entry = meta.entry;
  if (meta.inputs) graph.inputs = meta.inputs;
  return graph;
}
