import { addMessage, addStageRunEvent, getWorkItem, listStages } from "@/lib/factory";
import {
  isFlowStoppedError,
  isStageHaltedError,
  isStoppedStatus,
} from "@/lib/flows/errors";
import { advanceWorkItem } from "@/lib/flows/runtime";
import {
  getAgentRun,
  isActiveAgentRunStatus,
  listAgentRunsForWorkItem,
} from "@/lib/integrations/agent-runs";
import { pollAgentRun } from "@/lib/coding-agents/poll";
import {
  nextScheduleRun,
  renderScheduleInputs,
  type ScheduleConfig,
} from "@/lib/flows/trigger-kinds";
import { fireTrigger, getTriggerById, setTriggerNextRun } from "@/lib/flows/triggers";
import { handleConnectorSyncJob } from "@/lib/connectors/job";
import { hydrateMetric } from "@/lib/facts/hydrate";
import { getMetricById } from "@/lib/facts/store";
import {
  enqueueAgentRunPoll,
  enqueueFactHydrate,
  type AgentRunPollPayload,
  type FactHydratePayload,
  type StageExecutePayload,
  type TriggerSchedulePayload,
} from "@/lib/jobs/enqueue";
import type { Job, JobKind } from "@/lib/jobs/queue";

/** What the worker should do with the job after the handler returns. */
export type JobOutcome =
  | { type: "done" }
  | { type: "reschedule"; delayMs: number; payload?: Record<string, unknown> };

export type JobContext = {
  /** Fires when the job is cancelled (its flow was stopped or deleted). */
  signal: AbortSignal;
};

export type JobHandler = (job: Job, ctx: JobContext) => Promise<JobOutcome>;

const DONE: JobOutcome = { type: "done" };

/**
 * Pending script stages (e.g. CI checks) are re-checked at most this far
 * apart, so a green check advances the item within ~30 s.
 */
export const PENDING_CHECK_CAP_MS = 30_000;
/** External agent runs are polled at most this far apart. */
export const AGENT_POLL_CAP_MS = 20_000;
/** Re-check pending script stages for up to ~6 hours (720 × 30 s). */
const MAX_PENDING_CHECKS = 720;
/** Stop polling external agent runs after 24 hours. */
const MAX_AGENT_RUN_AGE_MS = 24 * 60 * 60 * 1000;

export function backoff(step: number, baseMs: number, capMs: number): number {
  return Math.min(capMs, Math.round(baseMs * 1.5 ** step));
}

