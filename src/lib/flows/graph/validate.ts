import { nodeDisplayName, type NodeRegistry } from "@/lib/flows/graph/registry";
import type {
  ConfigField,
  FlowGraph,
  GraphEdge,
  GraphNode,
  NodeTypeSpec,
  ValidationIssue,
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
  const issues: ValidationIssue[] = [];
  const name = nodeDisplayName(node.config, spec);
  for (const field of spec.fields) {
    const value = node.config[field.key];
    if (field.required && isEmpty(value)) {
      issues.push({
        severity: "error",
        code: "missing_value",
        message: `${name}: ${field.label} needs input`,
        nodeId: node.id,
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
        nodeId: node.id,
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
export function upgradeGraph(graph: FlowGraph, registry: NodeRegistry): FlowGraph {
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
  graph: FlowGraph,
  registry: NodeRegistry,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (graph.nodes.length === 0) {
    return [
      { severity: "error", code: "empty", message: "Add a Start node to begin" },
    ];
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

  const triggers = graph.nodes.filter((n) => specs.get(n.id)?.role === "trigger");
  if (triggers.length !== 1) {
    issues.push({
      severity: "error",
      code: "trigger_count",
      message:
        triggers.length === 0
          ? "A flow needs a Start node"
          : "A flow can only have one Start node",
      nodeId: triggers[1]?.id,
    });
  }

  for (const node of graph.nodes) {
    const spec = specs.get(node.id);
    if (!spec) continue;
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
      } else if (port.outcome !== "default") {
        issues.push({
          severity: "warning",
          code: "unconnected_output",
          message: `${nodeDisplayName(node.config, spec)}: ${port.label} isn't connected — work stops there`,
          nodeId: node.id,
        });
      }
    }
  }

  const trigger = triggers[0];
  if (trigger) {
    issues.push(...structureIssues(graph, trigger.id, specs));
  }
  return issues;
}

/** Back edges (cycles) and nodes not reachable from the trigger. */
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
            message: `${spec?.label ?? "This step"} can't loop back — only human gates and scripts may route work to an earlier step`,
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
      message: `${nodeDisplayName(node.config, specs.get(node.id))} isn't reachable from Start`,
      nodeId: node.id,
    });
  }
  return issues;
}

export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((issue) => issue.severity === "error");
}
