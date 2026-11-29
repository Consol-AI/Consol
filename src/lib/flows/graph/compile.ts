import { applyLayout } from "@/lib/flows/graph/layout";
import { nodeDisplayName, type NodeRegistry } from "@/lib/flows/graph/registry";
import {
  FLOW_GRAPH_SCHEMA_VERSION,
  type FlowGraph,
  type GraphEdge,
  type GraphNode,
} from "@/lib/flows/graph/types";
import { hasErrors, validateGraph } from "@/lib/flows/graph/validate";
import {
  normalizeTransitions,
  type FlowDefinition,
  type FlowStage,
  type TransitionEdge,
} from "@/lib/flows/types";

export class FlowCompileError extends Error {}

/**
 * Compile a valid graph into the runtime's stage/transition definition.
 * Step nodes become stages (node id = stage key), the trigger becomes the
 * entry + start inputs, and edges into terminal nodes become "done".
 */
export function compileGraph(
  graph: FlowGraph,
  meta: { key: string; name: string; description: string; domain?: string },
  registry: NodeRegistry,
): FlowDefinition {
  const issues = validateGraph(graph, registry);
  if (hasErrors(issues)) {
    throw new FlowCompileError(
      issues.find((issue) => issue.severity === "error")!.message,
    );
  }

  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const trigger = graph.nodes.find((n) => registry.get(n.type)?.role === "trigger")!;
  const triggerSpec = registry.get(trigger.type)!;
  const entryEdge = graph.edges.find((e) => e.source === trigger.id);
  const entry = entryEdge ? byId.get(entryEdge.target) : undefined;
  if (!entry || registry.get(entry.type)?.role !== "step") {
    throw new FlowCompileError("Start must connect to a step");
  }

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
      if (!edge) continue;
      const target = byId.get(edge.target)!;
      const terminal = registry.get(target.type)?.role === "terminal";
      edges.push({ next: terminal ? "done" : target.id, when: port.outcome });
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
    inputs:
      triggerSpec.toInputs?.({
        node: trigger,
        name: nodeDisplayName(trigger.config, triggerSpec),
      }) ?? [],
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
    return { ...base, responsible: stage.responsible, approves: stage.approves };
  }
  return { ...base, path: stage.path ?? "", agent: stage.agent ?? "auto" };
}

/** Turn a code-defined template into an editable graph ("Customize"). */
export function graphFromFlowDefinition(
  flow: FlowDefinition,
  registry: NodeRegistry,
): FlowGraph {
  const startSpec = registry.get("flow.start")!;
  const doneSpec = registry.get("flow.done")!;
  const brief = flow.inputs.find((f) => f.type === "text");
  const nodes: GraphNode[] = [
    {
      id: "start",
      type: startSpec.type,
      typeVersion: startSpec.version,
      position: { x: 0, y: 0 },
      config: {
        ...startSpec.defaults,
        briefLabel: brief?.label ?? "Brief",
        briefPlaceholder: brief?.placeholder ?? "",
        collectRepo: flow.inputs.some((f) => f.key === "repo"),
      },
    },
  ];
  const edges: GraphEdge[] = [
    {
      id: "e-start",
      source: "start",
      sourcePort: "next",
      target: flow.entry,
      targetPort: "in",
    },
  ];
  let needsDone = false;

  for (const stage of flow.stages) {
    const spec = registry.get(`stage.${stage.type}`);
    if (!spec) continue;
    nodes.push({
      id: stage.id,
      type: spec.type,
      typeVersion: spec.version,
      position: { x: 0, y: 0 },
      config: { ...spec.defaults, ...stageConfig(stage) },
    });
    for (const transition of normalizeTransitions(flow.transitions, stage.id)) {
      const port =
        spec.outputs.find((p) => p.outcome === transition.when) ??
        (transition.when === "default" || transition.when === "done"
          ? spec.outputs[0]
          : undefined);
      if (!port) continue;
      if (edges.some((e) => e.source === stage.id && e.sourcePort === port.id)) {
        continue;
      }
      const target = transition.next === "done" ? "done" : transition.next;
      if (target === "done") needsDone = true;
      edges.push({
        id: `e-${stage.id}-${port.id}`,
        source: stage.id,
        sourcePort: port.id,
        target,
        targetPort: "in",
      });
    }
  }

  if (needsDone) {
    nodes.push({
      id: "done",
      type: doneSpec.type,
      typeVersion: doneSpec.version,
      position: { x: 0, y: 0 },
      config: {},
    });
  }

  return applyLayout(
    { schemaVersion: FLOW_GRAPH_SCHEMA_VERSION, nodes, edges },
    "start",
  );
}

/** A new flow: Start → Agent → Done, ready to edit. */
export function starterGraph(registry: NodeRegistry): FlowGraph {
  const start = registry.get("flow.start")!;
  const agent = registry.get("stage.agent")!;
  const done = registry.get("flow.done")!;
  return applyLayout(
    {
      schemaVersion: FLOW_GRAPH_SCHEMA_VERSION,
      nodes: [
        { id: "start", type: start.type, typeVersion: start.version, position: { x: 0, y: 0 }, config: { ...start.defaults } },
        {
          id: "draft",
          type: agent.type,
          typeVersion: agent.version,
          position: { x: 0, y: 0 },
          config: {
            ...agent.defaults,
            name: "Draft",
            rolePrompt: "You are the drafting agent. Produce a concise first draft from the brief.",
          },
        },
        { id: "done", type: done.type, typeVersion: done.version, position: { x: 0, y: 0 }, config: {} },
      ],
      edges: [
        { id: "e-start", source: "start", sourcePort: "next", target: "draft", targetPort: "in" },
        { id: "e-draft", source: "draft", sourcePort: "done", target: "done", targetPort: "in" },
      ],
    },
    "start",
  );
}

/** Parse a stored definition, tolerating JSON strings and missing arrays. */
export function parseGraph(raw: unknown): FlowGraph {
  const value =
    typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  const record =
    value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const nodes = Array.isArray(record.nodes) ? record.nodes : [];
  const edges = Array.isArray(record.edges) ? record.edges : [];
  return {
    schemaVersion:
      typeof record.schemaVersion === "number"
        ? record.schemaVersion
        : FLOW_GRAPH_SCHEMA_VERSION,
    nodes: nodes.flatMap((entry): GraphNode[] => {
      if (!entry || typeof entry !== "object") return [];
      const node = entry as Record<string, unknown>;
      if (typeof node.id !== "string" || typeof node.type !== "string") return [];
      const position = (node.position ?? {}) as Record<string, unknown>;
      return [
        {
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
        },
      ];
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
}
