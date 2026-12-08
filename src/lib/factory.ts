import { cache } from "react";
import { sql } from "@/lib/db";
import { getFlow, listFlows } from "@/lib/flows";
import { FlowStoppedError } from "@/lib/flows/errors";
import { parseStageConfig } from "@/lib/flows/stage-config";
import { planTemplateSync } from "@/lib/flows/template-sync";
import type { FlowDefinition, FlowStage, StageType } from "@/lib/flows/types";
import { normalizeTransitions } from "@/lib/flows/types";
import { createId } from "@/lib/id";
import {
  ATTENTION_ORDER,
  classifyAttention,
  emptyAttentionCounts,
  type AttentionBucket,
} from "@/lib/issues/attention";
import { PROCESS_TEMPLATES } from "@/lib/templates";

export type Organization = {
  id: string;
  name: string;
  slug: string;
  created_by: string;
  created_at: string;
};

export type Process = {
  id: string;
  organization_id: string;
  name: string;
  domain: string;
  template_key: string;
  created_by: string;
  created_at: string;
};

export type Stage = {
  id: string;
  process_id: string;
  name: string;
  position: number;
  description: string;
  stage_key: string;
  stage_type: StageType | "legacy" | string;
  config: Record<string, unknown> | string;
};

export type StageTransition = {
  id: string;
  process_id: string;
  from_stage_key: string;
  to_stage_key: string;
  when_label: string;
};

export type StageRunEvent = {
  id: string;
  work_item_id: string;
  process_id: string;
  stage_key: string;
  stage_type: string;
  outcome: string;
  summary: string;
  metadata?: Record<string, unknown> | string;
  created_by: string;
  created_at: string;
};

export function stageConfig(stage: Stage): Record<string, unknown> {
  return parseStageConfig(stage.config);
}

function stageRowConfig(stage: FlowStage): Record<string, unknown> {
  if (stage.type === "agent") {
    return {
      rolePrompt: stage.rolePrompt,
      allowedTools: stage.allowedTools,
      agentKey: stage.agentKey ?? "forge",
      model: stage.model ?? null,
    };
  }
  if (stage.type === "human") {
    return {
      responsible: stage.responsible,
      approves: stage.approves,
      ...(stage.kind === "meeting" ? { kind: "meeting" } : {}),
      ...(stage.agenda ? { agenda: stage.agenda } : {}),
    };
  }
  if (stage.type === "http") {
    return {
      method: stage.method || "GET",
      url: stage.url || "",
      headers: stage.headers ?? "",
      body: stage.body ?? "",
    };
  }
  return {
    path: stage.path ?? null,
    inline: stage.inline ?? null,
    agent: stage.agent ?? null,
    ...(stage.optional ? { optional: true } : {}),
  };
}

export type WorkItem = {
  id: string;
  process_id: string;
  stage_id: string;
  title: string;
  body: string;
  inputs: Record<string, string>;
  /** open | done | stopped */
  status: string;
  assignee_sub: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  stopped_at?: string | null;
  stopped_by?: string | null;
  deleted_at?: string | null;
  deleted_by?: string | null;
  /** Where the item came from, e.g. `{ source: "trigger", trigger_id }`. */
  origin?: Record<string, string> | null;
};

export type Message = {
  id: string;
  organization_id: string | null;
  process_id: string | null;
  work_item_id: string | null;
  /** Home chat session (chat_sessions.id); null for work-item/process chat. */
  session_id: string | null;
  role: string;
  content: string;
  author_sub: string | null;
  author_name: string;
  created_at: string;
};

/** Compact row for home-chat / Work coordination context. */
export type WorkspaceAttentionItem = {
  id: string;
  title: string;
  status: string;
  stage_name: string;
  stage_type: string;
  stage_key: string;
  process_id: string;
  process_name: string;
  template_key: string;
  updated_at: string;
  /** Latest job for the current stage failed and nothing is queued since. */
  failed: boolean;
  /** Optional stage waiting for someone to run or skip it. */
  optional?: boolean;
};

/**
 * SQL (needs `wi` = work_items) for "the item's latest job failed on its
 * current stage". Same rule as the work item page's stalled banner: a
 * failure for an earlier stage, or any newer job (a retry), clears it.
 */
