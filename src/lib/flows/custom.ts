import { sql } from "@/lib/db";
import { getFlow } from "@/lib/flows";
import {
  compileGraph,
  hasErrors,
  nodeRegistry,
  parseGraph,
  upgradeGraph,
  validateGraph,
  type FlowGraph,
  type NodeRegistry,
  type ValidationIssue,
} from "@/lib/flows/graph";
import { resolveStrategyFlow, STRATEGY_PREFIX } from "@/lib/flows/strategy";
import type { FlowDefinition } from "@/lib/flows/types";
import { createId } from "@/lib/id";

export type CustomFlowStatus = "draft" | "active";
export type CustomFlowSource =
  | "manual"
  | "ai"
  | "ai+edited"
  | "restore"
  | "template";

const SOURCES: CustomFlowSource[] = ["manual", "ai", "ai+edited", "restore", "template"];

export type CustomFlowRow = {
  id: string;
  organization_id: string;
  name: string;
  description: string;
  status: CustomFlowStatus;
  current_version_id: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type CustomFlowVersionRow = {
  id: string;
  flow_id: string;
  version_number: number;
  definition: unknown;
  status: CustomFlowStatus;
  source: CustomFlowSource;
  prompt: string | null;
  created_by: string;
  created_at: string;
};

export type CustomFlowSummary = {
  id: string;
  name: string;
  description: string;
  status: CustomFlowStatus;
  versionNumber: number;
  stepCount: number;
  updatedAt: string;
};

export type CustomFlowVersionSummary = {
  id: string;
  versionNumber: number;
  status: CustomFlowStatus;
  source: CustomFlowSource;
  prompt: string | null;
  createdAt: string;
  current: boolean;
};

export class CustomFlowError extends Error {
  constructor(
    message: string,
    readonly issues: ValidationIssue[] = [],
  ) {
    super(message);
  }
}

export const CUSTOM_FLOW_PREFIX = "custom:";

/** Template key for one immutable version, so edits never rewrite running work. */
export function customFlowKey(flowId: string, versionNumber: number): string {
  return `${CUSTOM_FLOW_PREFIX}${flowId}:v${versionNumber}`;
}

export function parseCustomFlowKey(
  key: string,
): { flowId: string; versionNumber: number } | null {
  const match = /^custom:([a-z0-9_]+):v(\d+)$/i.exec(key);
  if (!match) return null;
  return { flowId: match[1]!, versionNumber: Number(match[2]) };
}

export function isCustomFlowKey(key: string | null | undefined): boolean {
  return Boolean(key?.startsWith(CUSTOM_FLOW_PREFIX));
}

/** Version-less key ("whatever version is active"), used by triggers. */
export function customFlowBaseKey(flowId: string): string {
  return `${CUSTOM_FLOW_PREFIX}${flowId}`;
}

export function parseCustomFlowBaseKey(key: string): { flowId: string } | null {
  const match = /^custom:([a-z0-9_]+)$/i.exec(key);
  return match ? { flowId: match[1]! } : null;
}

function cleanName(value: string, fallback = "Untitled flow"): string {
  return value.trim().slice(0, 80) || fallback;
}

function cleanDescription(value: string | undefined): string {
  return (value ?? "").trim().slice(0, 600);
}

function normalizeSource(value: string | undefined): CustomFlowSource {
  return SOURCES.includes(value as CustomFlowSource)
    ? (value as CustomFlowSource)
    : "manual";
}

async function getFlowRow(
  organizationId: string,
  flowId: string,
): Promise<CustomFlowRow | null> {
  return (
    (
      await sql<CustomFlowRow>(
        `select * from custom_flows
         where id = $1 and organization_id = $2 and deleted_at is null`,
        [flowId, organizationId],
      )
    )[0] ?? null
  );
}

async function getVersionRow(
  flowId: string,
  versionId: string,
): Promise<CustomFlowVersionRow | null> {
  return (
    (
      await sql<CustomFlowVersionRow>(
        `select * from custom_flow_versions where id = $1 and flow_id = $2`,
        [versionId, flowId],
      )
    )[0] ?? null
  );
}

export async function listCustomFlows(
  organizationId: string,
): Promise<CustomFlowSummary[]> {
  const rows = await sql<CustomFlowRow & {
    version_number: number | null;
    definition: unknown;
  }>(
    `select f.*, v.version_number, v.definition
     from custom_flows f
     left join custom_flow_versions v on v.id = f.current_version_id
     where f.organization_id = $1 and f.deleted_at is null
     order by f.updated_at desc`,
    [organizationId],
  );
  return rows.map((row) => {
    const graph = parseGraph(row.definition ?? {});
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      status: row.status,
      versionNumber: row.version_number ?? 0,
      stepCount: graph.nodes.filter(
        (n) => nodeRegistry.get(n.type)?.role === "step",
      ).length,
      updatedAt: String(row.updated_at),
    };
  });
}

