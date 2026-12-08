import { applyLayout } from "@/lib/flows/graph/layout";
import { availableNodeTypes, type NodeRegistry } from "@/lib/flows/graph/registry";
import { upgradeGraphSchema } from "@/lib/flows/graph/schema";
import {
  FLOW_GRAPH_SCHEMA_VERSION,
  type ConfigField,
  type FlowGraph,
  type GraphEdge,
  type GraphNode,
  type NodeTypeSpec,
  type ValidationIssue,
} from "@/lib/flows/graph/types";
import { resolveEntry, validateGraph } from "@/lib/flows/graph/validate";
import type { TextModel } from "@/lib/models/types";

export const MAX_DRAFT_RETRIES = 2;
const MAX_NODES = 40;

export type DraftResult =
  | {
      ok: true;
      graph: FlowGraph;
      issues: ValidationIssue[];
      attempts: number;
      /** The model's parsed reply, for callers that ask for extra keys. */
      raw: Record<string, unknown>;
    }
  | { ok: false; error: string; attempts: number };

function describeField(field: ConfigField): string {
  const options =
    field.kind === "select" || field.kind === "multiselect"
      ? ` one of [${field.options.map((o) => o.value).join(", ")}]`
      : "";
  const kind =
    field.kind === "multiselect"
      ? "string[]"
      : field.kind === "boolean"
        ? "boolean"
        : "string";
  return `      - ${field.key}: ${kind}${options}${field.required ? " (required)" : ""} — ${field.label}`;
}

/** Compact catalog of node types for the model, built from the registry. */
export function describeNodeTypes(registry: NodeRegistry): string {
  return availableNodeTypes(registry)
    .map((spec) => {
      const outputs = spec.outputs.length
        ? spec.outputs.map((p) => `${p.id} (${p.label})`).join(", ")
        : "none";
      const inputs = spec.inputs.length
        ? spec.inputs.map((p) => p.id).join(", ")
        : "none";
      const fields = spec.fields.length
        ? `\n    config:\n${spec.fields.map(describeField).join("\n")}`
        : "";
      return [
        `- type "${spec.type}" (${spec.role}): ${spec.label} — ${spec.description}`,
        `    input ports: ${inputs}; output ports: ${outputs}${spec.allowCycles ? "; outputs may loop back to earlier steps" : ""}`,
      ].join("\n") + fields;
    })
    .join("\n");
}

function systemPrompt(registry: NodeRegistry, extra?: string): string {
  const lines = [
    "You design Consol flows: directed graphs of step nodes that move a work item from its first step to completion.",
    "Use ONLY the node types listed below. There are no start or end nodes: set \"entry\" to the id of the first step.",
    "Leave an output port unconnected to finish the flow there. Each output port connects to at most one node. Only node types marked as allowed may loop back to earlier steps.",
    "To make a failure or reject output finish the flow, leave it unconnected and list its port id in that node's \"endPorts\".",
    "",
    "Rules:",
    "- Node ids: short lowercase slugs (e.g. \"spec\", \"review\"). When editing, KEEP the ids of nodes you don't change.",
    "- Fill config from what the user said. If a required value wasn't given and can't be reasonably inferred (a name, a person, a URL), leave it as an empty string. Never invent specifics.",
    "- Give each step a short name. Agent role prompts should state the agent's job in one or two sentences.",
    "- Don't include positions; layout is automatic.",
    "",
    "Node types:",
    describeNodeTypes(registry),
    "",
    "Reply with JSON only, no prose:",
    '{"entry":"spec","nodes":[{"id":"spec","type":"stage.agent","config":{…}}, …],"edges":[{"source":"spec","sourcePort":"done","target":"review"}, …]}',
  ];
  if (extra?.trim()) lines.push("", extra.trim());
  return lines.join("\n");
}

