import { sql } from "@/lib/db";
import {
  compileGraph,
  diffGraphs,
  graphFromFlowDefinition,
  nodeRegistry,
  parseGraph,
  type FlowGraph,
  type GraphNode,
  type NodeRegistry,
  type ValidationIssue,
} from "@/lib/flows/graph";
import { draftFlowGraph } from "@/lib/flows/graph/draft";
import {
  formatFlowInputsBlock,
  type FlowDefinition,
  type FlowInputField,
  type StageType,
} from "@/lib/flows/types";
import { createId } from "@/lib/id";
import type { TextModel } from "@/lib/models/types";

/**
 * Dynamic flow strategies: before a flow starts, the model tailors the
 * flow's steps to the brief. Safety rules are checked here in code, not left
 * to the prompt, and any failure falls back to the base steps — deriving a
 * strategy never stops a flow from starting.
 */

export const STRATEGY_PREFIX = "strategy:";
export const MAX_STRATEGY_STEPS = 12;

export type StrategyStatus =
  | "proposed"
  | "approved"
  | "fallback"
  | "started"
  | "discarded";

export function strategyFlowKey(strategyId: string): string {
  return `${STRATEGY_PREFIX}${strategyId}`;
}

export function parseStrategyKey(key: string | null | undefined): string | null {
  const match = /^strategy:([a-z0-9_]+)$/i.exec(key ?? "");
  return match ? match[1]! : null;
}

function isStep(node: GraphNode, registry: NodeRegistry): boolean {
  return registry.get(node.type)?.role === "step";
}

function configText(node: GraphNode, key: string): string {
  const value = node.config[key];
  return typeof value === "string" ? value.trim() : "";
}

function stepLimit(base: FlowGraph, registry: NodeRegistry): number {
  return Math.max(
    MAX_STRATEGY_STEPS,
    base.nodes.filter((n) => isStep(n, registry)).length,
  );
}

/**
 * Rules a strategy must keep, as messages the model can act on (empty = ok):
 * every base human gate stays (same id), no script path or HTTP URL that the
 * base flow doesn't already use, and a bounded number of steps.
 */
export function checkStrategyInvariants(
  base: FlowGraph,
  derived: FlowGraph,
  registry: NodeRegistry = nodeRegistry,
): string[] {
  const violations: string[] = [];
  const derivedById = new Map(derived.nodes.map((n) => [n.id, n]));

  const isApprovalGate = (type: string) =>
    type === "stage.human" || type === "stage.meeting";
  for (const gate of base.nodes.filter((n) => isApprovalGate(n.type))) {
    const kept = derivedById.get(gate.id);
    if (!kept || !isApprovalGate(kept.type)) {
      const label = gate.type === "stage.meeting" ? "AI meeting" : "human gate";
      violations.push(
        `Keep the ${label} "${gate.id}" (${configText(gate, "name") || "approval"}); approvals can't be removed.`,
      );
    }
  }

  const basePaths = new Set(
    base.nodes.filter((n) => n.type === "stage.script").map((n) => configText(n, "path")),
  );
  const baseUrls = new Set(
    base.nodes.filter((n) => n.type === "stage.http").map((n) => configText(n, "url")),
  );
  for (const node of derived.nodes) {
    if (node.type === "stage.script" && !basePaths.has(configText(node, "path"))) {
      violations.push(
        `Step "${node.id}" uses script "${configText(node, "path") || "(none)"}", which the base flow doesn't use. Only use scripts from the current flow.`,
      );
    }
    if (node.type === "stage.http" && !baseUrls.has(configText(node, "url"))) {
      violations.push(
        `Step "${node.id}" calls a URL the base flow doesn't call. Only use HTTP requests from the current flow.`,
      );
    }
  }

  const limit = stepLimit(base, registry);
  const steps = derived.nodes.filter((n) => isStep(n, registry)).length;
  if (steps > limit) {
    violations.push(`Use at most ${limit} steps (you used ${steps}).`);
  }
  return violations;
}

/**
 * Whether a person must approve before the strategy runs: anything beyond
 * agent-prompt edits (steps added/removed/rewired, gates or scripts changed)
 * or validation warnings and missing values.
 */
