"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { getFlow } from "@/lib/flows";
import {
  createCustomFlow,
  CustomFlowError,
  deleteCustomFlow,
  duplicateCustomFlow,
  getCustomFlow,
  renameCustomFlow,
  restoreCustomFlowVersion,
  saveCustomFlowVersion,
  type CustomFlowStatus,
} from "@/lib/flows/custom";
import {
  diffGraphs,
  graphFromFlowDefinition,
  nodeRegistry,
  parseGraph,
  starterGraph,
  type FlowGraph,
  type GraphDiff,
  type ValidationIssue,
} from "@/lib/flows/graph";
import { draftFlowGraph } from "@/lib/flows/graph/draft";
import {
  createTrigger,
  deleteTrigger,
  getTrigger,
  listFlowTriggers,
  rotateTriggerToken,
  TriggerError,
  updateTrigger,
  type FlowTriggerSummary,
} from "@/lib/flows/triggers";

const MAX_GRAPH_NODES = 100;
const MAX_GRAPH_EDGES = 300;

async function viewerOrg() {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    throw new Error("Forbidden");
  }
  return { viewer, org };
}

/** Client graphs are untrusted: re-parse to our shape and bound the size. */
function sanitizeGraph(raw: unknown): FlowGraph {
  const graph = parseGraph(raw);
  if (graph.nodes.length > MAX_GRAPH_NODES || graph.edges.length > MAX_GRAPH_EDGES) {
    throw new CustomFlowError(
      `Flows are limited to ${MAX_GRAPH_NODES} nodes and ${MAX_GRAPH_EDGES} connections.`,
    );
  }
  return graph;
}

function revalidateFlowPaths(flowId?: string) {
  revalidatePath("/app/flows");
  revalidatePath("/app/work/new");
  if (flowId) revalidatePath(`/app/flows/edit/${flowId}`);
}

/** New flow: blank starter, or a copy of a built-in template. */
export async function createCustomFlowAction(formData: FormData) {
  const { viewer, org } = await viewerOrg();
  const templateKey = String(formData.get("templateKey") ?? "").trim();
  const template = templateKey ? getFlow(templateKey) : undefined;
  const name =
    String(formData.get("name") ?? "").trim() ||
    (template ? `${template.name} (custom)` : "Untitled flow");
  const loaded = await createCustomFlow({
    organizationId: org.id,
    actorSub: viewer.sub,
    name,
    description: template?.description ?? String(formData.get("description") ?? ""),
    graph: template
      ? graphFromFlowDefinition(template, nodeRegistry)
      : starterGraph(nodeRegistry),
    status: "draft",
    source: template ? "template" : "manual",
  });
  revalidateFlowPaths();
  redirect(`/app/flows/edit/${loaded.flow.id}`);
}

export type SaveFlowResult =
  | {
      ok: true;
      versionNumber: number;
      status: CustomFlowStatus;
      issues: ValidationIssue[];
    }
  | { ok: false; error: string; issues: ValidationIssue[] };

export async function saveCustomFlowAction(input: {
  flowId: string;
  name: string;
  description: string;
  graph: unknown;
  status: CustomFlowStatus;
  source?: string;
  prompt?: string | null;
}): Promise<SaveFlowResult> {
  const { viewer, org } = await viewerOrg();
  try {
    const { loaded, issues } = await saveCustomFlowVersion({
      organizationId: org.id,
      flowId: String(input.flowId),
      actorSub: viewer.sub,
      graph: sanitizeGraph(input.graph),
      status: input.status === "active" ? "active" : "draft",
      name: String(input.name ?? ""),
      description: String(input.description ?? ""),
      source: input.source,
      prompt: input.prompt ? String(input.prompt) : null,
    });
    revalidateFlowPaths(loaded.flow.id);
    return {
      ok: true,
      versionNumber: Number(loaded.version.version_number),
      status: loaded.version.status,
      issues,
    };
  } catch (error) {
    if (error instanceof CustomFlowError) {
      return { ok: false, error: error.message, issues: error.issues };
    }
    throw error;
  }
}

export async function renameCustomFlowAction(formData: FormData) {
  const { org } = await viewerOrg();
  const flowId = String(formData.get("flowId") ?? "");
  await renameCustomFlow({
    organizationId: org.id,
    flowId,
    name: String(formData.get("name") ?? ""),
    description:
      formData.get("description") === null
        ? undefined
        : String(formData.get("description")),
  });
  revalidateFlowPaths(flowId);
}

export async function duplicateCustomFlowAction(formData: FormData) {
  const { viewer, org } = await viewerOrg();
  await duplicateCustomFlow({
    organizationId: org.id,
    flowId: String(formData.get("flowId") ?? ""),
    actorSub: viewer.sub,
  });
  revalidateFlowPaths();
}

export async function deleteCustomFlowAction(formData: FormData) {
  const { viewer, org } = await viewerOrg();
  const flowId = String(formData.get("flowId") ?? "");
  await deleteCustomFlow({ organizationId: org.id, flowId, actorSub: viewer.sub });
  revalidateFlowPaths(flowId);
  if (formData.get("redirect") === "1") redirect("/app/flows");
}

export type RestoreFlowResult =
  | { ok: true; graph: FlowGraph; versionNumber: number; status: CustomFlowStatus }
  | { ok: false; error: string };

