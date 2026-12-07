/**
 * `connector.sync` job handler: on-demand and scheduled syncs with retries.
 *
 * - transient: throw (redacted, fixed wording) → queue backoff retry, up to
 *   CONNECTOR_SYNC_MAX_ATTEMPTS.
 * - rate_limited: reschedule after Retry-After (at most 3 waits).
 * - auth / config / permanent: recorded once, no retry.
 * Scheduled jobs always requeue themselves for the next occurrence.
 */
import {
  getConnectorConnectionById,
  listScheduledConnections,
  recordSyncFailure,
  setConnectionNextSync,
} from "@/lib/connectors/connections";
import { getConnector } from "@/lib/connectors/registry";
import { runConnectorSync } from "@/lib/connectors/sync";
import { nextFactRun } from "@/lib/facts/schedule";
import {
  enqueueConnectorSchedule,
  type ConnectorSyncPayload,
} from "@/lib/jobs/enqueue";
import type { JobContext, JobOutcome } from "@/lib/jobs/handlers";
import type { Job } from "@/lib/jobs/queue";

const DONE: JobOutcome = { type: "done" };
const MAX_RATE_LIMIT_WAITS = 3;

export async function handleConnectorSyncJob(
  job: Job,
  ctx: JobContext,
): Promise<JobOutcome> {
  const payload = job.payload as ConnectorSyncPayload;
  const connection = await getConnectorConnectionById(payload.connectionId);
  if (!connection || connection.status !== "connected") return DONE;
  const scheduled = payload.trigger === "schedule";

  if (scheduled) {
    if (!connection.syncEnabled || !connection.scheduleCron) return DONE;
    // Schedule edited since this job was queued: the replacement owns it.
    if (
      payload.occurrence &&
      connection.nextSyncAt &&
      connection.nextSyncAt !== payload.occurrence
    ) {
      return DONE;
    }
  }

  const outcome = await runConnectorSync({
    connectionId: connection.id,
    trigger: payload.trigger,
    attempt: job.attempts,
    maxAttempts: job.max_attempts,
    signal: ctx.signal,
  });

  if (outcome.status === "failed") {
    if (outcome.code === "rate_limited") {
      const waits = payload.rateLimitWaits ?? 0;
      if (waits < MAX_RATE_LIMIT_WAITS) {
        return {
          type: "reschedule",
          delayMs: outcome.retryAfterMs ?? 60_000,
          payload: { ...payload, rateLimitWaits: waits + 1 },
        };
      }
      await recordSyncFailure(connection.id, {
        at: new Date(),
        code: "rate_limited",
        message: "Provider rate-limited us; gave up for now",
        final: true,
      });
    } else if (outcome.retry) {
      // Fixed wording only: this lands in jobs.last_error.
      throw new Error(`${outcome.message} (${outcome.code})`);
    }
  }

  if (!scheduled) return DONE;

  const fresh = await getConnectorConnectionById(connection.id);
  if (!fresh || fresh.status !== "connected" || !fresh.syncEnabled || !fresh.scheduleCron) {
    return DONE;
  }
  const occurrence = payload.occurrence ? Date.parse(payload.occurrence) : Date.now();
  const next = nextFactRun(
    { cron: fresh.scheduleCron, timezone: fresh.scheduleTimezone },
    new Date(Math.max(Date.now(), occurrence)),
  );
  await setConnectionNextSync(fresh.id, next);
  if (!next) return DONE;
  const nextPayload: ConnectorSyncPayload = {
    connectionId: fresh.id,
    trigger: "schedule",
    occurrence: next.toISOString(),
  };
  return {
    type: "reschedule",
    delayMs: Math.max(0, next.getTime() - Date.now()),
    payload: nextPayload,
  };
}

/**
 * Make sure every scheduled connection has its job queued (e.g. after a
 * restore or a lost job). Dedupe makes this a no-op when one is queued.
 */
export async function reconcileConnectorSchedules(): Promise<number> {
  let queued = 0;
  for (const connection of await listScheduledConnections()) {
    if (!getConnector(connection.connectorKey) || !connection.nextSyncAt) continue;
    const job = await enqueueConnectorSchedule({
      connectionId: connection.id,
      occurrence: new Date(connection.nextSyncAt),
    });
    if (job) queued += 1;
  }
  return queued;
}