export function strategyNeedsReview(
  base: FlowGraph,
  derived: FlowGraph,
  issues: ValidationIssue[],
): boolean {
  if (issues.some((i) => i.severity === "warning" || i.code === "missing_value")) {
    return true;
  }
  if (base.entry !== derived.entry) return true;
  const diff = diffGraphs(base, derived);
  if (
    diff.addedNodes.length ||
    diff.removedNodes.length ||
    diff.addedEdges.length ||
    diff.removedEdges.length
  ) {
    return true;
  }
  const baseById = new Map(base.nodes.map((n) => [n.id, n]));
  return diff.changedNodes.some((id) => {
    const before = baseById.get(id)!;
    const after = derived.nodes.find((n) => n.id === id)!;
    if (before.type !== after.type || after.type !== "stage.agent") return true;
    return (
      JSON.stringify([...(before.endPorts ?? [])].sort()) !==
      JSON.stringify([...(after.endPorts ?? [])].sort())
    );
  });
}

export type StrategyStep = {
  id: string;
  name: string;
  type: StageType;
  change: "same" | "changed" | "added";
};

export type StrategySteps = {
  steps: StrategyStep[];
  removed: Omit<StrategyStep, "change">[];
};

function stepView(node: GraphNode): Omit<StrategyStep, "change"> {
  return {
    id: node.id,
    name: configText(node, "name") || node.id,
    type: node.type.replace(/^stage\./, "") as StageType,
  };
}

/** Steps in run order (walked from the entry), marked against the base. */
export function describeStrategySteps(
  base: FlowGraph,
  derived: FlowGraph,
  registry: NodeRegistry = nodeRegistry,
): StrategySteps {
  const diff = diffGraphs(base, derived);
  const byId = new Map(derived.nodes.map((n) => [n.id, n]));
  const order: string[] = [];
  const queue = derived.entry ? [derived.entry] : [];
  while (queue.length) {
    const id = queue.shift()!;
    const node = byId.get(id);
    if (!node || order.includes(id)) continue;
    order.push(id);
    const ports = registry.get(node.type)?.outputs ?? [];
    for (const port of ports) {
      const edge = derived.edges.find((e) => e.source === id && e.sourcePort === port.id);
      if (edge) queue.push(edge.target);
    }
  }
  for (const node of derived.nodes) if (!order.includes(node.id)) order.push(node.id);

  const steps = order
    .map((id) => byId.get(id)!)
    .filter((node) => isStep(node, registry))
    .map((node) => ({
      ...stepView(node),
      change: diff.addedNodes.includes(node.id)
        ? ("added" as const)
        : diff.changedNodes.includes(node.id)
          ? ("changed" as const)
          : ("same" as const),
    }));
  const removed = base.nodes
    .filter((n) => diff.removedNodes.includes(n.id) && isStep(n, registry))
    .map(stepView);
  return { steps, removed };
}

export type DerivedStrategy =
  | {
      ok: true;
      baseGraph: FlowGraph;
      graph: FlowGraph;
      rationale: string;
      issues: ValidationIssue[];
      reviewRequired: boolean;
      attempts: number;
    }
  | { ok: false; baseGraph: FlowGraph; reason: string };

function strategyInstructions(base: FlowGraph, limit: number): string {
  const scripts = base.nodes
    .filter((n) => n.type === "stage.script")
    .map((n) => configText(n, "path"));
  const gates = base.nodes
    .filter((n) => n.type === "stage.human" || n.type === "stage.meeting")
    .map((n) => n.id);
  return [
    "You are tailoring an existing flow to ONE specific job (a strategy), not designing a new flow.",
    "Strategy rules:",
    "- Prefer the current steps. Tailor agent role prompts to this job; add, remove or reorder steps only when the job clearly needs it.",
    "- Keep the ids of steps you keep.",
    gates.length
      ? `- Keep every human gate / AI meeting: ${gates.join(", ")} (same ids). You may add more.`
      : "- You may add human gates or AI meetings where a person should decide.",
    scripts.length
      ? `- Script steps may only use these scripts: ${[...new Set(scripts)].join(", ")}.`
      : "- Don't add script steps.",
    "- Only use HTTP requests that are already in the current flow.",
    `- Use at most ${limit} steps.`,
    'Add a top-level "rationale" string to the JSON: one to three sentences on why these steps fit this job.',
  ].join("\n");
}

/**
 * Brief → strategy. Starts from the base flow's graph, asks the model for the
 * steps this job needs, and enforces the invariants as retry feedback. Any
 * failure returns `ok: false` with a reason so the caller falls back.
 */
