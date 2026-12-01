import { sql } from "@/lib/db";
import { flowKeyExists, resolveActiveFlow } from "@/lib/flows/custom";
import { startFlowWorkItem } from "@/lib/flows/start";
import {
  generateTriggerToken,
  hashTriggerToken,
  isTriggerKind,
  nextScheduleRun,
  TRIGGER_KINDS,
  TRIGGER_RATE_LIMIT_PER_HOUR,
  type ScheduleConfig,
  type TriggerConfig,
  type TriggerKind,
} from "@/lib/flows/trigger-kinds";
import { validateFlowInputs } from "@/lib/flows/types";
import { createId } from "@/lib/id";
import {
  enqueueTriggerSchedule,
  triggerScheduleDedupeKey,
} from "@/lib/jobs/enqueue";
import { cancelQueuedJobByDedupeKey } from "@/lib/jobs/queue";

/**
 * Flow triggers: ways to start a flow other than the Start-work form.
 * Every attempt to fire records a `flow_trigger_events` row first (unique on
 * the external id), so retries and redeliveries never start work twice, and
 * a trigger that can't start work always says why.
 */

export type TriggerEventStatus = "pending" | "started" | "skipped" | "rejected" | "failed";

type FlowTriggerRow = {
  id: string;
  organization_id: string;
  flow_key: string;
  kind: string;
  name: string;
  enabled: boolean;
  config: unknown;
  secret_hash: string | null;
  created_by: string;
  last_fired_at: string | Date | null;
  next_run_at: string | Date | null;
  last_error: string;
  created_at: string | Date;
  updated_at: string | Date;
  deleted_at: string | Date | null;
};

type FlowTriggerEventRow = {
  id: string;
  trigger_id: string;
  status: TriggerEventStatus;
  work_item_id: string | null;
  external_id: string | null;
  error: string;
  created_at: string | Date;
};

export type FlowTrigger = {
  id: string;
  organizationId: string;
  flowKey: string;
  kind: TriggerKind;
  name: string;
  enabled: boolean;
  config: TriggerConfig;
  createdBy: string;
  lastFiredAt: string | null;
  nextRunAt: string | null;
  lastError: string;
  createdAt: string;
  /** Internal: SHA-256 of the API token. Never sent to the client. */
  secretHash: string | null;
};

export type FlowTriggerEvent = {
  id: string;
  triggerId: string;
  status: TriggerEventStatus;
  workItemId: string | null;
  externalId: string | null;
  error: string;
  createdAt: string;
};

export class TriggerError extends Error {}

function iso(value: string | Date | null): string | null {
  if (value === null || value === undefined) return null;
  return new Date(value).toISOString();
}

function parseConfig(raw: unknown): TriggerConfig {
  const value = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
  return (value && typeof value === "object" ? value : {}) as TriggerConfig;
}

function toTrigger(row: FlowTriggerRow): FlowTrigger {
  return {
    id: row.id,
    organizationId: row.organization_id,
    flowKey: row.flow_key,
    kind: (isTriggerKind(row.kind) ? row.kind : "api") as TriggerKind,
    name: row.name,
    enabled: Boolean(row.enabled),
    config: parseConfig(row.config),
    createdBy: row.created_by,
    lastFiredAt: iso(row.last_fired_at),
    nextRunAt: iso(row.next_run_at),
    lastError: row.last_error ?? "",
    createdAt: iso(row.created_at)!,
    secretHash: row.secret_hash,
  };
}

function toEvent(row: FlowTriggerEventRow): FlowTriggerEvent {
  return {
    id: row.id,
    triggerId: row.trigger_id,
    status: row.status,
    workItemId: row.work_item_id,
    externalId: row.external_id,
    error: row.error ?? "",
    createdAt: iso(row.created_at)!,
  };
}

/** Client-safe view of a trigger (no secret hash). */
export type FlowTriggerSummary = Omit<FlowTrigger, "secretHash"> & {
  hasToken: boolean;
  events: FlowTriggerEvent[];
};

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

