import { sql } from "@/lib/db";
import {
  getMetric,
  getMetricById,
  typedValueText,
} from "@/lib/facts";
import type { SemanticMetric } from "@/lib/facts/types";
import { createId } from "@/lib/id";
import { computeTargetProgress } from "@/lib/targets/progress";
import type {
  CreateTargetInput,
  TargetComparator,
  TargetStatus,
  TargetWithProgress,
  UpdateTargetInput,
  WorkspaceTarget,
} from "@/lib/targets/types";
import type { WorkspaceObjective } from "@/lib/workspace/types";

export class TargetError extends Error {
  readonly code: "invalid" | "not_found" | "conflict";

  constructor(
    message: string,
    code: "invalid" | "not_found" | "conflict" = "invalid",
  ) {
    super(message);
    this.name = "TargetError";
    this.code = code;
  }
}

type Row = {
  id: string;
  workspace_id: string;
  organization_id: string;
  title: string;
  description: string;
  metric_id: string | null;
  metric_key: string;
  comparator: string;
  target_value: unknown;
  target_value_text: string;
  deadline: string | Date | null;
  status: string;
  proposed_objectives: unknown;
  proposed_rationale: string;
  linked_objective_ids: unknown;
  created_by: string;
  updated_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

const COMPARATORS: TargetComparator[] = ["gte", "lte", "eq"];
const STATUSES: TargetStatus[] = ["active", "achieved", "paused", "archived"];

function iso(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  if (value instanceof Date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  return date.toISOString().slice(0, 10);
}

function isoTime(value: string | Date): string {
  return new Date(value).toISOString();
}

function parseJson(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function parseObjectives(raw: unknown): WorkspaceObjective[] | null {
  const value = parseJson(raw);
  if (value === null || value === undefined) return null;
  if (!Array.isArray(value)) return null;
  const out: WorkspaceObjective[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const title = String(row.title ?? "").trim();
    if (!title) continue;
    out.push({
      id: String(row.id ?? createId("obj")),
      title: title.slice(0, 200),
      successSignal: String(row.successSignal ?? row.success_signal ?? "").slice(
        0,
        400,
      ),
      priority: Number(row.priority) || out.length + 1,
    });
  }
  return out.sort((a, b) => a.priority - b.priority);
}

function parseIdList(raw: unknown): string[] {
  const value = parseJson(raw);
  if (!Array.isArray(value)) return [];
  return value.map(String).filter(Boolean);
}

function isComparator(value: string): value is TargetComparator {
  return (COMPARATORS as string[]).includes(value);
}

function isStatus(value: string): value is TargetStatus {
  return (STATUSES as string[]).includes(value);
}

function toTarget(row: Row): WorkspaceTarget {
  const comparator = isComparator(row.comparator) ? row.comparator : "gte";
  const status = isStatus(row.status) ? row.status : "active";
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    organizationId: row.organization_id,
    title: row.title,
    description: row.description ?? "",
    metricId: row.metric_id,
    metricKey: row.metric_key ?? "",
    comparator,
    targetValue: parseJson(row.target_value),
    targetValueText: row.target_value_text ?? "",
    deadline: iso(row.deadline),
    status,
    proposedObjectives: parseObjectives(row.proposed_objectives),
    proposedRationale: row.proposed_rationale ?? "",
    linkedObjectiveIds: parseIdList(row.linked_objective_ids),
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: isoTime(row.created_at),
    updatedAt: isoTime(row.updated_at),
  };
}

function formatTargetValue(
  metric: SemanticMetric,
  value: unknown,
): string {
  return (
    typedValueText(metric.valueType, value, metric.unit, metric.valueOptions) ||
    String(value ?? "")
  );
}

function assertNumericTarget(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && !Number.isNaN(Number(value))) {
    return Number(value);
  }
  throw new TargetError("Target value must be a number.");
}

export async function createTarget(
  input: CreateTargetInput,
): Promise<WorkspaceTarget> {
  const title = input.title.trim().slice(0, 200);
  if (!title) throw new TargetError("A target needs a title.");
  const metric = await getMetric(input.organizationId, input.metricId);
  if (!metric) throw new TargetError("Choose a Fact this target measures.", "not_found");

  const comparator: TargetComparator =
    input.comparator && isComparator(input.comparator)
      ? input.comparator
      : "gte";
  const targetValue = assertNumericTarget(input.targetValue);
  const deadline = input.deadline?.trim() || null;
  if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
    throw new TargetError("Deadline must be YYYY-MM-DD.");
  }

  const id = createId("tgt");
  const [row] = await sql<Row>(
    `insert into workspace_targets (
       id, workspace_id, organization_id, title, description,
       metric_id, metric_key, comparator, target_value, target_value_text,
       deadline, status, created_by, updated_by
     ) values (
       $1, $2, $3, $4, $5,
       $6, $7, $8, $9::jsonb, $10,
       $11::date, 'active', $12, $12
     )
     returning *`,
    [
      id,
      input.workspaceId,
      input.organizationId,
      title,
      (input.description ?? "").trim().slice(0, 4000),
      metric.id,
      metric.key,
      comparator,
      JSON.stringify(targetValue),
      formatTargetValue(metric, targetValue),
      deadline,
      input.actorSub,
    ],
  );
  return toTarget(row!);
}