export async function deriveStrategy(input: {
  baseFlow: FlowDefinition;
  inputs: Record<string, string>;
  model: TextModel | null;
  notes?: string;
  registry?: NodeRegistry;
}): Promise<DerivedStrategy> {
  const registry = input.registry ?? nodeRegistry;
  const baseGraph = graphFromFlowDefinition(input.baseFlow, registry);
  if (!input.model) {
    return { ok: false, baseGraph, reason: "No model is configured, so the standard steps were used." };
  }
  const brief = formatFlowInputsBlock(input.inputs, input.baseFlow.inputs);
  const prompt = [
    `Flow: ${input.baseFlow.name} — ${input.baseFlow.description}`,
    brief || "(no brief given)",
    input.notes?.trim() ? `Reviewer notes for this strategy:\n${input.notes.trim().slice(0, 2000)}` : "",
    "Return the steps this specific job needs, plus a short rationale.",
  ]
    .filter(Boolean)
    .join("\n\n");

  const result = await draftFlowGraph({
    prompt,
    current: baseGraph,
    model: input.model,
    registry,
    instructions: strategyInstructions(baseGraph, stepLimit(baseGraph, registry)),
    check: (graph) => checkStrategyInvariants(baseGraph, graph, registry),
  });
  if (!result.ok) {
    return { ok: false, baseGraph, reason: `Strategy couldn't be derived (${result.error}), so the standard steps were used.` };
  }
  const graph: FlowGraph = { ...result.graph, inputs: baseGraph.inputs };
  try {
    compileGraph(graph, { key: "strategy:check", name: "check", description: "" }, registry);
  } catch (error) {
    const message = error instanceof Error ? error.message : "invalid steps";
    return { ok: false, baseGraph, reason: `Strategy couldn't be compiled (${message}), so the standard steps were used.` };
  }
  const rationale =
    typeof result.raw.rationale === "string" ? result.raw.rationale.trim().slice(0, 1200) : "";
  return {
    ok: true,
    baseGraph,
    graph,
    rationale,
    issues: result.issues,
    reviewRequired: strategyNeedsReview(baseGraph, graph, result.issues),
    attempts: result.attempts,
  };
}

// ---------------------------------------------------------------------------
// Storage

export type FlowStrategy = {
  id: string;
  organizationId: string;
  baseFlowKey: string;
  baseFlowName: string;
  baseInputs: FlowInputField[];
  inputs: Record<string, string>;
  baseGraph: FlowGraph;
  graph: FlowGraph | null;
  rationale: string;
  issues: ValidationIssue[];
  reviewRequired: boolean;
  status: StrategyStatus;
  fallbackReason: string | null;
  workItemId: string | null;
  model: string | null;
  createdBy: string;
  createdAt: string;
};

type StrategyRow = {
  id: string;
  organization_id: string;
  base_flow_key: string;
  base_flow_name: string;
  base_inputs: unknown;
  inputs: unknown;
  base_graph: unknown;
  graph: unknown;
  rationale: string;
  issues: unknown;
  review_required: boolean;
  status: StrategyStatus;
  fallback_reason: string | null;
  work_item_id: string | null;
  model: string | null;
  created_by: string;
  created_at: unknown;
};