/** By id with no org scope: only for the public trigger endpoints. */
export async function getTriggerForRequest(id: string): Promise<FlowTrigger | null> {
  if (!/^ftr_[a-z0-9]+$/i.test(id)) return null;
  const row = (
    await sql<FlowTriggerRow>(
      `select * from flow_triggers where id = $1 and deleted_at is null`,
      [id],
    )
  )[0];
  return row ? toTrigger(row) : null;
}

export async function getTrigger(
  organizationId: string,
  id: string,
): Promise<FlowTrigger | null> {
  const row = (
    await sql<FlowTriggerRow>(
      `select * from flow_triggers
       where id = $1 and organization_id = $2 and deleted_at is null`,
      [id, organizationId],
    )
  )[0];
  return row ? toTrigger(row) : null;
}

export async function listTriggerEvents(
  triggerId: string,
  limit = 20,
): Promise<FlowTriggerEvent[]> {
  const rows = await sql<FlowTriggerEventRow>(
    `select * from flow_trigger_events where trigger_id = $1
     order by created_at desc, id desc limit $2`,
    [triggerId, limit],
  );
  return rows.map(toEvent);
}

/** A flow's triggers with their recent events, scoped to the organization. */
export async function listFlowTriggers(
  organizationId: string,
  flowKey: string,
): Promise<FlowTriggerSummary[]> {
  const rows = await sql<FlowTriggerRow>(
    `select * from flow_triggers
     where organization_id = $1 and flow_key = $2 and deleted_at is null
     order by created_at asc`,
    [organizationId, flowKey],
  );
  return Promise.all(
    rows.map(async (row) => {
      const { secretHash, ...trigger } = toTrigger(row);
      return {
        ...trigger,
        hasToken: Boolean(secretHash),
        events: await listTriggerEvents(row.id),
      };
    }),
  );
}

/* ------------------------------------------------------------------ */
/* Writes                                                              */
/* ------------------------------------------------------------------ */

function cleanName(value: string, kind: TriggerKind): string {
  return value.trim().slice(0, 80) || `${TRIGGER_KINDS[kind].label} trigger`;
}

/** Point the schedule job at the trigger's next occurrence (or remove it). */
async function syncSchedule(trigger: FlowTrigger): Promise<string | null> {
  await cancelQueuedJobByDedupeKey(
    triggerScheduleDedupeKey(trigger.id),
    "Schedule changed",
  );
  const next =
    trigger.kind === "schedule" && trigger.enabled
      ? nextScheduleRun(trigger.config as ScheduleConfig, new Date())
      : null;
  await sql(
    `update flow_triggers set next_run_at = $2, updated_at = now() where id = $1`,
    [trigger.id, next],
  );
  if (next) await enqueueTriggerSchedule({ triggerId: trigger.id, occurrence: next });
  return next?.toISOString() ?? null;
}

export async function createTrigger(input: {
  organizationId: string;
  actorSub: string;
  flowKey: string;
  kind: string;
  name: string;
  config: unknown;
}): Promise<{ trigger: FlowTrigger; token: string | null }> {
  if (!isTriggerKind(input.kind)) throw new TriggerError("Unknown trigger type");
  if (!(await flowKeyExists(input.flowKey, input.organizationId))) {
    throw new TriggerError("Flow not found");
  }
  const normalized = TRIGGER_KINDS[input.kind].normalizeConfig(input.config);
  if (!normalized.ok) throw new TriggerError(normalized.error);
  const token = input.kind === "api" ? generateTriggerToken() : null;
  const id = createId("ftr");
  await sql(
    `insert into flow_triggers (
       id, organization_id, flow_key, kind, name, enabled, config, secret_hash, created_by
     ) values ($1, $2, $3, $4, $5, true, $6::jsonb, $7, $8)`,
    [
      id,
      input.organizationId,
      input.flowKey,
      input.kind,
      cleanName(input.name, input.kind),
      JSON.stringify(normalized.config),
      token ? hashTriggerToken(token) : null,
      input.actorSub,
    ],
  );
  const created = (await getTrigger(input.organizationId, id))!;
  if (created.kind === "schedule") {
    created.nextRunAt = await syncSchedule(created);
  }
  return { trigger: created, token };
}

