import {
  DEFAULT_FLOW_INPUTS,
  flowInputsFromConfig,
  normalizeFlowInputsConfig,
} from "@/lib/flows/graph/inputs";
import { applyLayout } from "@/lib/flows/graph/layout";
import { nodeDisplayName, type NodeRegistry } from "@/lib/flows/graph/registry";
import { upgradeGraphSchema } from "@/lib/flows/graph/schema";
import {
  FLOW_GRAPH_SCHEMA_VERSION,
  type FlowGraph,
  type FlowInputsConfig,
  type GraphEdge,
  type GraphNode,
  type GraphPosition,
} from "@/lib/flows/graph/types";
import {
  hasErrors,
  portEndsFlow,
  resolveEntry,
  validateGraph,
} from "@/lib/flows/graph/validate";
import {
  normalizeTransitions,
  type FlowDefinition,
  type FlowStage,
  type TransitionEdge,
} from "@/lib/flows/types";

export class FlowCompileError extends Error {}

/**
 * Compile a valid graph into the runtime's stage/transition definition.
 * Step nodes become stages (node id = stage key), the first step becomes the
 * entry, and an unconnected output that ends the flow becomes "done".
 * v1 graphs (Start/Done nodes) are upgraded first and compile to the same
 * entry, inputs and transitions they always did.
 */
export function compileGraph(
  input: FlowGraph,
  meta: { key: string; name: string; description: string; domain?: string },
  registry: NodeRegistry,
): FlowDefinition {
  const graph = upgradeGraphSchema(input);
  const issues = validateGraph(graph, registry);
  if (hasErrors(issues)) {
    throw new FlowCompileError(
      issues.find((issue) => issue.severity === "error")!.message,
    );
  }

  const entry = resolveEntry(graph, registry);
  if (!entry.ok) throw new FlowCompileError(entry.message);

  const stages: FlowStage[] = [];
  const transitions: Record<string, TransitionEdge[]> = {};
  for (const node of graph.nodes) {
    const spec = registry.get(node.type)!;
    if (spec.role !== "step") continue;
    if (!spec.toStage) {
      throw new FlowCompileError(`${spec.label} can't run yet`);
    }
    stages.push(spec.toStage({ node, name: nodeDisplayName(node.config, spec) }));
    const edges: TransitionEdge[] = [];
    for (const port of spec.outputs) {
      const edge = graph.edges.find(
        (e) => e.source === node.id && e.sourcePort === port.id,
      );
      if (edge) {
        edges.push({ next: edge.target, when: port.outcome });
      } else if (portEndsFlow(node, port)) {
        edges.push({ next: "done", when: port.outcome });
      }
    }
    // Optional steps can be skipped; that finishes the flow.
    if (
      node.config.optional === true &&
      !edges.some((edge) => (edge.when ?? "default") === "skip")
    ) {
      edges.push({ next: "done", when: "skip" });
    }
    if (edges.length) transitions[node.id] = edges;
  }

  return {
    key: meta.key,
    name: meta.name,
    description: meta.description,
    domain: meta.domain ?? "custom",
    entry: entry.id,
    stages,
    transitions,
    inputs: flowInputsFromConfig(graph.inputs),
  };
}

function stageConfig(stage: FlowStage): Record<string, unknown> {
  const base = { name: stage.name, description: stage.description ?? "" };
  if (stage.type === "agent") {
    return {
      ...base,
      agentKey: stage.agentKey ?? "forge",
      rolePrompt: stage.rolePrompt,
      allowedTools: stage.allowedTools,
      model: stage.model ?? "",
    };
  }
  if (stage.type === "human") {
    return {
      ...base,
      responsible: stage.responsible,
      approves: stage.approves,
      ...(stage.kind === "meeting" ? { kind: "meeting" } : {}),
      ...(stage.agenda ? { agenda: stage.agenda } : {}),
    };
  }
  if (stage.type === "http") {
    return {
      ...base,
      method: stage.method || "GET",
      url: stage.url || "",
      headers: stage.headers ?? "",
      body: stage.body ?? "",
    };
  }
  return {
    ...base,
    path: stage.path ?? "",
    agent: stage.agent ?? "auto",
    optional: stage.optional === true,
  };
}