/** Pull the first JSON object out of a model reply (tolerates code fences). */
export function parseDraftJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(text.slice(start, end + 1)) as unknown;
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function slug(value: unknown, fallback: string): string {
  const text = typeof value === "string" ? value : "";
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || fallback
  );
}

function coerceConfig(spec: NodeTypeSpec, raw: unknown): Record<string, unknown> {
  const source =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const config: Record<string, unknown> = { ...spec.defaults };
  for (const field of spec.fields) {
    if (!(field.key in source)) continue;
    const value = source[field.key];
    switch (field.kind) {
      case "string":
      case "text":
        config[field.key] = typeof value === "string" ? value.trim() : "";
        break;
      case "select":
        config[field.key] =
          typeof value === "string" && field.options.some((o) => o.value === value)
            ? value
            : "";
        break;
      case "multiselect":
        config[field.key] = Array.isArray(value)
          ? value.filter(
              (entry): entry is string =>
                typeof entry === "string" &&
                field.options.some((o) => o.value === entry),
            )
          : [];
        break;
      case "boolean":
        config[field.key] = value === true;
        break;
    }
  }
  return config;
}

/**
 * Turn the model's JSON into a graph: unknown keys are dropped, config is
 * coerced to each type's fields, and positions come from the layout (or the
 * current flow when only configs changed). Unknown node types are kept so
 * validation reports them and the model can retry.
 */
export function graphFromDraft(
  json: Record<string, unknown>,
  registry: NodeRegistry,
  current?: FlowGraph | null,
): FlowGraph {
  const rawNodes = Array.isArray(json.nodes) ? json.nodes.slice(0, MAX_NODES) : [];
  const nodes: GraphNode[] = [];
  const ids = new Set<string>();
  for (const [index, entry] of rawNodes.entries()) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Record<string, unknown>;
    let id = slug(raw.id, `node-${index + 1}`);
    while (ids.has(id)) id = `${id}-${index + 1}`;
    ids.add(id);
    const type = typeof raw.type === "string" ? raw.type : "";
    const spec = registry.get(type);
    const node: GraphNode = {
      id,
      type,
      typeVersion: spec?.version ?? 1,
      position: { x: 0, y: 0 },
      config: spec ? coerceConfig(spec, raw.config) : {},
    };
    const endPorts = Array.isArray(raw.endPorts)
      ? raw.endPorts.filter(
          (port): port is string =>
            typeof port === "string" && Boolean(spec?.outputs.some((p) => p.id === port)),
        )
      : [];
    if (endPorts.length) node.endPorts = [...new Set(endPorts)].sort();
    nodes.push(node);
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));
  const edges: GraphEdge[] = [];
  const rawEdges = Array.isArray(json.edges) ? json.edges : [];
  for (const entry of rawEdges) {
    if (!entry || typeof entry !== "object") continue;
    const raw = entry as Record<string, unknown>;
    const source = slug(raw.source, "");
    const target = slug(raw.target, "");
    const sourceNode = byId.get(source);
    const targetNode = byId.get(target);
    if (!sourceNode || !targetNode) continue;
    const sourceSpec = registry.get(sourceNode.type);
    const targetSpec = registry.get(targetNode.type);
    const sourcePort =
      typeof raw.sourcePort === "string"
        ? raw.sourcePort
        : (sourceSpec?.outputs[0]?.id ?? "out");
    const targetPort =
      typeof raw.targetPort === "string"
        ? raw.targetPort
        : (targetSpec?.inputs[0]?.id ?? "in");
    const id = `e-${source}-${sourcePort}`;
    if (edges.some((e) => e.id === id)) continue;
    edges.push({ id, source, sourcePort, target, targetPort });
  }

  const drafted: FlowGraph = { schemaVersion: FLOW_GRAPH_SCHEMA_VERSION, nodes, edges };
  const entry = slug(json.entry, "");
  if (entry && byId.has(entry)) {
    drafted.entry = entry;
  } else if (current?.entry && byId.has(current.entry)) {
    drafted.entry = current.entry;
  }
  if (current?.inputs) drafted.inputs = current.inputs;
  // Models sometimes still emit Start/Done; fold them into entry/endPorts.
  const graph = upgradeGraphSchema(drafted);
  const currentPositions = new Map(
    (current?.nodes ?? []).map((n) => [n.id, n.position]),
  );
  const keepsLayout =
    current != null &&
    graph.nodes.length > 0 &&
    graph.nodes.every((n) => currentPositions.has(n.id));
  if (keepsLayout) {
    return {
      ...graph,
      nodes: graph.nodes.map((n) => ({ ...n, position: currentPositions.get(n.id)! })),
    };
  }
  const root = resolveEntry(graph, registry);
  return applyLayout(graph, root.ok ? root.id : undefined);
}