export async function getTarget(
  organizationId: string,
  targetId: string,
): Promise<WorkspaceTarget | null> {
  const [row] = await sql<Row>(
    `select * from workspace_targets
     where id = $1 and organization_id = $2`,
    [targetId, organizationId],
  );
  return row ? toTarget(row) : null;
}

export async function listTargets(
  workspaceId: string,
  options: { includeArchived?: boolean } = {},
): Promise<WorkspaceTarget[]> {
  const rows = options.includeArchived
    ? await sql<Row>(
        `select * from workspace_targets
         where workspace_id = $1
         order by
           case status
             when 'active' then 0
             when 'achieved' then 1
             when 'paused' then 2
             else 3
           end,
           updated_at desc`,
        [workspaceId],
      )
    : await sql<Row>(
        `select * from workspace_targets
         where workspace_id = $1 and status <> 'archived'
         order by
           case status
             when 'active' then 0
             when 'achieved' then 1
             when 'paused' then 2
             else 3
           end,
           updated_at desc`,
        [workspaceId],
      );
  return rows.map(toTarget);
}

export async function listActiveTargetsForOrg(
  organizationId: string,
): Promise<WorkspaceTarget[]> {
  const rows = await sql<Row>(
    `select * from workspace_targets
     where organization_id = $1 and status = 'active'
     order by updated_at desc
     limit 50`,
    [organizationId],
  );
  return rows.map(toTarget);
}

async function loadMetricForTarget(
  target: WorkspaceTarget,
): Promise<SemanticMetric | null> {
  if (target.metricId) {
    const byId = await getMetricById(target.metricId);
    if (byId && byId.organizationId === target.organizationId) return byId;
  }
  if (target.metricKey) {
    const [row] = await sql<{
      id: string;
    }>(
      `select id from semantic_metrics
       where organization_id = $1 and key = $2`,
      [target.organizationId, target.metricKey],
    );
    if (row) return getMetric(target.organizationId, row.id);
  }
  return null;
}

export async function withProgress(
  target: WorkspaceTarget,
): Promise<TargetWithProgress> {
  const metric = await loadMetricForTarget(target);
  return { ...target, progress: computeTargetProgress(target, metric) };
}

export async function listTargetsWithProgress(
  workspaceId: string,
  options: { includeArchived?: boolean } = {},
): Promise<TargetWithProgress[]> {
  const targets = await listTargets(workspaceId, options);
  return Promise.all(targets.map(withProgress));
}