export async function restoreCustomFlowVersionAction(input: {
  flowId: string;
  versionId: string;
}): Promise<RestoreFlowResult> {
  const { viewer, org } = await viewerOrg();
  try {
    const loaded = await restoreCustomFlowVersion({
      organizationId: org.id,
      flowId: String(input.flowId),
      versionId: String(input.versionId),
      actorSub: viewer.sub,
    });
    revalidateFlowPaths(loaded.flow.id);
    return {
      ok: true,
      graph: loaded.graph,
      versionNumber: Number(loaded.version.version_number),
      status: loaded.version.status,
    };
  } catch (error) {
    if (error instanceof CustomFlowError) return { ok: false, error: error.message };
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Triggers                                                            */
/* ------------------------------------------------------------------ */

export type TriggerActionResult =
  | { ok: true; triggers: FlowTriggerSummary[]; token?: string }
  | { ok: false; error: string };

/**
 * Run a trigger op and answer with the flow's refreshed trigger list. `run`
 * returns the flow key it acted on (from the stored trigger, never the
 * client) and, for API triggers, the one-time token.
 */
async function triggerResult(
  organizationId: string,
  run: () => Promise<{ flowKey: string; token?: string | null }>,
): Promise<TriggerActionResult> {
  try {
    const { flowKey, token } = await run();
    revalidatePath("/app/flows", "layout");
    return {
      ok: true,
      triggers: await listFlowTriggers(organizationId, flowKey),
      ...(token ? { token } : {}),
    };
  } catch (error) {
    if (error instanceof TriggerError) return { ok: false, error: error.message };
    throw error;
  }
}

async function ownedTrigger(organizationId: string, id: unknown) {
  const trigger = await getTrigger(organizationId, String(id ?? ""));
  if (!trigger) throw new TriggerError("Trigger not found");
  return trigger;
}

export async function listTriggersAction(input: {
  flowKey: string;
}): Promise<TriggerActionResult> {
  const { org } = await viewerOrg();
  return triggerResult(org.id, async () => ({ flowKey: String(input.flowKey ?? "") }));
}

export async function createTriggerAction(input: {
  flowKey: string;
  kind: string;
  name: string;
  config?: unknown;
}): Promise<TriggerActionResult> {
  const { viewer, org } = await viewerOrg();
  return triggerResult(org.id, async () => {
    const { trigger, token } = await createTrigger({
      organizationId: org.id,
      actorSub: viewer.sub,
      flowKey: String(input.flowKey ?? ""),
      kind: String(input.kind ?? ""),
      name: String(input.name ?? ""),
      config: input.config ?? {},
    });
    return { flowKey: trigger.flowKey, token };
  });
}

export async function updateTriggerAction(input: {
  id: string;
  name?: string;
  enabled?: boolean;
  config?: unknown;
}): Promise<TriggerActionResult> {
  const { org } = await viewerOrg();
  return triggerResult(org.id, async () => {
    const trigger = await ownedTrigger(org.id, input.id);
    await updateTrigger({
      organizationId: org.id,
      id: trigger.id,
      name: input.name === undefined ? undefined : String(input.name),
      enabled: input.enabled === undefined ? undefined : input.enabled === true,
      config: input.config,
    });
    return { flowKey: trigger.flowKey };
  });
}

export async function rotateTriggerTokenAction(input: {
  id: string;
}): Promise<TriggerActionResult> {
  const { org } = await viewerOrg();
  return triggerResult(org.id, async () => {
    const trigger = await ownedTrigger(org.id, input.id);
    const token = await rotateTriggerToken({ organizationId: org.id, id: trigger.id });
    return { flowKey: trigger.flowKey, token };
  });
}

export async function deleteTriggerAction(input: {
  id: string;
}): Promise<TriggerActionResult> {
  const { org } = await viewerOrg();
  return triggerResult(org.id, async () => {
    const trigger = await ownedTrigger(org.id, input.id);
    await deleteTrigger({ organizationId: org.id, id: trigger.id });
    return { flowKey: trigger.flowKey };
  });
}

export type DraftFlowActionResult =
  | {
      ok: true;
      graph: FlowGraph;
      issues: ValidationIssue[];
      diff: GraphDiff | null;
    }
  | { ok: false; error: string };

/** Describe → flow. Returns a proposal only; nothing is saved. */
export async function draftCustomFlowAction(input: {
  flowId: string;
  prompt: string;
  graph: unknown;
}): Promise<DraftFlowActionResult> {
  const { org } = await viewerOrg();
  const prompt = String(input.prompt ?? "").trim().slice(0, 4000);
  if (!prompt) return { ok: false, error: "Describe the flow you want." };
  if (!(await getCustomFlow(org.id, String(input.flowId)))) {
    return { ok: false, error: "Flow not found" };
  }

  const { getTextModel } = await import("@/lib/models");
  const model = getTextModel();
  if (!model) {
    return {
      ok: false,
      error:
        "No model is configured. Set ANTHROPIC_API_KEY (or another provider) to draft flows from a description.",
    };
  }

  let current: FlowGraph;
  try {
    current = sanitizeGraph(input.graph);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Invalid flow",
    };
  }
  // An empty canvas drafts from scratch; otherwise the model edits the flow.
  const editing = current.nodes.length > 0;
  const result = await draftFlowGraph({
    prompt,
    current: editing ? current : null,
    model,
    registry: nodeRegistry,
  });
  if (!result.ok) return { ok: false, error: result.error };
  // The start form is flow-level; a from-scratch draft keeps it.
  const graph =
    !result.graph.inputs && current.inputs
      ? { ...result.graph, inputs: current.inputs }
      : result.graph;
  return {
    ok: true,
    graph,
    issues: result.issues,
    diff: editing ? diffGraphs(current, result.graph) : null,
  };
}
