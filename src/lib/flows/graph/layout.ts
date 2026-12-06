import type { FlowGraph, GraphPosition } from "@/lib/flows/graph/types";

const COLUMN = 280;
const ROW = 150;

/**
 * Left-to-right layered layout: each node sits one column after its deepest
 * predecessor (loop-back edges ignored), rows stack within a column. Small
 * and dependency-free; good enough for stage flows.
 */
export function layoutGraph(
  graph: FlowGraph,
  rootId?: string,
): Record<string, GraphPosition> {
  const ids = graph.nodes.map((n) => n.id);
  const incoming = new Map<string, number>(ids.map((id) => [id, 0]));
  const outgoing = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const edge of graph.edges) {
    if (!outgoing.has(edge.source) || !incoming.has(edge.target)) continue;
    outgoing.get(edge.source)!.push(edge.target);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }

  const roots = rootId && outgoing.has(rootId)
    ? [rootId, ...ids.filter((id) => id !== rootId && incoming.get(id) === 0)]
    : ids.filter((id) => incoming.get(id) === 0);
  if (roots.length === 0 && ids[0]) roots.push(ids[0]);

  // DFS to drop back edges, leaving a DAG.
  const forward = new Map<string, string[]>(ids.map((id) => [id, []]));
  const state = new Map<string, "visiting" | "done">();
  const order: string[] = [];
  const visit = (id: string) => {
    state.set(id, "visiting");
    for (const next of outgoing.get(id) ?? []) {
      const seen = state.get(next);
      if (seen === "visiting") continue;
      forward.get(id)!.push(next);
      if (seen === undefined) visit(next);
    }
    state.set(id, "done");
    order.push(id);
  };
  for (const root of roots) if (!state.has(root)) visit(root);
  for (const id of ids) if (!state.has(id)) visit(id);

  // Longest path in reverse post-order (a topological order).
  const layer = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const id of order.reverse()) {
    for (const next of forward.get(id) ?? []) {
      layer.set(next, Math.max(layer.get(next) ?? 0, (layer.get(id) ?? 0) + 1));
    }
  }

  // Rows fill in this order: put the root first so it lands top-left, which
  // is where the editor infers the first step from.
  if (rootId && order.includes(rootId)) {
    order.splice(order.indexOf(rootId), 1);
    order.unshift(rootId);
  }

  const rows = new Map<number, number>();
  const positions: Record<string, GraphPosition> = {};
  for (const id of order) {
    const column = layer.get(id) ?? 0;
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    positions[id] = { x: column * COLUMN, y: row * ROW };
  }
  return positions;
}

export function applyLayout(graph: FlowGraph, rootId?: string): FlowGraph {
  const positions = layoutGraph(graph, rootId);
  return {
    ...graph,
    nodes: graph.nodes.map((node) => ({
      ...node,
      position: positions[node.id] ?? node.position,
    })),
  };
}