export async function updateTarget(
  organizationId: string,
  targetId: string,
  input: UpdateTargetInput,
): Promise<WorkspaceTarget> {
  const current = await getTarget(organizationId, targetId);
  if (!current) throw new TargetError("Target not found.", "not_found");

  const title =
    input.title !== undefined
      ? input.title.trim().slice(0, 200)
      : current.title;
  if (!title) throw new TargetError("A target needs a title.");

  const description =
    input.description !== undefined
      ? input.description.trim().slice(0, 4000)
      : current.description;

  let metricId = current.metricId;
  let metricKey = current.metricKey;
  let metric: SemanticMetric | null = null;
  if (input.metricId) {
    metric = await getMetric(organizationId, input.metricId);
    if (!metric) throw new TargetError("Choose a Fact this target measures.", "not_found");
    metricId = metric.id;
    metricKey = metric.key;
  } else if (metricId) {
    metric = await getMetric(organizationId, metricId);
  }

  const comparator =
    input.comparator && isComparator(input.comparator)
      ? input.comparator
      : current.comparator;

  const targetValue =
    input.targetValue !== undefined
      ? assertNumericTarget(input.targetValue)
      : current.targetValue;
  const targetValueText = metric
    ? formatTargetValue(metric, targetValue)
    : current.targetValueText;

  let deadline = current.deadline;
  if (input.deadline !== undefined) {
    const raw = input.deadline?.trim() || null;
    if (raw && !/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      throw new TargetError("Deadline must be YYYY-MM-DD.");
    }
    deadline = raw;
  }

  const status =
    input.status && isStatus(input.status) ? input.status : current.status;

  const [row] = await sql<Row>(
    `update workspace_targets set
       title = $1,
       description = $2,
       metric_id = $3,
       metric_key = $4,
       comparator = $5,
       target_value = $6::jsonb,
       target_value_text = $7,
       deadline = $8::date,
       status = $9,
       updated_by = $10,
       updated_at = now()
     where id = $11 and organization_id = $12
     returning *`,
    [
      title,
      description,
      metricId,
      metricKey,
      comparator,
      JSON.stringify(targetValue),
      targetValueText,
      deadline,
      status,
      input.actorSub,
      targetId,
      organizationId,
    ],
  );
  return toTarget(row!);
}

export async function saveTargetObjectiveProposal(input: {
  organizationId: string;
  targetId: string;
  objectives: WorkspaceObjective[];
  rationale: string;
  actorSub: string;
}): Promise<WorkspaceTarget> {
  const current = await getTarget(input.organizationId, input.targetId);
  if (!current) throw new TargetError("Target not found.", "not_found");
  if (input.objectives.length === 0) {
    throw new TargetError("Proposal needs at least one objective.");
  }
  const [row] = await sql<Row>(
    `update workspace_targets set
       proposed_objectives = $1::jsonb,
       proposed_rationale = $2,
       updated_by = $3,
       updated_at = now()
     where id = $4 and organization_id = $5
     returning *`,
    [
      JSON.stringify(input.objectives),
      input.rationale.slice(0, 2000),
      input.actorSub,
      input.targetId,
      input.organizationId,
    ],
  );
  return toTarget(row!);
}

export async function clearTargetObjectiveProposal(input: {
  organizationId: string;
  targetId: string;
  actorSub: string;
}): Promise<WorkspaceTarget> {
  const [row] = await sql<Row>(
    `update workspace_targets set
       proposed_objectives = null,
       proposed_rationale = '',
       updated_by = $1,
       updated_at = now()
     where id = $2 and organization_id = $3
     returning *`,
    [input.actorSub, input.targetId, input.organizationId],
  );
  if (!row) throw new TargetError("Target not found.", "not_found");
  return toTarget(row);
}

export async function markTargetObjectivesApplied(input: {
  organizationId: string;
  targetId: string;
  objectiveIds: string[];
  actorSub: string;
}): Promise<WorkspaceTarget> {
  const [row] = await sql<Row>(
    `update workspace_targets set
       proposed_objectives = null,
       proposed_rationale = '',
       linked_objective_ids = $1::jsonb,
       updated_by = $2,
       updated_at = now()
     where id = $3 and organization_id = $4
     returning *`,
    [
      JSON.stringify(input.objectiveIds),
      input.actorSub,
      input.targetId,
      input.organizationId,
    ],
  );
  if (!row) throw new TargetError("Target not found.", "not_found");
  return toTarget(row);
}

/** Flip active → achieved (or back) from latest Fact progress. */
export async function syncTargetStatusFromProgress(
  target: WorkspaceTarget,
  actorSub: string,
): Promise<WorkspaceTarget> {
  if (target.status !== "active" && target.status !== "achieved") {
    return target;
  }
  const enriched = await withProgress(target);
  if (enriched.progress.achieved && target.status === "active") {
    return updateTarget(target.organizationId, target.id, {
      status: "achieved",
      actorSub,
    });
  }
  if (!enriched.progress.achieved && target.status === "achieved") {
    return updateTarget(target.organizationId, target.id, {
      status: "active",
      actorSub,
    });
  }
  return target;
}