export async function updateTrigger(input: {
  organizationId: string;
  id: string;
  name?: string;
  enabled?: boolean;
  config?: unknown;
}): Promise<FlowTrigger> {
  const trigger = await getTrigger(input.organizationId, input.id);
  if (!trigger) throw new TriggerError("Trigger not found");
  let config = trigger.config;
  if (input.config !== undefined) {
    const normalized = TRIGGER_KINDS[trigger.kind].normalizeConfig(input.config);
    if (!normalized.ok) throw new TriggerError(normalized.error);
    config = normalized.config;
  }
  await sql(
    `update flow_triggers
     set name = $2, enabled = $3, config = $4::jsonb, updated_at = now(),
         last_error = case when $3 then last_error else '' end
     where id = $1`,
    [
      trigger.id,
      input.name === undefined ? trigger.name : cleanName(input.name, trigger.kind),
      input.enabled ?? trigger.enabled,
      JSON.stringify(config),
    ],
  );
  const updated = (await getTrigger(input.organizationId, trigger.id))!;
  if (updated.kind === "schedule") updated.nextRunAt = await syncSchedule(updated);
  return updated;
}

/** Replace an API trigger's token; the old one stops working at once. */
export async function rotateTriggerToken(input: {
  organizationId: string;
  id: string;
}): Promise<string> {
  const trigger = await getTrigger(input.organizationId, input.id);
  if (!trigger || trigger.kind !== "api") throw new TriggerError("Trigger not found");
  const token = generateTriggerToken();
  await sql(
    `update flow_triggers set secret_hash = $2, updated_at = now() where id = $1`,
    [trigger.id, hashTriggerToken(token)],
  );
  return token;
}

export async function deleteTrigger(input: {
  organizationId: string;
  id: string;
}): Promise<boolean> {
  const rows = await sql<{ id: string }>(
    `update flow_triggers
     set deleted_at = now(), enabled = false, next_run_at = null, updated_at = now()
     where id = $1 and organization_id = $2 and deleted_at is null
     returning id`,
    [input.id, input.organizationId],
  );
  if (!rows[0]) return false;
  await cancelQueuedJobByDedupeKey(triggerScheduleDedupeKey(input.id), "Trigger deleted");
  return true;
}

/* ------------------------------------------------------------------ */
/* Firing                                                              */
/* ------------------------------------------------------------------ */

export type FireResult = {
  eventId: string;
  status: TriggerEventStatus;
  workItemId: string | null;
  error: string;
  /** The input field that failed validation, for `rejected`. */
  field?: string;
  /** True when this external id was seen before; nothing new was started. */
  duplicate: boolean;
  rateLimited?: boolean;
};

async function finishEvent(
  trigger: FlowTrigger,
  eventId: string,
  result: { status: Exclude<TriggerEventStatus, "pending">; workItemId?: string; error?: string },
): Promise<void> {
  await sql(
    `update flow_trigger_events set status = $2, work_item_id = $3, error = $4
     where id = $1`,
    [eventId, result.status, result.workItemId ?? null, (result.error ?? "").slice(0, 2000)],
  );
  await sql(
    `update flow_triggers
     set last_fired_at = case when $2 = 'started' then now() else last_fired_at end,
         last_error = $3, updated_at = now()
     where id = $1`,
    [trigger.id, result.status, result.status === "started" ? "" : (result.error ?? "").slice(0, 2000)],
  );
}

async function startedInLastHour(triggerId: string): Promise<number> {
  const rows = await sql<{ n: number }>(
    `select count(*)::int as n from flow_trigger_events
     where trigger_id = $1 and status = 'started'
       and created_at > now() - interval '1 hour'`,
    [triggerId],
  );
  return Number(rows[0]?.n ?? 0);
}

/**
 * Start the trigger's flow with `rawInputs`. Records the attempt first; a
 * repeated `externalId` returns the original attempt instead of starting
 * again. Never throws for expected outcomes (skipped/rejected/failed).
 */