export const LATEST_JOB_FAILED_SQL = `coalesce((
  select j.status = 'failed'
     and coalesce(j.payload->>'stageId', wi.stage_id) = wi.stage_id
  from jobs j
  where j.work_item_id = wi.id
  order by j.updated_at desc, j.created_at desc
  limit 1
), false)`;

export type OrganizationWorkItem = WorkspaceAttentionItem & {
  inputs: Record<string, string>;
};

function parseWorkItemInputs(raw: unknown): Record<string, string> {
  if (!raw) return {};
  const value =
    typeof raw === "string"
      ? (JSON.parse(raw) as Record<string, unknown>)
      : (raw as Record<string, unknown>);
  const inputs: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value ?? {})) {
    if (typeof entry === "string") inputs[key] = entry;
  }
  return inputs;
}

function normalizeWorkItem(row: WorkItem): WorkItem {
  return {
    ...row,
    inputs: parseWorkItemInputs(row.inputs),
  };
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || "workspace"
  );
}

async function ensureWorkspaceUncached(viewer: {
  sub: string;
  name: string;
  email: string;
}): Promise<Organization> {
  const existing = await sql<Organization>(
    `select o.* from organizations o
     join memberships m on m.organization_id = o.id
     where m.user_sub = $1
     order by o.created_at asc
     limit 1`,
    [viewer.sub],
  );
  if (existing[0]) return existing[0];

  const orgId = createId("org");
  const baseName = viewer.name?.split(" ")[0]
    ? `${viewer.name.split(" ")[0]}'s Factory`
    : "My Factory";
  let slug = slugify(baseName);
  const clash = await sql<{ id: string }>(
    `select id from organizations where slug = $1 limit 1`,
    [slug],
  );
  if (clash[0]) slug = `${slug}-${orgId.slice(-6)}`;

  try {
    await sql(
      `insert into organizations (id, name, slug, created_by) values ($1, $2, $3, $4)`,
      [orgId, baseName, slug, viewer.sub],
    );
  } catch {
    // Concurrent first visits can race on slug; re-read membership workspace.
    const raced = await sql<Organization>(
      `select o.* from organizations o
       join memberships m on m.organization_id = o.id
       where m.user_sub = $1
       order by o.created_at asc
       limit 1`,
      [viewer.sub],
    );
    if (raced[0]) return raced[0];
    slug = `${slugify(baseName)}-${orgId.slice(-6)}`;
    await sql(
      `insert into organizations (id, name, slug, created_by) values ($1, $2, $3, $4)`,
      [orgId, baseName, slug, viewer.sub],
    );
  }
  await sql(
    `insert into memberships (id, organization_id, user_sub, display_name, email, role)
     values ($1, $2, $3, $4, $5, 'admin')
     on conflict (organization_id, user_sub) do nothing`,
    [createId("mem"), orgId, viewer.sub, viewer.name, viewer.email],
  );

  const org = (
    await sql<Organization>(`select * from organizations where id = $1`, [orgId])
  )[0];
  if (org) return org;

  const fallback = await sql<Organization>(
    `select o.* from organizations o
     join memberships m on m.organization_id = o.id
     where m.user_sub = $1
     order by o.created_at asc
     limit 1`,
    [viewer.sub],
  );
  return fallback[0]!;
}

/**
 * Per-request memo keyed by identity fields so layout + page share one DB hit.
 * Primitive args keep React `cache` identity stable across call sites.
 */
const ensureWorkspaceByIdentity = cache(
  async (sub: string, name: string, email: string): Promise<Organization> =>
    ensureWorkspaceUncached({ sub, name, email }),
);

export async function ensureWorkspace(viewer: {
  sub: string;
  name: string;
  email: string;
}): Promise<Organization> {
  return ensureWorkspaceByIdentity(viewer.sub, viewer.name, viewer.email);
}

export type Member = {
  id: string;
  organization_id: string;
  user_sub: string;
  display_name: string;
  email: string;
  role: string;
  created_at: string;
};

export async function listMembers(organizationId: string): Promise<Member[]> {
  return sql<Member>(
    `select * from memberships where organization_id = $1 order by created_at asc`,
    [organizationId],
  );
}

export async function getProcess(processId: string): Promise<Process | null> {
  return (
    (
      await sql<Process>(`select * from processes where id = $1`, [processId])
    )[0] ?? null
  );
}