export type LoadedCustomFlow = {
  flow: CustomFlowRow;
  version: CustomFlowVersionRow;
  graph: FlowGraph;
};

/** A flow + its current version, scoped to the organization. */
export async function getCustomFlow(
  organizationId: string,
  flowId: string,
  registry: NodeRegistry = nodeRegistry,
): Promise<LoadedCustomFlow | null> {
  const flow = await getFlowRow(organizationId, flowId);
  if (!flow?.current_version_id) return null;
  const version = await getVersionRow(flow.id, flow.current_version_id);
  if (!version) return null;
  return {
    flow,
    version,
    graph: upgradeGraph(parseGraph(version.definition), registry),
  };
}

async function insertVersion(input: {
  flowId: string;
  graph: FlowGraph;
  status: CustomFlowStatus;
  source: CustomFlowSource;
  prompt?: string | null;
  actorSub: string;
}): Promise<CustomFlowVersionRow> {
  const next = (
    await sql<{ n: number | null }>(
      `select max(version_number) as n from custom_flow_versions where flow_id = $1`,
      [input.flowId],
    )
  )[0]?.n;
  const id = createId("cfv");
  await sql(
    `insert into custom_flow_versions (
       id, flow_id, version_number, definition, status, source, prompt, created_by
     ) values ($1, $2, $3, $4::jsonb, $5, $6, $7, $8)`,
    [
      id,
      input.flowId,
      Number(next ?? 0) + 1,
      JSON.stringify(input.graph),
      input.status,
      input.source,
      input.prompt?.trim().slice(0, 4000) || null,
      input.actorSub,
    ],
  );
  return (await getVersionRow(input.flowId, id))!;
}

/** Validate before saving; active flows must be free of errors. */
function checkSavable(
  graph: FlowGraph,
  status: CustomFlowStatus,
  registry: NodeRegistry,
): ValidationIssue[] {
  const issues = validateGraph(graph, registry);
  if (status === "active" && hasErrors(issues)) {
    throw new CustomFlowError(
      "Fix the highlighted errors before activating this flow, or save it as a draft.",
      issues,
    );
  }
  return issues;
}