/** Missing values are fine in a draft (flagged for the user); the rest isn't. */
function blockingIssues(issues: ValidationIssue[]): ValidationIssue[] {
  return issues.filter(
    (issue) => issue.severity === "error" && issue.code !== "missing_value",
  );
}

function currentForPrompt(graph: FlowGraph): string {
  return JSON.stringify({
    entry: graph.entry,
    nodes: graph.nodes.map(({ id, type, config, endPorts }) =>
      endPorts?.length ? { id, type, config, endPorts } : { id, type, config },
    ),
    edges: graph.edges.map(({ source, sourcePort, target, targetPort }) => ({
      source,
      sourcePort,
      target,
      targetPort,
    })),
  });
}

/**
 * Describe → flow. Asks the model for a graph, validates it against the
 * registry, and feeds errors back for up to MAX_DRAFT_RETRIES retries.
 * Saves nothing; the caller previews the result.
 */
export async function draftFlowGraph(input: {
  prompt: string;
  current?: FlowGraph | null;
  model: TextModel;
  registry: NodeRegistry;
  maxRetries?: number;
  /** Appended to the system prompt (e.g. extra reply keys). */
  instructions?: string;
  /** Caller rules checked in code; violations are fed back like errors. */
  check?: (graph: FlowGraph) => string[];
}): Promise<DraftResult> {
  const { registry, model } = input;
  const maxRetries = input.maxRetries ?? MAX_DRAFT_RETRIES;
  const base = [
    input.current && input.current.nodes.length
      ? `Current flow (change it as requested, keeping everything else):\n${currentForPrompt(input.current)}\n`
      : "",
    `Request:\n${input.prompt.trim()}`,
  ]
    .filter(Boolean)
    .join("\n");

  let feedback = "";
  let lastError = "The model didn't return a flow.";
  for (let attempt = 1; attempt <= maxRetries + 1; attempt += 1) {
    let reply: string;
    try {
      reply = await model.generate({
        system: systemPrompt(registry, input.instructions),
        prompt: feedback ? `${base}\n\n${feedback}` : base,
        effort: "medium",
      });
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "The model call failed.",
        attempts: attempt,
      };
    }
    const json = parseDraftJson(reply);
    if (!json) {
      lastError = "The model's reply wasn't valid flow JSON.";
      feedback = "Your previous reply was not valid JSON. Reply with the JSON object only.";
      continue;
    }
    const graph = graphFromDraft(json, registry, input.current);
    const issues = validateGraph(graph, registry);
    const problems = blockingIssues(issues).map((issue) => issue.message);
    if (problems.length === 0 && input.check) problems.push(...input.check(graph));
    if (problems.length === 0) {
      return { ok: true, graph, issues, attempts: attempt, raw: json };
    }
    lastError = problems[0]!;
    feedback = [
      "Your previous flow had these problems. Fix them and reply with the full corrected JSON:",
      ...problems.slice(0, 12).map((problem) => `- ${problem}`),
      `Previous flow: ${currentForPrompt(graph)}`,
    ].join("\n");
  }
  return {
    ok: false,
    error: `Couldn't draft a valid flow: ${lastError}`,
    attempts: maxRetries + 1,
  };
}
