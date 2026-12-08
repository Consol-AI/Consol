import { FLOW_INPUT_FIELDS } from "@/lib/flows/graph/inputs";
import {
  nodeDisplayName,
  WORK_PORT,
  type NodeRegistry,
} from "@/lib/flows/graph/registry";
import { upgradeGraphSchema } from "@/lib/flows/graph/schema";
import {
  AUTO_END_OUTCOMES,
  type ConfigField,
  type FlowGraph,
  type GraphEdge,
  type GraphNode,
  type NodeTypeSpec,
  type ValidationIssue,
} from "@/lib/flows/graph/types";

function isEmpty(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

function checkField(field: ConfigField, value: unknown): string | null {
  if (isEmpty(value)) return null;
  switch (field.kind) {
    case "string":
    case "text":
      if (typeof value !== "string") return `${field.label} must be text`;
      if (field.maxLength && value.length > field.maxLength) {
        return `${field.label} must be at most ${field.maxLength} characters`;
      }
      return null;
    case "select":
      if (typeof value !== "string" || !field.options.some((o) => o.value === value)) {
        return `${field.label} has an invalid value`;
      }
      return null;
    case "multiselect":
      if (
        !Array.isArray(value) ||
        value.some(
          (entry) =>
            typeof entry !== "string" ||
            !field.options.some((o) => o.value === entry),
        )
      ) {
        return `${field.label} has an invalid value`;
      }
      return null;
    case "boolean":
      return typeof value === "boolean" ? null : `${field.label} must be on or off`;
  }
}

/** Field-level issues for one node's config. */
export function validateNodeConfig(
  spec: NodeTypeSpec,
  node: Pick<GraphNode, "id" | "config">,
): ValidationIssue[] {
  return validateFieldValues(
    spec.fields,
    node.config,
    nodeDisplayName(node.config, spec),
  ).map((issue) => ({ ...issue, nodeId: node.id }));
}

/** Required/shape checks for a set of config fields. */
export function validateFieldValues(
  fields: ConfigField[],
  values: Record<string, unknown>,
  name: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const field of fields) {
    const value = values[field.key];
    if (field.required && isEmpty(value)) {
      issues.push({
        severity: "error",
        code: "missing_value",
        message: `${name}: ${field.label} needs input`,
        field: field.key,
      });
      continue;
    }
    const problem = checkField(field, value);
    if (problem) {
      issues.push({
        severity: "error",
        code: "invalid_value",
        message: `${name}: ${problem}`,
        field: field.key,
      });
    }
  }
  return issues;
}

/**
 * Bring node configs up to the registry's current version. Nodes written by
 * a newer registry (or of an unknown type) are left alone and reported by
 * `validateGraph`, so the editor can show them read-only.
 */
export function upgradeGraph(input: FlowGraph, registry: NodeRegistry): FlowGraph {
  const graph = upgradeGraphSchema(input);
  let changed = false;
  const nodes = graph.nodes.map((node) => {
    const spec = registry.get(node.type);
    if (!spec || node.typeVersion >= spec.version) return node;
    changed = true;
    const config = spec.migrate
      ? spec.migrate(node.config, node.typeVersion)
      : { ...spec.defaults, ...node.config };
    return { ...node, typeVersion: spec.version, config };
  });
  return changed ? { ...graph, nodes } : graph;
}

/** True when the graph has nodes this registry can't safely edit. */
export function hasUnsupportedNodes(
  graph: FlowGraph,
  registry: NodeRegistry,
): boolean {
  return graph.nodes.some((node) => {
    const spec = registry.get(node.type);
    return !spec || node.typeVersion > spec.version;
  });
}

export type ConnectionCheck =
  | { ok: true }
  | { ok: false; code: ValidationIssue["code"]; reason: string };

/**
 * Whether an edge is allowed: ports exist, data types match, and neither
 * end is over its connection limit. `ignoreEdgeId` lets validation check an
 * existing edge without counting itself.
 */