export async function createCustomFlow(input: {
  organizationId: string;
  actorSub: string;
  name: string;
  description?: string;
  graph: FlowGraph;
  status?: CustomFlowStatus;
  source?: CustomFlowSource;
  prompt?: string | null;
  registry?: NodeRegistry;
}): Promise<LoadedCustomFlow> {
  const status = input.status ?? "draft";
  checkSavable(input.graph, status, input.registry ?? nodeRegistry);
  const flowId = createId("cfl");
  await sql(
    `insert into custom_flows (id, organization_id, name, description, status, created_by)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      flowId,
      input.organizationId,
      cleanName(input.name),
      cleanDescription(input.description),
      status,
      input.actorSub,
    ],
  );
  const version = await insertVersion({
    flowId,
    graph: input.graph,
    status,
    source: input.source ?? "manual",
    prompt: input.prompt,
    actorSub: input.actorSub,
  });
  await sql(`update custom_flows set current_version_id = $1 where id = $2`, [
    version.id,
    flowId,
  ]);
  return (await getCustomFlow(input.organizationId, flowId, input.registry))!;
}

/** Save the editor's graph as a new version (never overwrites history). */
export async function saveCustomFlowVersion(input: {
  organizationId: string;
  flowId: string;
  actorSub: string;
  graph: FlowGraph;
  status: CustomFlowStatus;
  name?: string;
  description?: string;
  source?: string;
  prompt?: string | null;
  registry?: NodeRegistry;
}): Promise<{ loaded: LoadedCustomFlow; issues: ValidationIssue[] }> {
  const registry = input.registry ?? nodeRegistry;
  const flow = await getFlowRow(input.organizationId, input.flowId);
  if (!flow) throw new CustomFlowError("Flow not found");
  const issues = checkSavable(input.graph, input.status, registry);
  const version = await insertVersion({
    flowId: flow.id,
    graph: input.graph,
    status: input.status,
    source: normalizeSource(input.source),
    prompt: input.prompt,
    actorSub: input.actorSub,
  });
  await sql(
    `update custom_flows
     set current_version_id = $1, status = $2, name = $3, description = $4,
         updated_at = now()
     where id = $5`,
    [
      version.id,
      input.status,
      cleanName(input.name ?? flow.name, flow.name),
      input.description === undefined
        ? flow.description
        : cleanDescription(input.description),
      flow.id,
    ],
  );
  return {
    loaded: (await getCustomFlow(input.organizationId, flow.id, registry))!,
    issues,
  };
}

export async function renameCustomFlow(input: {
  organizationId: string;
  flowId: string;
  name: string;
  description?: string;
}): Promise<void> {
  const flow = await getFlowRow(input.organizationId, input.flowId);
  if (!flow) throw new CustomFlowError("Flow not found");
  await sql(
    `update custom_flows set name = $1, description = $2, updated_at = now() where id = $3`,
    [
      cleanName(input.name, flow.name),
      input.description === undefined
        ? flow.description
        : cleanDescription(input.description),
      flow.id,
    ],
  );
}

export async function duplicateCustomFlow(input: {
  organizationId: string;
  flowId: string;
  actorSub: string;
}): Promise<LoadedCustomFlow> {
  const loaded = await getCustomFlow(input.organizationId, input.flowId);
  if (!loaded) throw new CustomFlowError("Flow not found");
  return createCustomFlow({
    organizationId: input.organizationId,
    actorSub: input.actorSub,
    name: `${loaded.flow.name} (copy)`.slice(0, 80),
    description: loaded.flow.description,
    graph: loaded.graph,
    status: "draft",
    source: "manual",
  });
}

/** Soft delete: the flow disappears; work already started keeps running. */
export async function deleteCustomFlow(input: {
  organizationId: string;
  flowId: string;
  actorSub: string;
}): Promise<boolean> {
  const rows = await sql<{ id: string }>(
    `update custom_flows set deleted_at = now(), deleted_by = $1, updated_at = now()
     where id = $2 and organization_id = $3 and deleted_at is null
     returning id`,
    [input.actorSub, input.flowId, input.organizationId],
  );
  return Boolean(rows[0]);
}

export async function listCustomFlowVersions(
  organizationId: string,
  flowId: string,
): Promise<CustomFlowVersionSummary[]> {
  const flow = await getFlowRow(organizationId, flowId);
  if (!flow) return [];
  const rows = await sql<CustomFlowVersionRow>(
    `select id, flow_id, version_number, status, source, prompt, created_by, created_at
     from custom_flow_versions where flow_id = $1 order by version_number desc`,
    [flow.id],
  );
  return rows.map((row) => ({
    id: row.id,
    versionNumber: Number(row.version_number),
    status: row.status,
    source: row.source,
    prompt: row.prompt,
    createdAt: String(row.created_at),
    current: row.id === flow.current_version_id,
  }));
}

/**
 * Restore = copy an old version forward as a new version. It stays active
 * only if it still validates against today's registry.
 */
export async function restoreCustomFlowVersion(input: {
  organizationId: string;
  flowId: string;
  versionId: string;
  actorSub: string;
}): Promise<LoadedCustomFlow> {
  const flow = await getFlowRow(input.organizationId, input.flowId);
  if (!flow) throw new CustomFlowError("Flow not found");
  const version = await getVersionRow(flow.id, input.versionId);
  if (!version) throw new CustomFlowError("Version not found");
  const graph = upgradeGraph(parseGraph(version.definition), nodeRegistry);
  const status: CustomFlowStatus =
    version.status === "active" && !hasErrors(validateGraph(graph, nodeRegistry))
      ? "active"
      : "draft";
  const { loaded } = await saveCustomFlowVersion({
    organizationId: input.organizationId,
    flowId: flow.id,
    actorSub: input.actorSub,
    graph,
    status,
    source: "restore",
    prompt: `Restored from v${version.version_number}`,
  });
  return loaded;
}

function compileVersion(
  flow: CustomFlowRow,
  version: CustomFlowVersionRow,
): FlowDefinition | undefined {
  try {
    return compileGraph(
      upgradeGraph(parseGraph(version.definition), nodeRegistry),
      {
        key: customFlowKey(flow.id, Number(version.version_number)),
        name: flow.name,
        description: flow.description,
      },
      nodeRegistry,
    );
  } catch {
    return undefined;
  }
}

/** Active custom flows, compiled for the Start-work wizard. */
export async function listActiveCustomFlowDefinitions(
  organizationId: string,
): Promise<FlowDefinition[]> {
  const rows = await sql<CustomFlowRow & CustomFlowVersionRow & { flow_id: string }>(
    `select f.id as flow_id, f.organization_id, f.name, f.description,
            f.current_version_id, f.created_by, f.created_at, f.updated_at,
            v.id, v.version_number, v.definition, v.status, v.source, v.prompt
     from custom_flows f
     join custom_flow_versions v on v.id = f.current_version_id
     where f.organization_id = $1 and f.deleted_at is null and v.status = 'active'
     order by f.updated_at desc`,
    [organizationId],
  );
  return rows.flatMap((row) => {
    const definition = compileVersion({ ...row, id: row.flow_id }, row);
    return definition ? [definition] : [];
  });
}

export type ActiveFlowResolution =
  | { ok: true; flow: FlowDefinition }
  | { ok: false; reason: string };

/**
 * What a trigger starts right now: a built-in template, or the current
 * version of a custom flow (`custom:<flowId>`) when it is active. Deleted,
 * draft and uncompilable flows explain why they can't start.
 */
export async function resolveActiveFlow(
  flowKey: string,
  organizationId: string,
): Promise<ActiveFlowResolution> {
  const builtin = getFlow(flowKey);
  if (builtin) return { ok: true, flow: builtin };
  const parsed = parseCustomFlowBaseKey(flowKey);
  if (!parsed) return { ok: false, reason: "Unknown flow" };
  const flow = await getFlowRow(organizationId, parsed.flowId);
  if (!flow) return { ok: false, reason: "The flow was deleted" };
  const version = flow.current_version_id
    ? await getVersionRow(flow.id, flow.current_version_id)
    : null;
  if (!version || version.status !== "active") {
    return { ok: false, reason: "The flow is a draft. Activate it to run triggers." };
  }
  const definition = compileVersion(flow, version);
  if (!definition) {
    return { ok: false, reason: "The flow's active version has errors" };
  }
  return { ok: true, flow: definition };
}

/** Whether a trigger's flow key names a built-in or this org's custom flow. */
export async function flowKeyExists(
  flowKey: string,
  organizationId: string,
): Promise<boolean> {
  if (getFlow(flowKey)) return true;
  const parsed = parseCustomFlowBaseKey(flowKey);
  return parsed ? Boolean(await getFlowRow(organizationId, parsed.flowId)) : false;
}

/**
 * A built-in template or an organization's custom flow version, by key.
 * Custom versions resolve even after later edits (running work keeps its
 * version) but only while the flow isn't deleted and the version is active.
 * Strategies (`strategy:<id>`) are immutable and always resolve.
 */
export async function resolveFlowForOrg(
  key: string,
  organizationId: string,
): Promise<FlowDefinition | undefined> {
  const builtin = getFlow(key);
  if (builtin) return builtin;
  if (key.startsWith(STRATEGY_PREFIX)) return resolveStrategyFlow(key, organizationId);
  const parsed = parseCustomFlowKey(key);
  if (!parsed) return undefined;
  const flow = await getFlowRow(organizationId, parsed.flowId);
  if (!flow) return undefined;
  const version = (
    await sql<CustomFlowVersionRow>(
      `select * from custom_flow_versions where flow_id = $1 and version_number = $2`,
      [flow.id, parsed.versionNumber],
    )
  )[0];
  if (!version || version.status !== "active") return undefined;
  return compileVersion(flow, version);
}
