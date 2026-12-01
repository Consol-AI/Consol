import type { FlowGraph, GraphEdge } from "@/lib/flows/graph/types";

export type GraphDiff = {
  addedNodes: string[];
  removedNodes: string[];
  changedNodes: string[];
  addedEdges: string[];
  removedEdges: string[];
};

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

function edgeKey(edge: GraphEdge): string {
  return `${edge.source}:${edge.sourcePort}->${edge.target}:${edge.targetPort}`;
}

/** Node/edge level changes from `before` to `after` (positions ignored). */
export function diffGraphs(before: FlowGraph, after: FlowGraph): GraphDiff {
  const beforeNodes = new Map(before.nodes.map((n) => [n.id, n]));
  const afterNodes = new Map(after.nodes.map((n) => [n.id, n]));
  const beforeEdges = new Map(before.edges.map((e) => [edgeKey(e), e]));
  const afterEdges = new Map(after.edges.map((e) => [edgeKey(e), e]));
  return {
    addedNodes: after.nodes.filter((n) => !beforeNodes.has(n.id)).map((n) => n.id),
    removedNodes: before.nodes.filter((n) => !afterNodes.has(n.id)).map((n) => n.id),
    changedNodes: after.nodes
      .filter((n) => {
        const prior = beforeNodes.get(n.id);
        return (
          prior !== undefined &&
          (prior.type !== n.type ||
            stable(prior.config) !== stable(n.config) ||
            stable(prior.endPorts ?? []) !== stable(n.endPorts ?? []))
        );
      })
      .map((n) => n.id),
    addedEdges: [...afterEdges.entries()]
      .filter(([key]) => !beforeEdges.has(key))
      .map(([, edge]) => edge.id),
    removedEdges: [...beforeEdges.entries()]
      .filter(([key]) => !afterEdges.has(key))
      .map(([, edge]) => edge.id),
  };
}

export function isEmptyDiff(diff: GraphDiff): boolean {
  return Object.values(diff).every((list) => list.length === 0);
}