export function checkConnection(
  graph: FlowGraph,
  edge: Omit<GraphEdge, "id">,
  registry: NodeRegistry,
  ignoreEdgeId?: string,
): ConnectionCheck {
  const sourceNode = graph.nodes.find((n) => n.id === edge.source);
  const targetNode = graph.nodes.find((n) => n.id === edge.target);
  if (!sourceNode || !targetNode) {
    return { ok: false, code: "bad_edge", reason: "Connection points at a missing node" };
  }
  const sourceSpec = registry.get(sourceNode.type);
  const targetSpec = registry.get(targetNode.type);
  if (!sourceSpec || !targetSpec) {
    return { ok: false, code: "unknown_type", reason: "Connection uses an unknown node type" };
  }
  if (sourceNode.id === targetNode.id && !sourceSpec.allowCycles) {
    return {
      ok: false,
      code: "bad_edge",
      reason: `${sourceSpec.label} can't connect to itself`,
    };
  }
  const out = sourceSpec.outputs.find((p) => p.id === edge.sourcePort);
  const into = targetSpec.inputs.find((p) => p.id === edge.targetPort);
  if (!out) {
    return {
      ok: false,
      code: "bad_edge",
      reason: `${sourceSpec.label} has no "${edge.sourcePort}" output`,
    };
  }
  if (!into) {
    return {
      ok: false,
      code: "bad_edge",
      reason: `${targetSpec.label} can't receive connections`,
    };
  }
  if (out.dataType !== into.dataType) {
    return {
      ok: false,
      code: "type_mismatch",
      reason: `${out.label} sends ${out.dataType}, but ${targetSpec.label} expects ${into.dataType}`,
    };
  }
  const others = graph.edges.filter((e) => e.id !== ignoreEdgeId);
  if (
    out.max !== undefined &&
    others.filter((e) => e.source === edge.source && e.sourcePort === edge.sourcePort)
      .length >= out.max
  ) {
    return {
      ok: false,
      code: "port_limit",
      reason: `${nodeDisplayName(sourceNode.config, sourceSpec)} → ${out.label} already goes somewhere. Remove that connection first.`,
    };
  }
  if (
    into.max !== undefined &&
    others.filter((e) => e.target === edge.target && e.targetPort === edge.targetPort)
      .length >= into.max
  ) {
    return {
      ok: false,
      code: "port_limit",
      reason: `${nodeDisplayName(targetNode.config, targetSpec)} accepts at most ${into.max} connection(s)`,
    };
  }
  return { ok: true };
}

/**
 * Validate a whole flow. Errors block activating it; warnings are shown but
 * don't block. Issues point at nodes/edges so the canvas can highlight them.
 */
export function validateGraph(
  input: FlowGraph,
  registry: NodeRegistry,
): ValidationIssue[] {
  const graph = upgradeGraphSchema(input);
  const issues: ValidationIssue[] = [];
  if (graph.nodes.length === 0) {
    return [{ severity: "error", code: "empty", message: "Add a step to begin" }];
  }

  if (graph.inputs) {
    for (const issue of validateFieldValues(
      FLOW_INPUT_FIELDS,
      graph.inputs as unknown as Record<string, unknown>,
      "Start form",
    )) {
      issues.push({ ...issue, field: `inputs.${issue.field}` });
    }
  }

  const specs = new Map<string, NodeTypeSpec>();
  const seenIds = new Set<string>();
  for (const node of graph.nodes) {
    if (seenIds.has(node.id)) {
      issues.push({
        severity: "error",
        code: "bad_edge",
        message: `Duplicate node id "${node.id}"`,
        nodeId: node.id,
      });
    }
    seenIds.add(node.id);
    const spec = registry.get(node.type);
    if (!spec) {
      issues.push({
        severity: "error",
        code: "unknown_type",
        message: `Unknown node type "${node.type}"`,
        nodeId: node.id,
      });
      continue;
    }
    if (node.typeVersion > spec.version) {
      issues.push({
        severity: "error",
        code: "newer_version",
        message: `${spec.label} was saved by a newer version (v${node.typeVersion}); it is read-only here`,
        nodeId: node.id,
      });
      continue;
    }
    specs.set(node.id, spec);
    issues.push(...validateNodeConfig(spec, node));
  }

  for (const edge of graph.edges) {
    const check = checkConnection(graph, edge, registry, edge.id);
    if (!check.ok) {
      issues.push({
        severity: "error",
        code: check.code,
        message: check.reason,
        edgeId: edge.id,
      });
    }
  }

  for (const node of graph.nodes) {
    const spec = specs.get(node.id);
    if (!spec) continue;
    if (spec.deprecated) {
      issues.push({
        severity: "error",
        code: "unknown_type",
        message: `${spec.label} nodes are no longer used`,
        nodeId: node.id,
      });
      continue;
    }
    for (const port of spec.outputs) {
      const connected = graph.edges.some(
        (e) => e.source === node.id && e.sourcePort === port.id,
      );
      if (connected) continue;
      if (port.required) {
        issues.push({
          severity: "error",
          code: "unconnected_output",
          message: `${nodeDisplayName(node.config, spec)}: connect ${port.label}`,
          nodeId: node.id,
        });
      } else if (port.dataType === WORK_PORT && !portEndsFlow(node, port)) {
        issues.push({
          severity: "warning",
          code: "unconnected_output",
          message: `${nodeDisplayName(node.config, spec)}: ${port.label} isn't connected — work stops there. Connect it or set it to end the flow.`,
          nodeId: node.id,
        });
      }
    }
  }

  const entry = resolveEntry(graph, registry);
  if (entry.ok) {
    issues.push(...structureIssues(graph, entry.id, specs));
  } else {
    issues.push({ severity: "error", code: "entry", message: entry.message });
  }
  return issues;
}