/** Turn a code-defined template into an editable graph ("Customize"). */
export function graphFromFlowDefinition(
  flow: FlowDefinition,
  registry: NodeRegistry,
): FlowGraph {
  const brief = flow.inputs.find((f) => f.type === "text");
  const inputs: FlowInputsConfig = {
    briefLabel: brief?.label ?? DEFAULT_FLOW_INPUTS.briefLabel,
    briefPlaceholder: brief?.placeholder ?? "",
    collectRepo: flow.inputs.some((f) => f.key === "repo"),
  };
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];

  for (const stage of flow.stages) {
    const nodeType =
      stage.type === "human" && stage.kind === "meeting"
        ? "stage.meeting"
        : `stage.${stage.type}`;
    const spec = registry.get(nodeType);
    if (!spec) continue;
    const node: GraphNode = {
      id: stage.id,
      type: spec.type,
      typeVersion: spec.version,
      position: { x: 0, y: 0 },
      config: { ...spec.defaults, ...stageConfig(stage) },
    };
    const used = new Set<string>();
    const ends = new Set<string>();
    for (const transition of normalizeTransitions(flow.transitions, stage.id)) {
      const port =
        spec.outputs.find((p) => p.outcome === transition.when) ??
        (transition.when === "default" || transition.when === "done"
          ? spec.outputs[0]
          : undefined);
      if (!port || used.has(port.id)) continue;
      used.add(port.id);
      if (transition.next === "done") {
        // Unconnected success/approve/default already end the flow.
        if (!portEndsFlow({}, port)) ends.add(port.id);
        continue;
      }
      edges.push({
        id: `e-${stage.id}-${port.id}`,
        source: stage.id,
        sourcePort: port.id,
        target: transition.next,
        targetPort: "in",
      });
    }
    if (ends.size) node.endPorts = [...ends].sort();
    nodes.push(node);
  }

  return applyLayout(
    {
      schemaVersion: FLOW_GRAPH_SCHEMA_VERSION,
      nodes,
      edges,
      entry: flow.entry,
      inputs,
    },
    flow.entry,
  );
}

/** A new flow: a single Agent step, ready to edit. */
export function starterGraph(registry: NodeRegistry): FlowGraph {
  const agent = registry.get("stage.agent")!;
  return {
    schemaVersion: FLOW_GRAPH_SCHEMA_VERSION,
    nodes: [
      {
        id: "draft",
        type: agent.type,
        typeVersion: agent.version,
        position: { x: 0, y: 0 },
        config: {
          ...agent.defaults,
          name: "Draft",
          rolePrompt:
            "You are the drafting agent. Produce a concise first draft from the brief.",
        },
      },
    ],
    edges: [],
    entry: "draft",
    inputs: { ...DEFAULT_FLOW_INPUTS },
  };
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const list = value.filter((entry): entry is string => typeof entry === "string");
  return list.length ? list : undefined;
}

/**
 * Parse a stored definition, tolerating JSON strings and missing arrays, and
 * upgrade it to the current schema (v1 Start/Done → entry/inputs/endPorts).
 */
export function parseGraph(raw: unknown): FlowGraph {
  const value =
    typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  const record =
    value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const nodes = Array.isArray(record.nodes) ? record.nodes : [];
  const edges = Array.isArray(record.edges) ? record.edges : [];
  const graph: FlowGraph = {
    schemaVersion:
      typeof record.schemaVersion === "number" ? record.schemaVersion : 1,
    nodes: nodes.flatMap((entry): GraphNode[] => {
      if (!entry || typeof entry !== "object") return [];
      const node = entry as Record<string, unknown>;
      if (typeof node.id !== "string" || typeof node.type !== "string") return [];
      const position = (node.position ?? {}) as Record<string, unknown>;
      const parsed: GraphNode = {
        id: node.id,
        type: node.type,
        typeVersion: typeof node.typeVersion === "number" ? node.typeVersion : 1,
        position: {
          x: typeof position.x === "number" ? position.x : 0,
          y: typeof position.y === "number" ? position.y : 0,
        },
        config:
          node.config && typeof node.config === "object" && !Array.isArray(node.config)
            ? (node.config as Record<string, unknown>)
            : {},
      };
      const endPorts = stringList(node.endPorts);
      if (endPorts) parsed.endPorts = endPorts;
      return [parsed];
    }),
    edges: edges.flatMap((entry): GraphEdge[] => {
      if (!entry || typeof entry !== "object") return [];
      const edge = entry as Record<string, unknown>;
      const fields = ["id", "source", "sourcePort", "target", "targetPort"] as const;
      if (fields.some((field) => typeof edge[field] !== "string")) return [];
      return [
        {
          id: edge.id as string,
          source: edge.source as string,
          sourcePort: edge.sourcePort as string,
          target: edge.target as string,
          targetPort: edge.targetPort as string,
        },
      ];
    }),
  };
  if (typeof record.entry === "string" && record.entry) graph.entry = record.entry;
  if (record.inputs && typeof record.inputs === "object") {
    graph.inputs = normalizeFlowInputsConfig(record.inputs);
  }
  const triggerLayout = parseTriggerLayout(record.triggerLayout);
  if (triggerLayout) graph.triggerLayout = triggerLayout;
  return upgradeGraphSchema(graph);
}

const MAX_TRIGGER_LAYOUT_ENTRIES = 100;
const TRIGGER_LAYOUT_KEY = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Editor-only trigger positions. Malformed entries are dropped rather than
 * failing the parse, since they never affect how the flow runs.
 */
function parseTriggerLayout(raw: unknown): FlowGraph["triggerLayout"] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const layout: Record<string, GraphPosition> = {};
  let count = 0;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_TRIGGER_LAYOUT_ENTRIES) break;
    if (!TRIGGER_LAYOUT_KEY.test(key) || !value || typeof value !== "object") continue;
    const { x, y } = value as Record<string, unknown>;
    if (typeof x !== "number" || typeof y !== "number") continue;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    layout[key] = { x: Math.round(x), y: Math.round(y) };
    count += 1;
  }
  return count ? layout : undefined;
}
