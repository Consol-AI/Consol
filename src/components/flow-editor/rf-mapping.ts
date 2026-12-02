import type { Edge, Node } from "@xyflow/react";
import {
  FLOW_GRAPH_SCHEMA_VERSION,
  MANUAL_TRIGGER_ID,
  type FlowGraph,
  type FlowInputsConfig,
  type GraphNode,
  type GraphPosition,
} from "@/lib/flows/graph/types";
import type { ScheduleConfig, TriggerKind } from "@/lib/flows/trigger-kinds";
import type { FlowTriggerSummary } from "@/lib/flows/triggers";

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

/**
 * Trigger nodes are generated from the flow's `flow_triggers` rows (plus an
 * always-present Manual start) and never stored in the graph; only their
 * positions are, in `triggerLayout`.
 */
export type TriggerNodeData = {
  /** `flow_triggers` id, or `MANUAL_TRIGGER_ID`. */
  triggerId: string;
  kind: "manual" | TriggerKind;
  name: string;
  enabled: boolean;
  /** False while the flow is a draft: triggers record skipped events. */
  flowActive: boolean;
  lastFiredAt: string | null;
  nextRunAt: string | null;
  lastError: string;
  /** Schedule triggers: "cron · timezone". */
  schedule?: string;
};

export type TriggerCanvasNode = Node<TriggerNodeData, "trigger">;
export type CanvasNode = EditorNode | TriggerCanvasNode;

/** Flow-level settings that live outside the canvas elements. */
export type FlowGraphMeta = {
  entry?: string;
  inputs?: FlowInputsConfig;
  triggerLayout?: Record<string, GraphPosition>;
};

export const EDITOR_NODE_TYPE = "consol";
export const TRIGGER_NODE_TYPE = "trigger";
/** Canvas id prefix for trigger nodes; step ids never contain a colon. */
export const TRIGGER_NODE_PREFIX = "trigger:";
export const TRIGGER_EDGE_PREFIX = "trigger-edge:";
/** The single output handle on every trigger node. */
export const TRIGGER_OUTPUT_PORT = "start";
/** Default placement: a column this far left of the first step. */
export const TRIGGER_COLUMN_OFFSET = 300;
export const TRIGGER_ROW_GAP = 120;

export function triggerNodeId(triggerId: string): string {
  return `${TRIGGER_NODE_PREFIX}${triggerId}`;
}

export function isTriggerNode(node: CanvasNode): node is TriggerCanvasNode {
  return node.type === TRIGGER_NODE_TYPE;
}

export function isTriggerNodeId(id: string): boolean {
  return id.startsWith(TRIGGER_NODE_PREFIX);
}

export function isTriggerEdge(edge: EditorEdge): boolean {
  return edge.id.startsWith(TRIGGER_EDGE_PREFIX) || isTriggerNodeId(edge.source);
}

export function graphMeta(graph: FlowGraph): FlowGraphMeta {
  const meta: FlowGraphMeta = {};
  if (graph.entry) meta.entry = graph.entry;
  if (graph.inputs) meta.inputs = graph.inputs;
  if (graph.triggerLayout && Object.keys(graph.triggerLayout).length) {
    meta.triggerLayout = graph.triggerLayout;
  }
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

/**
 * Canvas → stored graph. Trigger nodes and their edges are dropped, so they
 * never reach saves, the dirty check, undo history, clipboard or AI drafts.
 */
export function elementsToGraph(
  allNodes: CanvasNode[],
  allEdges: EditorEdge[],
  meta: FlowGraphMeta = {},
): FlowGraph {
  const nodes = allNodes.filter(
    (node): node is EditorNode => node.type !== TRIGGER_NODE_TYPE,
  );
  const edges = allEdges.filter((edge) => !isTriggerEdge(edge));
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
  if (meta.triggerLayout && Object.keys(meta.triggerLayout).length) {
    graph.triggerLayout = Object.fromEntries(
      Object.entries(meta.triggerLayout).map(([key, at]) => [
        key,
        { x: Math.round(at.x), y: Math.round(at.y) },
      ]),
    );
  }
  return graph;
}

function triggerNodeData(trigger: FlowTriggerSummary, flowActive: boolean): TriggerNodeData {
  const data: TriggerNodeData = {
    triggerId: trigger.id,
    kind: trigger.kind,
    name: trigger.name,
    enabled: trigger.enabled,
    flowActive,
    lastFiredAt: trigger.lastFiredAt,
    nextRunAt: trigger.nextRunAt,
    lastError: trigger.lastError,
  };
  if (trigger.kind === "schedule") {
    const schedule = trigger.config as Partial<ScheduleConfig>;
    if (schedule.cron) data.schedule = `${schedule.cron} · ${schedule.timezone ?? "UTC"}`;
  }
  return data;
}

/** Where untouched trigger nodes stack: left of the first step (or the leftmost step). */
function triggerAnchor(
  steps: Pick<GraphNode, "id" | "position">[],
  entryId: string | null,
): GraphPosition {
  const entry = entryId ? steps.find((step) => step.id === entryId) : undefined;
  if (entry) return entry.position;
  if (!steps.length) return { x: 0, y: 0 };
  const leftmost = steps.reduce((best, step) =>
    step.position.x < best.position.x ||
    (step.position.x === best.position.x && step.position.y < best.position.y)
      ? step
      : best,
  );
  return leftmost.position;
}

/**
 * The canvas's trigger nodes and the edges from each to the first step.
 * Pure, so placement and wiring are testable without React Flow.
 */
export function buildTriggerElements({
  triggers,
  steps,
  entryId,
  layout = {},
  flowActive,
  entryPort = "in",
}: {
  triggers: FlowTriggerSummary[];
  steps: Pick<GraphNode, "id" | "position">[];
  /** The resolved first step, or null when there isn't a valid one. */
  entryId: string | null;
  layout?: Record<string, GraphPosition>;
  flowActive: boolean;
  /** Input handle on the first step that trigger edges connect to. */
  entryPort?: string;
}): { nodes: TriggerCanvasNode[]; edges: EditorEdge[] } {
  const data: TriggerNodeData[] = [
    {
      triggerId: MANUAL_TRIGGER_ID,
      kind: "manual",
      name: "Manual start",
      enabled: true,
      flowActive,
      lastFiredAt: null,
      nextRunAt: null,
      lastError: "",
    },
    ...triggers.map((trigger) => triggerNodeData(trigger, flowActive)),
  ];
  const anchor = triggerAnchor(steps, entryId);
  const offset = ((data.length - 1) * TRIGGER_ROW_GAP) / 2;
  const target = entryId && steps.some((step) => step.id === entryId) ? entryId : null;

  const nodes = data.map((item, index): TriggerCanvasNode => {
    const saved = layout[item.triggerId];
    return {
      id: triggerNodeId(item.triggerId),
      type: TRIGGER_NODE_TYPE,
      position: saved
        ? { ...saved }
        : {
            x: anchor.x - TRIGGER_COLUMN_OFFSET,
            y: anchor.y - offset + index * TRIGGER_ROW_GAP,
          },
      deletable: false,
      data: item,
    };
  });
  const edges: EditorEdge[] = target
    ? data.map((item) => ({
        id: `${TRIGGER_EDGE_PREFIX}${item.triggerId}`,
        source: triggerNodeId(item.triggerId),
        sourceHandle: TRIGGER_OUTPUT_PORT,
        target,
        targetHandle: entryPort,
        deletable: false,
        selectable: false,
        focusable: false,
      }))
    : [];
  return { nodes, edges };
}