async function executeStage(job: Job, ctx: JobContext): Promise<JobOutcome> {
  const payload = job.payload as StageExecutePayload;
  const item = await getWorkItem(payload.itemId);
  // Stale job: item deleted, finished, stopped, or moved on since queued.
  if (
    !item ||
    item.status === "done" ||
    isStoppedStatus(item.status) ||
    item.stage_id !== payload.stageId
  ) {
    return DONE;
  }

  let result;
  try {
    result = await advanceWorkItem({
      itemId: item.id,
      outcome: "default",
      actorSub: payload.actorSub,
      execute: true,
      signal: ctx.signal,
    });
  } catch (error) {
    // Stopped mid-run: the stop already recorded the cancellation.
    if (ctx.signal.aborted || isFlowStoppedError(error)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (isStageHaltedError(error)) {
      // The stage's failure is already recorded; explain the stop and fail
      // the job so the item shows under "Failed" instead of looping.
      await addMessage({
        processId: item.process_id,
        workItemId: item.id,
        role: "system",
        content: `${message} Run it again when ready.`,
        authorName: "Worker",
      });
      throw error;
    }
    const stage = (await listStages(item.process_id)).find(
      (s) => s.id === payload.stageId,
    );
    await addStageRunEvent({
      workItemId: item.id,
      processId: item.process_id,
      stageKey: stage?.stage_key || payload.stageId,
      stageType: stage?.stage_type ?? "script",
      outcome: "failure",
      summary: `${stage?.name ?? "Stage"} failed: ${message}`,
      createdBy: payload.actorSub,
      metadata: { jobId: job.id },
    });
    await addMessage({
      processId: item.process_id,
      workItemId: item.id,
      role: "system",
      content: `${stage?.name ?? "Stage"} failed: ${message}. Run it again when ready.`,
      authorName: "Worker",
    });
    throw error;
  }

  if (!result.pending) return DONE;

  // An external agent (Cursor) is building: hand off to a poll job.
  const runs = await listAgentRunsForWorkItem(item.id);
  const active = runs.filter((r) => isActiveAgentRunStatus(r.status));
  if (active.length) {
    for (const run of active) {
      await enqueueAgentRunPoll({
        runId: run.id,
        workItemId: item.id,
        actorSub: payload.actorSub,
      });
    }
    return DONE;
  }

  // Otherwise the stage itself is waiting (e.g. PR checks): re-check later.
  const checks = (payload.checks ?? 0) + 1;
  if (checks > MAX_PENDING_CHECKS) {
    await addMessage({
      processId: item.process_id,
      workItemId: item.id,
      role: "system",
      content: "Stopped re-checking this stage after 6 hours. Run it again to resume.",
      authorName: "Worker",
    });
    return DONE;
  }
  return {
    type: "reschedule",
    delayMs: backoff(checks, 15_000, PENDING_CHECK_CAP_MS),
    payload: { ...payload, checks },
  };
}

async function pollRun(job: Job, ctx: JobContext): Promise<JobOutcome> {
  const payload = job.payload as AgentRunPollPayload;
  const run = await getAgentRun(payload.runId);
  if (!run || !isActiveAgentRunStatus(run.status)) return DONE;
  const item = await getWorkItem(run.work_item_id);
  if (!item || isStoppedStatus(item.status)) return DONE;
  if (ctx.signal.aborted) return DONE;

  const result = await pollAgentRun(run, payload.actorSub);
  if (!isActiveAgentRunStatus(result.run.status)) return DONE;

  if (Date.now() - new Date(run.created_at).getTime() > MAX_AGENT_RUN_AGE_MS) {
    await addMessage({
      processId: run.process_id,
      workItemId: run.work_item_id,
      role: "system",
      content: `Stopped watching agent run after 24 hours (last status ${result.run.status}).`,
      authorName: "Worker",
    });
    return DONE;
  }

  const polls = (payload.polls ?? 0) + 1;
  return {
    type: "reschedule",
    delayMs: backoff(polls, 10_000, AGENT_POLL_CAP_MS),
    payload: { ...payload, polls },
  };
}

/**
 * Fire a schedule trigger for one occurrence, then requeue this job for the
 * next. Firing is idempotent per occurrence (`schedule:<ISO>`), so a retry
 * after a crash can't start a second item. A missed occurrence (worker was
 * down) fires once; the next run is computed from now, with no backfill.
 */
async function fireScheduledTrigger(job: Job): Promise<JobOutcome> {
  const payload = job.payload as TriggerSchedulePayload;
  const trigger = await getTriggerById(payload.triggerId);
  if (!trigger || trigger.kind !== "schedule" || !trigger.enabled) return DONE;

  // Edited since this job was queued: the replacement job owns the schedule.
  if (trigger.nextRunAt && trigger.nextRunAt !== payload.occurrence) return DONE;

  const occurrence = new Date(payload.occurrence);
  const config = trigger.config as ScheduleConfig;
  await fireTrigger(trigger, renderScheduleInputs(config, occurrence), {
    externalId: `schedule:${payload.occurrence}`,
  });

  const fresh = await getTriggerById(trigger.id);
  if (!fresh || !fresh.enabled || fresh.kind !== "schedule") return DONE;
  const after = new Date(Math.max(Date.now(), occurrence.getTime()));
  const next = nextScheduleRun(fresh.config as ScheduleConfig, after);
  await setTriggerNextRun(fresh.id, next);
  if (!next) return DONE;
  const nextPayload: TriggerSchedulePayload = {
    triggerId: fresh.id,
    occurrence: next.toISOString(),
  };
  return {
    type: "reschedule",
    delayMs: Math.max(0, next.getTime() - Date.now()),
    payload: nextPayload,
  };
}

/**
 * Hydrate one scheduled fact, then requeue for the next occurrence.
 * On-demand hydrates skip this job kind and call hydrateMetric directly.
 */
async function hydrateScheduledFact(job: Job): Promise<JobOutcome> {
  const payload = job.payload as FactHydratePayload;
  const metric = await getMetricById(payload.metricId);
  if (
    !metric ||
    !metric.enabled ||
    !metric.scheduleCron ||
    metric.sourceKind === "manual" ||
    metric.sourceKind === "connector"
  ) {
    return DONE;
  }
  // Edited since this job was queued: the replacement job owns the schedule.
  if (metric.nextRunAt && metric.nextRunAt !== payload.occurrence) return DONE;

  await hydrateMetric(metric.id, {
    actorSub: "schedule",
    reschedule: true,
  });

  const fresh = await getMetricById(metric.id);
  if (
    !fresh ||
    !fresh.enabled ||
    !fresh.scheduleCron ||
    !fresh.nextRunAt ||
    fresh.sourceKind === "manual"
  ) {
    return DONE;
  }
  await enqueueFactHydrate({
    metricId: fresh.id,
    occurrence: new Date(fresh.nextRunAt),
  });
  return DONE;
}

export const JOB_HANDLERS: Record<JobKind, JobHandler> = {
  "stage.execute": executeStage,
  "agent_run.poll": pollRun,
  "trigger.schedule": fireScheduledTrigger,
  "fact.hydrate": hydrateScheduledFact,
  "connector.sync": handleConnectorSyncJob,
};
