import { normalizeFlowInputsConfig } from "@/lib/flows/graph/inputs";
import {
  FLOW_GRAPH_SCHEMA_VERSION,
  type FlowGraph,
  type GraphNode,
} from "@/lib/flows/graph/types";

/** v1 node types that v2 replaces with `entry`, `inputs` and `endPorts`. */
export const LEGACY_START_TYPE = "flow.start";
export const LEGACY_DONE_TYPE = "flow.done";

function isLegacy(node: GraphNode): boolean {
  return node.type === LEGACY_START_TYPE || node.type === LEGACY_DONE_TYPE;
}

/**
 * Upgrade a graph to the current schema (v1 → v2), structurally and without
 * a registry, so stored versions never need a data migration:
 *
 * - the Start node's config becomes `inputs`, and its target becomes `entry`;
 * - every port wired into a Done node gets listed in that node's `endPorts`,
 *   so failure → Done keeps finishing the flow;
 * - Start/Done nodes and their edges are removed.
 *
 * Idempotent; also cleans Start/Done out of v2 graphs (e.g. AI drafts).
 */
export function upgradeGraphSchema(graph: FlowGraph): FlowGraph {
  const legacy = graph.nodes.filter(isLegacy);
  if (legacy.length === 0) {
    return graph.schemaVersion === FLOW_GRAPH_SCHEMA_VERSION
      ? graph
      : { ...graph, schemaVersion: FLOW_GRAPH_SCHEMA_VERSION };
  }

  const removed = new Set(legacy.map((n) => n.id));
  const doneIds = new Set(
    legacy.filter((n) => n.type === LEGACY_DONE_TYPE).map((n) => n.id),
  );
  const start = legacy.find((n) => n.type === LEGACY_START_TYPE);
  const startTarget = start
    ? graph.edges.find((e) => e.source === start.id && !removed.has(e.target))?.target
    : undefined;

  const endPorts = new Map<string, Set<string>>();
  for (const edge of graph.edges) {
    if (!doneIds.has(edge.target) || removed.has(edge.source)) continue;
    const ports = endPorts.get(edge.source) ?? new Set<string>();
    ports.add(edge.sourcePort);
    endPorts.set(edge.source, ports);
  }

  const nodes = graph.nodes
    .filter((node) => !removed.has(node.id))
    .map((node) => {
      const ends = endPorts.get(node.id);
      if (!ends) return node;
      const merged = [...new Set([...(node.endPorts ?? []), ...ends])].sort();
      return { ...node, endPorts: merged };
    });

  const entry =
    graph.entry && !removed.has(graph.entry) ? graph.entry : startTarget;
  const upgraded: FlowGraph = {
    schemaVersion: FLOW_GRAPH_SCHEMA_VERSION,
    nodes,
    edges: graph.edges.filter(
      (e) => !removed.has(e.source) && !removed.has(e.target),
    ),
  };
  if (entry) upgraded.entry = entry;
  const inputs =
    graph.inputs ?? (start ? normalizeFlowInputsConfig(start.config) : undefined);
  if (inputs) upgraded.inputs = inputs;
  if (graph.triggerLayout) upgraded.triggerLayout = graph.triggerLayout;
  return upgraded;
}