export async function addProcessFromFlow(input: {
  organizationId: string;
  flow: FlowDefinition;
  createdBy: string;
}): Promise<Process> {
  const { flow } = input;
  const processId = createId("prc");
  await sql(
    `insert into processes (
       id, organization_id, name, domain, template_key, created_by
     ) values ($1, $2, $3, $4, $5, $6)`,
    [
      processId,
      input.organizationId,
      flow.name,
      flow.domain,
      flow.key,
      input.createdBy,
    ],
  );

  for (const [index, stage] of flow.stages.entries()) {
    await sql(
      `insert into stages (
         id, process_id, name, position, description,
         stage_key, stage_type, config
       ) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        createId("stg"),
        processId,
        stage.name,
        index,
        stage.description ?? "",
        stage.id,
        stage.type,
        JSON.stringify(stageRowConfig(stage)),
      ],
    );
  }

  for (const stage of flow.stages) {
    for (const edge of normalizeTransitions(flow.transitions, stage.id)) {
      await sql(
        `insert into stage_transitions (
           id, process_id, from_stage_key, to_stage_key, when_label
         ) values ($1, $2, $3, $4, $5)`,
        [
          createId("trn"),
          processId,
          stage.id,
          edge.next,
          edge.when,
        ],
      );
    }
  }

  return (await getProcess(processId))!;
}

/**
 * Append stages the template gained after this process was created, and
 * point a trailing `done` edge at a newly inserted stage. In-flight items
 * stay on their current stage.
 */
export async function syncProcessTemplate(
  processId: string,
  flow: FlowDefinition,
): Promise<void> {
  const [stages, transitions] = await Promise.all([
    listStages(processId),
    listStageTransitions(processId),
  ]);
  const plan = planTemplateSync({ stages, transitions, flow });
  if (
    plan.addStages.length === 0 &&
    plan.addTransitions.length === 0 &&
    plan.retarget.length === 0
  ) {
    return;
  }

  const present = new Set(stages.map((stage) => stage.stage_key));
  for (const add of plan.addStages) {
    if (present.has(add.stage.id)) continue;
    await sql(
      `insert into stages (
         id, process_id, name, position, description,
         stage_key, stage_type, config
       ) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        createId("stg"),
        processId,
        add.stage.name,
        add.position,
        add.stage.description ?? "",
        add.stage.id,
        add.stage.type,
        JSON.stringify(stageRowConfig(add.stage)),
      ],
    );
    present.add(add.stage.id);
  }

  for (const edge of plan.retarget) {
    await sql(
      `update stage_transitions
       set to_stage_key = $1
       where process_id = $2
         and from_stage_key = $3
         and when_label = $4
         and to_stage_key = 'done'`,
      [edge.to_stage_key, processId, edge.from_stage_key, edge.when_label],
    );
  }

  const freshEdges = await listStageTransitions(processId);
  const haveEdge = new Set(
    freshEdges.map((edge) => `${edge.from_stage_key}\0${edge.when_label}`),
  );
  for (const edge of plan.addTransitions) {
    const key = `${edge.from_stage_key}\0${edge.when_label}`;
    if (haveEdge.has(key)) continue;
    await sql(
      `insert into stage_transitions (
         id, process_id, from_stage_key, to_stage_key, when_label
       ) values ($1, $2, $3, $4, $5)`,
      [
        createId("trn"),
        processId,
        edge.from_stage_key,
        edge.to_stage_key,
        edge.when_label,
      ],
    );
    haveEdge.add(key);
  }
}

export async function listStages(processId: string): Promise<Stage[]> {
  return sql<Stage>(
    `select * from stages where process_id = $1 order by position asc`,
    [processId],
  );
}

export async function listStageTransitions(
  processId: string,
): Promise<StageTransition[]> {
  return sql<StageTransition>(
    `select * from stage_transitions where process_id = $1`,
    [processId],
  );
}