function json<T>(raw: unknown, fallback: T): T {
  if (raw == null) return fallback;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

function fromRow(row: StrategyRow): FlowStrategy {
  return {
    id: row.id,
    organizationId: row.organization_id,
    baseFlowKey: row.base_flow_key,
    baseFlowName: row.base_flow_name,
    baseInputs: json<FlowInputField[]>(row.base_inputs, []),
    inputs: json<Record<string, string>>(row.inputs, {}),
    baseGraph: parseGraph(row.base_graph ?? {}),
    graph: row.graph == null ? null : parseGraph(row.graph),
    rationale: row.rationale ?? "",
    issues: json<ValidationIssue[]>(row.issues, []),
    reviewRequired: Boolean(row.review_required),
    status: row.status,
    fallbackReason: row.fallback_reason,
    workItemId: row.work_item_id,
    model: row.model,
    createdBy: row.created_by,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

/** Save a derived strategy (or its fallback) as an immutable record. */
export async function saveStrategy(input: {
  organizationId: string;
  actorSub: string;
  baseFlow: FlowDefinition;
  inputs: Record<string, string>;
  derived: DerivedStrategy;
  model?: string | null;
}): Promise<FlowStrategy> {
  const id = createId("fst");
  const { derived } = input;
  await sql(
    `insert into flow_strategies (
       id, organization_id, base_flow_key, base_flow_name, base_inputs, inputs,
       base_graph, graph, rationale, issues, review_required, status,
       fallback_reason, model, created_by
     ) values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb, $9,
               $10::jsonb, $11, $12, $13, $14, $15)`,
    [
      id,
      input.organizationId,
      input.baseFlow.key,
      input.baseFlow.name,
      JSON.stringify(input.baseFlow.inputs),
      JSON.stringify(input.inputs),
      JSON.stringify(derived.baseGraph),
      derived.ok ? JSON.stringify(derived.graph) : null,
      derived.ok ? derived.rationale : "",
      JSON.stringify(derived.ok ? derived.issues : []),
      derived.ok ? derived.reviewRequired : false,
      derived.ok ? "proposed" : "fallback",
      derived.ok ? null : derived.reason,
      input.model ?? null,
      input.actorSub,
    ],
  );
  return (await getStrategy(input.organizationId, id))!;
}

export async function getStrategy(
  organizationId: string,
  strategyId: string,
): Promise<FlowStrategy | null> {
  const row = (
    await sql<StrategyRow>(
      `select * from flow_strategies where id = $1 and organization_id = $2`,
      [strategyId, organizationId],
    )
  )[0];
  return row ? fromRow(row) : null;
}

/** The strategy (applied or fallback) an item was started with, if any. */
export async function getStrategyForWorkItem(
  organizationId: string,
  workItemId: string,
): Promise<FlowStrategy | null> {
  const row = (
    await sql<StrategyRow>(
      `select * from flow_strategies
       where work_item_id = $1 and organization_id = $2
       order by created_at desc limit 1`,
      [workItemId, organizationId],
    )
  )[0];
  return row ? fromRow(row) : null;
}

export async function setStrategyStatus(input: {
  strategyId: string;
  status: StrategyStatus;
  actorSub?: string;
  workItemId?: string;
}): Promise<void> {
  await sql(
    `update flow_strategies
     set status = $1,
         decided_by = coalesce($2, decided_by),
         decided_at = case when $2::text is null then decided_at else now() end,
         work_item_id = coalesce($3, work_item_id)
     where id = $4`,
    [input.status, input.actorSub ?? null, input.workItemId ?? null, input.strategyId],
  );
}

/** The strategy's runnable definition: its steps, the base flow's inputs. */
export function compileStrategy(
  strategy: FlowStrategy,
  registry: NodeRegistry = nodeRegistry,
): FlowDefinition | undefined {
  if (!strategy.graph) return undefined;
  try {
    const compiled = compileGraph(
      strategy.graph,
      {
        key: strategyFlowKey(strategy.id),
        name: `${strategy.baseFlowName || "Flow"} · tailored`,
        description: strategy.rationale,
      },
      registry,
    );
    return { ...compiled, inputs: strategy.baseInputs };
  } catch {
    return undefined;
  }
}

/** Resolve `strategy:<id>`; immutable, so it keeps working after base edits. */
export async function resolveStrategyFlow(
  key: string,
  organizationId: string,
): Promise<FlowDefinition | undefined> {
  const id = parseStrategyKey(key);
  if (!id) return undefined;
  const strategy = await getStrategy(organizationId, id);
  return strategy ? compileStrategy(strategy) : undefined;
}

/** Markdown block added to the item body so every agent sees the plan. */
export function formatStrategyBlock(strategy: FlowStrategy): string {
  if (!strategy.graph) return "";
  const { steps } = describeStrategySteps(strategy.baseGraph, strategy.graph);
  return [
    "### Strategy",
    strategy.rationale,
    ...steps.map((step, index) => `${index + 1}. ${step.name} (${step.type})`),
  ]
    .filter(Boolean)
    .join("\n");
}

export function sameInputs(
  a: Record<string, string>,
  b: Record<string, string>,
): boolean {
  const norm = (value: Record<string, string>) =>
    JSON.stringify(
      Object.entries(value)
        .filter(([, v]) => String(v ?? "").trim())
        .map(([k, v]) => [k, String(v).trim()])
        .sort(([x], [y]) => x!.localeCompare(y!)),
    );
  return norm(a) === norm(b);
}

/** What the wizard and the item page show. */
export type StrategyView = {
  id: string;
  status: StrategyStatus;
  baseFlowName: string;
  rationale: string;
  reviewRequired: boolean;
  fallbackReason: string | null;
  steps: StrategyStep[];
  removed: Omit<StrategyStep, "change">[];
  issues: string[];
};

export function strategyView(strategy: FlowStrategy): StrategyView {
  const described = strategy.graph
    ? describeStrategySteps(strategy.baseGraph, strategy.graph)
    : describeStrategySteps(strategy.baseGraph, strategy.baseGraph);
  return {
    id: strategy.id,
    status: strategy.status,
    baseFlowName: strategy.baseFlowName,
    rationale: strategy.rationale,
    reviewRequired: strategy.reviewRequired,
    fallbackReason: strategy.fallbackReason,
    steps: described.steps,
    removed: described.removed,
    issues: strategy.issues
      .filter((i) => i.severity === "warning" || i.code === "missing_value")
      .map((i) => i.message),
  };
}