export async function fireTrigger(
  trigger: FlowTrigger,
  rawInputs: Record<string, string>,
  meta: { externalId?: string | null } = {},
): Promise<FireResult> {
  const eventId = createId("fte");
  const inserted = await sql<FlowTriggerEventRow>(
    `insert into flow_trigger_events (id, trigger_id, status, external_id)
     values ($1, $2, 'pending', $3)
     on conflict (trigger_id, external_id) do nothing
     returning *`,
    [eventId, trigger.id, meta.externalId ?? null],
  );
  if (!inserted[0]) {
    const existing = (
      await sql<FlowTriggerEventRow>(
        `select * from flow_trigger_events where trigger_id = $1 and external_id = $2`,
        [trigger.id, meta.externalId ?? null],
      )
    )[0];
    return {
      eventId: existing?.id ?? "",
      status: existing?.status ?? "pending",
      workItemId: existing?.work_item_id ?? null,
      error: existing?.error ?? "",
      duplicate: true,
    };
  }

  const done = async (
    status: Exclude<TriggerEventStatus, "pending">,
    extra: { workItemId?: string; error?: string; field?: string } = {},
  ): Promise<FireResult> => {
    await finishEvent(trigger, eventId, { status, ...extra });
    return {
      eventId,
      status,
      workItemId: extra.workItemId ?? null,
      error: extra.error ?? "",
      field: extra.field,
      duplicate: false,
    };
  };

  if (!trigger.enabled) return done("skipped", { error: "The trigger is disabled" });

  if ((await startedInLastHour(trigger.id)) >= TRIGGER_RATE_LIMIT_PER_HOUR) {
    const limited = await done("rejected", {
      error: `Rate limit: at most ${TRIGGER_RATE_LIMIT_PER_HOUR} items per hour per trigger`,
    });
    return { ...limited, rateLimited: true };
  }

  const resolved = await resolveActiveFlow(trigger.flowKey, trigger.organizationId);
  if (!resolved.ok) return done("skipped", { error: resolved.reason });
  const { flow } = resolved;

  const validated = validateFlowInputs(flow.inputs, rawInputs);
  if (!validated.ok) {
    return done("rejected", { error: validated.error, field: validated.field });
  }

  try {
    const { item } = await startFlowWorkItem({
      organizationId: trigger.organizationId,
      actorSub: `trigger:${trigger.id}`,
      flow,
      inputs: validated.inputs,
      origin: {
        source: "trigger",
        trigger_id: trigger.id,
        trigger_name: trigger.name,
        kind: trigger.kind,
        event_id: eventId,
      },
    });
    return done("started", { workItemId: item.id });
  } catch (error) {
    return done("failed", {
      error: error instanceof Error ? error.message : "Could not start the flow",
    });
  }
}

/**
 * Make sure every enabled schedule trigger has its next run queued (e.g.
 * after the worker was down or a job was lost). The dedupe key makes this a
 * no-op when one is already queued; a missed occurrence fires once, now.
 */
export async function reconcileScheduleTriggers(): Promise<number> {
  const rows = await sql<FlowTriggerRow>(
    `select * from flow_triggers
     where kind = 'schedule' and enabled and deleted_at is null`,
  );
  let queued = 0;
  for (const row of rows) {
    const trigger = toTrigger(row);
    let occurrence = trigger.nextRunAt ? new Date(trigger.nextRunAt) : null;
    if (!occurrence) {
      occurrence = nextScheduleRun(trigger.config as ScheduleConfig, new Date());
      if (!occurrence) continue;
      await sql(`update flow_triggers set next_run_at = $2 where id = $1`, [
        trigger.id,
        occurrence,
      ]);
    }
    if (await enqueueTriggerSchedule({ triggerId: trigger.id, occurrence })) queued += 1;
  }
  return queued;
}

/** Record the next occurrence after a scheduled run. */
export async function setTriggerNextRun(triggerId: string, next: Date | null): Promise<void> {
  await sql(`update flow_triggers set next_run_at = $2 where id = $1`, [triggerId, next]);
}

/** By id for the worker (no org scope; the job itself is trusted). */
export async function getTriggerById(id: string): Promise<FlowTrigger | null> {
  const row = (
    await sql<FlowTriggerRow>(`select * from flow_triggers where id = $1`, [id])
  )[0];
  return row && !row.deleted_at ? toTrigger(row) : null;
}