export async function addStageRunEvent(input: {
  workItemId: string;
  processId: string;
  stageKey: string;
  stageType: string;
  outcome: string;
  summary: string;
  createdBy: string;
  metadata?: Record<string, unknown>;
}): Promise<StageRunEvent> {
  const id = createId("sre");
  await sql(
    `insert into stage_run_events (
       id, work_item_id, process_id, stage_key, stage_type,
       outcome, summary, created_by, metadata
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      id,
      input.workItemId,
      input.processId,
      input.stageKey,
      input.stageType,
      input.outcome,
      input.summary,
      input.createdBy,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return (
    await sql<StageRunEvent>(`select * from stage_run_events where id = $1`, [
      id,
    ])
  )[0];
}

export async function listStageRunEvents(
  workItemId: string,
): Promise<StageRunEvent[]> {
  return sql<StageRunEvent>(
    `select * from stage_run_events where work_item_id = $1 order by created_at asc`,
    [workItemId],
  );
}

/** Latest stage run event per work item, in one query. */
export async function listLatestStageRunEvents(
  workItemIds: string[],
): Promise<StageRunEvent[]> {
  if (workItemIds.length === 0) return [];
  return sql<StageRunEvent>(
    `select distinct on (work_item_id) * from stage_run_events
     where work_item_id = any($1::text[])
     order by work_item_id, created_at desc`,
    [workItemIds],
  );
}

/**
 * Flow-driven status change (open/done). Never touches stopped or deleted
 * items, so a stage finishing after a stop cannot revive the flow.
 */
export async function setWorkItemStatus(
  itemId: string,
  status: string,
): Promise<WorkItem> {
  const rows = await sql<{ id: string }>(
    `update work_items set status = $1, updated_at = now()
     where id = $2 and status <> 'stopped' and deleted_at is null
     returning id`,
    [status, itemId],
  );
  if (!rows[0]) throw new FlowStoppedError();
  return (await getWorkItem(itemId))!;
}

export function isFlowBackedProcess(process: Process): boolean {
  return (
    Boolean(getFlow(process.template_key)) ||
    Boolean(process.template_key?.startsWith("custom:")) ||
    Boolean(process.template_key?.startsWith("strategy:"))
  );
}

export { listFlows };

export async function listWorkItems(processId: string): Promise<WorkItem[]> {
  const rows = await sql<WorkItem>(
    `select * from work_items
     where process_id = $1 and deleted_at is null
     order by updated_at desc`,
    [processId],
  );
  return rows.map(normalizeWorkItem);
}

/** Live (not deleted) item. Deleted items read as missing everywhere. */
export async function getWorkItem(itemId: string): Promise<WorkItem | null> {
  const row = (
    await sql<WorkItem>(
      `select * from work_items where id = $1 and deleted_at is null`,
      [itemId],
    )
  )[0];
  return row ? normalizeWorkItem(row) : null;
}

export async function createWorkItem(input: {
  processId: string;
  stageId: string;
  title: string;
  body: string;
  createdBy: string;
  inputs?: Record<string, string>;
  /** Where the item came from, e.g. { type: "chat", proposal_id }. */
  origin?: Record<string, string> | null;
}): Promise<WorkItem> {
  const id = createId("wit");
  const inputs = input.inputs ?? {};
  await sql(
    `insert into work_items (
       id, process_id, stage_id, title, body, inputs, created_by, origin
     ) values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb)`,
    [
      id,
      input.processId,
      input.stageId,
      input.title.trim(),
      input.body.trim(),
      JSON.stringify(inputs),
      input.createdBy,
      input.origin ? JSON.stringify(input.origin) : null,
    ],
  );
  return (await getWorkItem(id))!;
}

export async function moveWorkItem(
  itemId: string,
  stageId: string,
): Promise<WorkItem> {
  const rows = await sql<{ id: string }>(
    `update work_items set stage_id = $1, updated_at = now()
     where id = $2 and status <> 'stopped' and deleted_at is null
     returning id`,
    [stageId, itemId],
  );
  if (!rows[0]) throw new FlowStoppedError();
  return (await getWorkItem(itemId))!;
}

export async function updateWorkItem(input: {
  itemId: string;
  title: string;
  body: string;
}): Promise<WorkItem> {
  await sql(
    `update work_items set title = $1, body = $2, updated_at = now() where id = $3`,
    [input.title.trim(), input.body.trim(), input.itemId],
  );
  return (await getWorkItem(input.itemId))!;
}

export async function listMessages(input: {
  workItemId?: string;
  processId?: string;
  sessionId?: string;
}): Promise<Message[]> {
  if (input.sessionId) {
    return sql<Message>(
      `select * from messages where session_id = $1 order by created_at asc, id asc`,
      [input.sessionId],
    );
  }
  if (input.workItemId) {
    return sql<Message>(
      `select * from messages where work_item_id = $1 order by created_at asc`,
      [input.workItemId],
    );
  }
  if (input.processId) {
    return sql<Message>(
      `select * from messages where process_id = $1 and work_item_id is null order by created_at asc`,
      [input.processId],
    );
  }
  return [];
}

export async function addMessage(input: {
  organizationId?: string | null;
  processId?: string | null;
  workItemId?: string | null;
  /** Home chat session; bumps the session's last activity. */
  sessionId?: string | null;
  role: "user" | "assistant" | "system";
  content: string;
  authorSub?: string | null;
  authorName?: string;
}): Promise<Message> {
  const id = createId("msg");
  await sql(
    `insert into messages (
       id, organization_id, process_id, work_item_id, session_id, role, content, author_sub, author_name
     ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      input.organizationId ?? null,
      input.processId ?? null,
      input.workItemId ?? null,
      input.sessionId ?? null,
      input.role,
      input.content,
      input.authorSub ?? null,
      input.authorName ?? "",
    ],
  );
  if (input.sessionId) {
    await sql(
      `update chat_sessions set last_message_at = now() where id = $1`,
      [input.sessionId],
    );
  }
  return (
    await sql<Message>(`select * from messages where id = $1`, [id])
  )[0];
}