/**
 * Whether an unconnected output finishes the flow: success/approve/default
 * always do; failure/reject only when the node lists the port in `endPorts`.
 */
export function portEndsFlow(
  node: Pick<GraphNode, "endPorts">,
  port: { id: string; outcome: string; dataType: string },
): boolean {
  if (port.dataType !== WORK_PORT) return false;
  return (
    AUTO_END_OUTCOMES.includes(port.outcome) ||
    (node.endPorts ?? []).includes(port.id)
  );
}

export type EntryResolution =
  | { ok: true; id: string; explicit: boolean }
  | { ok: false; message: string; candidates: string[] };

/**
 * The flow's first step: an explicit `graph.entry`, else the only step, else
 * the only step nothing connects into. Several candidates need a choice.
 */
export function resolveEntry(
  graph: FlowGraph,
  registry: NodeRegistry,
): EntryResolution {
  const steps = graph.nodes.filter((n) => {
    const spec = registry.get(n.type);
    return spec?.role === "step" && !spec.deprecated;
  });
  if (graph.entry) {
    if (steps.some((n) => n.id === graph.entry)) {
      return { ok: true, id: graph.entry, explicit: true };
    }
    return {
      ok: false,
      message: "The first step was removed. Choose the first step.",
      candidates: steps.map((n) => n.id),
    };
  }
  if (steps.length === 0) {
    return { ok: false, message: "Add a step to begin", candidates: [] };
  }
  if (steps.length === 1) return { ok: true, id: steps[0]!.id, explicit: false };
  const targets = new Set(
    graph.edges.filter((e) => e.source !== e.target).map((e) => e.target),
  );
  const roots = steps.filter((n) => !targets.has(n.id));
  if (roots.length === 1) return { ok: true, id: roots[0]!.id, explicit: false };
  return {
    ok: false,
    message: "Choose the first step",
    candidates: (roots.length ? roots : steps).map((n) => n.id),
  };
}

/** Back edges (cycles) and nodes not reachable from the first step. */
function structureIssues(
  graph: FlowGraph,
  rootId: string,
  specs: Map<string, NodeTypeSpec>,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const outgoing = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge);
    outgoing.set(edge.source, list);
  }

  const state = new Map<string, "visiting" | "done">();
  const visit = (id: string) => {
    state.set(id, "visiting");
    for (const edge of outgoing.get(id) ?? []) {
      const next = state.get(edge.target);
      if (next === "visiting") {
        const spec = specs.get(edge.source);
        if (!spec?.allowCycles) {
          issues.push({
            severity: "error",
            code: "cycle",
            message: `${spec?.label ?? "This step"} can't loop back — only human gates, AI meetings, and scripts may route work to an earlier step`,
            edgeId: edge.id,
          });
        }
      } else if (next === undefined) {
        visit(edge.target);
      }
    }
    state.set(id, "done");
  };
  visit(rootId);

  for (const node of graph.nodes) {
    if (state.has(node.id)) continue;
    issues.push({
      severity: "warning",
      code: "unreachable",
      message: `${nodeDisplayName(node.config, specs.get(node.id))} isn't reachable from the first step`,
      nodeId: node.id,
    });
  }
  return issues;
}

export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === "error");
}