function isoString(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value ?? "");
}

export type AttentionRow = WorkspaceAttentionItem & { bucket: AttentionBucket };

export type WorkspaceAttention = {
  /** Exact open-item totals per bucket (never capped by `perBucket`). */
  counts: Record<AttentionBucket, number>;
  /** Up to `perBucket` items per bucket, longest-waiting first. */
  byBucket: Record<AttentionBucket, AttentionRow[]>;
};

/**
 * Open work bucketed by the shared attention rule, in one query.
 *
 * SQL ranks items inside each raw (stage_type, stage_key, failed, optional)
 * group and counts every group; `classifyAttention` then folds groups into
 * buckets. The
 * bucketing rule lives only in `lib/issues/attention.ts`, yet totals are exact
 * however many items are open and only a few rows per group are read.
 */
export async function listWorkspaceAttention(
  organizationId: string,
  perBucket = 12,
): Promise<WorkspaceAttention> {
  const rows = await sql<
    Omit<WorkspaceAttentionItem, "updated_at"> & {
      updated_at: string | Date;
      rn: number | string;
      group_total: number | string;
    }
  >(
    `with open_items as (
       select
         wi.id,
         wi.title,
         wi.status,
         s.name as stage_name,
         coalesce(nullif(s.stage_type, ''), 'legacy') as stage_type,
         coalesce(s.stage_key, '') as stage_key,
         (coalesce(s.config->>'optional', '') = 'true'
           or coalesce(s.stage_key, '') = 'pull-and-run') as optional,
         p.id as process_id,
         p.name as process_name,
         coalesce(p.template_key, '') as template_key,
         wi.updated_at,
         ${LATEST_JOB_FAILED_SQL} as failed
       from work_items wi
       join stages s on s.id = wi.stage_id
       join processes p on p.id = wi.process_id
       where p.organization_id = $1
         and wi.status not in ('done', 'stopped')
         and wi.deleted_at is null
     ),
     ranked as (
       select o.*,
         row_number() over (
           partition by stage_type, stage_key, failed, optional
           order by updated_at asc, id
         ) as rn,
         count(*) over (partition by stage_type, stage_key, failed, optional) as group_total
       from open_items o
     )
     select * from ranked where rn <= $2`,
    [organizationId, perBucket],
  );

  const counts = emptyAttentionCounts();
  const byBucket: Record<AttentionBucket, AttentionRow[]> = {
    needs_you: [],
    failed: [],
    agents_working: [],
    waiting: [],
    done: [],
  };
  for (const { rn, group_total, ...raw } of rows) {
    const item: WorkspaceAttentionItem = {
      ...raw,
      failed: Boolean(raw.failed),
      optional: Boolean(raw.optional),
      updated_at: isoString(raw.updated_at),
    };
    const bucket = classifyAttention(item);
    if (Number(rn) === 1) counts[bucket] += Number(group_total) || 0;
    byBucket[bucket].push({ ...item, bucket });
  }
  for (const bucket of ATTENTION_ORDER) {
    byBucket[bucket] = byBucket[bucket]
      .sort(
        (a, b) =>
          a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id),
      )
      .slice(0, perBucket);
  }
  return { counts, byBucket };
}

export async function listOrganizationWorkItems(
  organizationId: string,
  limit = 100,
): Promise<OrganizationWorkItem[]> {
  const rows = await sql<OrganizationWorkItem & { inputs: unknown }>(
    `select
       wi.id,
       wi.title,
       wi.status,
       wi.inputs,
       s.name as stage_name,
       coalesce(nullif(s.stage_type, ''), 'legacy') as stage_type,
       coalesce(s.stage_key, '') as stage_key,
       (coalesce(s.config->>'optional', '') = 'true'
         or coalesce(s.stage_key, '') = 'pull-and-run') as optional,
       p.id as process_id,
       p.name as process_name,
       coalesce(p.template_key, '') as template_key,
       wi.updated_at,
       ${LATEST_JOB_FAILED_SQL} as failed
     from work_items wi
     join stages s on s.id = wi.stage_id
     join processes p on p.id = wi.process_id
     where p.organization_id = $1
       and wi.status <> 'done'
       and wi.deleted_at is null
     order by
       case
         when wi.status = 'stopped' then 3
         when coalesce(s.stage_type, 'legacy') in ('human', 'legacy')
         or coalesce(s.config->>'optional', '') = 'true'
         or coalesce(s.stage_key, '') = 'pull-and-run' then 0
         when s.stage_type = 'agent' then 1
         else 2
       end,
       wi.updated_at desc
     limit $2`,
    [organizationId, limit],
  );
  return rows.map((row) => ({
    ...row,
    failed: Boolean(row.failed),
    optional: Boolean(row.optional),
    updated_at: isoString(row.updated_at),
    inputs: parseWorkItemInputs(row.inputs),
  }));
}

export async function ensureOrgProcess(input: {
  organizationId: string;
  templateKey: string;
  createdBy: string;
  /** Already-resolved definition (custom flows aren't in the static list). */
  flow?: FlowDefinition;
}): Promise<Process> {
  const flow =
    input.flow?.key === input.templateKey
      ? input.flow
      : getFlow(input.templateKey);
  if (!flow) throw new Error("Unknown template");

  const existing = (
    await sql<Process>(
      `select * from processes
       where organization_id = $1
         and template_key = $2
       order by created_at asc
       limit 1`,
      [input.organizationId, input.templateKey],
    )
  )[0];
  if (existing) {
    await syncProcessTemplate(existing.id, flow);
    return (await getProcess(existing.id)) ?? existing;
  }

  return addProcessFromFlow({
    organizationId: input.organizationId,
    flow,
    createdBy: input.createdBy,
  });
}

export type WorkspaceBrief = {
  /** Most urgent open items: bucket order, then longest-waiting first. */
  attention: AttentionRow[];
  needsYou: number;
  failed: number;
  agentsWorking: number;
  waiting: number;
};

/**
 * Open-work summary for Forge's chat context and session headers. Counts are
 * exact and use the same buckets as Home and the Work page.
 */
export async function buildWorkspaceBrief(
  organizationId: string,
  perBucket = 8,
): Promise<WorkspaceBrief> {
  const { counts, byBucket } = await listWorkspaceAttention(
    organizationId,
    perBucket,
  );
  return {
    attention: ATTENTION_ORDER.flatMap((bucket) => byBucket[bucket]),
    needsYou: counts.needs_you,
    failed: counts.failed,
    agentsWorking: counts.agents_working,
    waiting: counts.waiting,
  };
}

export async function getOrganization(
  organizationId: string,
): Promise<Organization | null> {
  return (
    (
      await sql<Organization>(`select * from organizations where id = $1`, [
        organizationId,
      ])
    )[0] ?? null
  );
}

export async function assertOrgAccess(
  organizationId: string,
  userSub: string,
): Promise<boolean> {
  const rows = await sql<{ id: string }>(
    `select id from memberships where organization_id = $1 and user_sub = $2 limit 1`,
    [organizationId, userSub],
  );
  return Boolean(rows[0]);
}

export async function assertProcessAccess(
  processId: string,
  userSub: string,
): Promise<Process | null> {
  const process = await getProcess(processId);
  if (!process) return null;
  if (!process.organization_id) return null;
  const ok = await assertOrgAccess(process.organization_id, userSub);
  return ok ? process : null;
}

export { workItemHref } from "@/lib/work-links";

export { PROCESS_TEMPLATES };
