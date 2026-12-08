/**
 * One sync run: lock → adapter.sync → write Facts → record run + health.
 * Called by the `connector.sync` job (src/lib/jobs/handlers.ts); queue syncs
 * with `queueConnectorSync` / `scheduleConnectorSync`, never inline in a
 * request.
 */
import { sql } from "@/lib/db";
import {
  getConnectorConnectionById,
  recordSyncFailure,
  recordSyncSuccess,
  setConnectionNextSync,
  type ConnectorConnection,
} from "@/lib/connectors/connections";
import {
  getConnectorAccessToken,
  knownSecretsFor,
} from "@/lib/connectors/credentials";
import {
  ConnectorError,
  isConnectorErrorCode,
  toConnectorError,
  type ConnectorErrorCode,
} from "@/lib/connectors/errors";
import { writeConnectorFacts } from "@/lib/connectors/facts";
import { redact } from "@/lib/connectors/redact";
import { getConnector } from "@/lib/connectors/registry";
import {
  assertWriteAllowed,
  checkGrantedScopes,
  parseScopeList,
} from "@/lib/connectors/scopes";
import type {
  ConnectorAdapter,
  ConnectorContext,
  FetchLike,
  SyncRange,
  SyncTrigger,
} from "@/lib/connectors/types";
import { nextFactRun } from "@/lib/facts/schedule";
import { isoDate } from "@/lib/facts/store";
import { createId } from "@/lib/id";
import {
  connectorScheduleDedupeKey,
  connectorSyncDedupeKey,
  enqueueConnectorSchedule,
  enqueueConnectorSync,
} from "@/lib/jobs/enqueue";
import { cancelQueuedJobByDedupeKey } from "@/lib/jobs/queue";

/** A `running` row older than this is from a crashed worker. */
const STUCK_RUN_MS = 30 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

export type ConnectorSyncRun = {
  id: string;
  connectionId: string;
  connectorKey: string;
  trigger: SyncTrigger;
  status: "running" | "succeeded" | "failed";
  attempt: number;
  rangeStart: string | null;
  rangeEnd: string | null;
  factsWritten: number;
  errorCode: ConnectorErrorCode | null;
  error: string;
  startedAt: string;
  finishedAt: string | null;
};

export type SyncOutcome =
  | { status: "skipped"; reason: "not_connected" | "unknown_connector" | "already_running" }
  | { status: "succeeded"; runId: string; factsWritten: number }
  | {
      status: "failed";
      runId: string;
      code: ConnectorErrorCode;
      /** Fixed, user-safe wording. */
      message: string;
      /** The job should retry (transient, attempts left). */
      retry: boolean;
      retryAfterMs: number | null;
    };

function utcDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Window length for a connection: `config.windowDays` when it is one of the
 * adapter's `windowOptions`, otherwise the adapter's `syncWindowDays`.
 */
export function syncWindowDaysFor(
  defaults: ConnectorAdapter["defaults"],
  config: Record<string, unknown> = {},
): number {
  const chosen = Number(config.windowDays);
  if (Number.isInteger(chosen) && (defaults.windowOptions ?? []).includes(chosen)) {
    return chosen;
  }
  return defaults.syncWindowDays;
}

/** Inclusive window ending `expectedDataLagDays` before today (UTC). */
export function syncRangeFor(
  defaults: ConnectorAdapter["defaults"],
  now: Date,
  config: Record<string, unknown> = {},
): SyncRange {
  const lag = Math.max(0, defaults.expectedDataLagDays ?? 0);
  const endMs = now.getTime() - lag * DAY_MS;
  const days = syncWindowDaysFor(defaults, config);
  const startMs = endMs - (Math.max(1, days) - 1) * DAY_MS;
  return { start: utcDate(startMs), end: utcDate(endMs) };
}

/**
 * OAuth connections must hold exactly the scopes the connector asks for.
 * Grants from before the framework (e.g. with `include_granted_scopes` or
 * extra sign-in scopes) are refused so the user reconnects with a clean one.
 */
export function assertStoredScopeAllowed(
  connection: Pick<ConnectorConnection, "scope" | "accessMode">,
  adapter: ConnectorAdapter,
): void {
  if (adapter.auth.kind !== "oauth2") return;
  const stored = parseScopeList(connection.scope);
  if (stored.length === 0) return;
  const check = checkGrantedScopes({
    auth: adapter.auth,
    mode: connection.accessMode,
    granted: stored.join(" "),
  });
  if (!check.ok || check.extra.length > 0) {
    throw new ConnectorError("auth", {
      detail: `Stored grant has scopes the connector doesn't request (${check.extra.length})`,
    });
  }
}

/** Message stored on the connection and shown to people and Forge. */
export function userFacingSyncError(
  error: ConnectorError,
  input: { runId: string; retry: boolean; attempt: number },
): string {
  switch (error.code) {
    case "auth":
      return "Reconnect required";
    case "config":
      return error.safeMessage === "Connector needs setup"
        ? "Connector needs setup (e.g. choose a property)"
        : error.safeMessage;
    case "rate_limited": {
      const at = new Date(Date.now() + (error.retryAfterMs ?? 60_000));
      return `Provider rate-limited us; retrying at ${at.toISOString().slice(0, 16).replace("T", " ")} UTC`;
    }
    case "transient":
      return input.retry
        ? "Provider unavailable; retrying"
        : `Provider unavailable; retried ${input.attempt}×`;
    case "write_not_enabled":
      return error.safeMessage;
    case "permanent":
      return `Unexpected error (ref ${input.runId})`;
  }
}

export function buildConnectorContext(input: {
  connection: ConnectorConnection;
  adapter: ConnectorAdapter;
  signal: AbortSignal;
  fetchImpl?: FetchLike;
  onSecret?: (secret: string) => void;
  /** Override token lookup (e.g. testing a not-yet-saved API key). */
  accessToken?: string;
}): ConnectorContext {
  const { connection, adapter } = input;
  const fetchImpl = input.fetchImpl ?? ((url, init) => fetch(url, init));
  return {
    organizationId: connection.organizationId,
    connectionId: connection.id,
    connectorKey: adapter.key,
    config: connection.config,
    accessMode: connection.accessMode,
    getAccessToken: async () => {
      if (input.accessToken !== undefined) return input.accessToken;
      return getConnectorAccessToken(connection, adapter, {
        fetchImpl: input.fetchImpl,
        onSecret: input.onSecret,
      });
    },
    fetch: (url, init) => fetchImpl(url, { signal: input.signal, ...init }),
    signal: input.signal,
    assertWrite: () => assertWriteAllowed(connection.accessMode),
  };
}

async function releaseStuckRuns(connectionId: string): Promise<void> {
  await sql(
    `update connector_sync_runs set
       status = 'failed', error_code = 'transient',
       error = 'Sync interrupted (worker stopped)', finished_at = now()
     where connection_id = $1 and status = 'running'
       and started_at < now() - ($2::text || ' milliseconds')::interval`,
    [connectionId, String(STUCK_RUN_MS)],
  );
}

/** Insert the `running` row; null when another run holds the lock. */
async function startRun(input: {
  connection: ConnectorConnection;
  trigger: SyncTrigger;
  attempt: number;
  range: SyncRange;
}): Promise<string | null> {
  await releaseStuckRuns(input.connection.id);
  const id = createId("csr");
  try {
    const rows = await sql<{ id: string }>(
      `insert into connector_sync_runs (
         id, connection_id, organization_id, connector_key, trigger, status,
         attempt, range_start, range_end
       ) values ($1, $2, $3, $4, $5, 'running', $6, $7::date, $8::date)
       on conflict do nothing
       returning id`,
      [
        id,
        input.connection.id,
        input.connection.organizationId,
        input.connection.connectorKey,
        input.trigger,
        input.attempt,
        input.range.start,
        input.range.end,
      ],
    );
    return rows[0]?.id ?? null;
  } catch (error) {
    if (/unique|duplicate/i.test(error instanceof Error ? error.message : "")) {
      return null;
    }
    throw error;
  }
}

async function finishRun(
  runId: string,
  connectionId: string,
  input: { status: "succeeded" | "failed"; factsWritten?: number; code?: string; error?: string },
): Promise<void> {
  await sql(
    `update connector_sync_runs set
       status = $2, facts_written = $3, error_code = $4, error = $5, finished_at = now()
     where id = $1`,
    [runId, input.status, input.factsWritten ?? 0, input.code ?? "", (input.error ?? "").slice(0, 1000)],
  );
  await sql(
    `delete from connector_sync_runs
     where connection_id = $1 and status <> 'running'
       and id not in (
         select id from connector_sync_runs where connection_id = $1
         order by started_at desc limit 50
       )`,
    [connectionId],
  );
}

/**
 * Run one sync for a connection. Never throws for connector failures: the
 * outcome says whether the job should retry. Every message stored is either
 * fixed wording or redacted.
 */
export async function runConnectorSync(input: {
  connectionId: string;
  trigger: SyncTrigger;
  attempt?: number;
  maxAttempts?: number;
  signal?: AbortSignal;
  now?: Date;
  fetchImpl?: FetchLike;
}): Promise<SyncOutcome> {
  const connection = await getConnectorConnectionById(input.connectionId);
  if (!connection || connection.status !== "connected") {
    return { status: "skipped", reason: "not_connected" };
  }
  const adapter = getConnector(connection.connectorKey);
  if (!adapter) return { status: "skipped", reason: "unknown_connector" };

  const now = input.now ?? new Date();
  const attempt = Math.max(1, input.attempt ?? 1);
  const maxAttempts = Math.max(1, input.maxAttempts ?? 1);
  const range = syncRangeFor(adapter.defaults, now, connection.config);
  const runId = await startRun({ connection, trigger: input.trigger, attempt, range });
  if (!runId) return { status: "skipped", reason: "already_running" };

  const secrets = new Set(await knownSecretsFor(connection.id));
  const signal = input.signal ?? new AbortController().signal;
  const ctx = buildConnectorContext({
    connection,
    adapter,
    signal,
    fetchImpl: input.fetchImpl,
    onSecret: (secret) => secrets.add(secret),
  });

  try {
    assertStoredScopeAllowed(connection, adapter);
    const result = await adapter.sync(ctx, { range, signal });
    if (signal.aborted) throw new ConnectorError("transient", { detail: "Sync cancelled" });
    const factsWritten = await writeConnectorFacts({
      adapter,
      organizationId: connection.organizationId,
      connectionId: connection.id,
      runId,
      facts: result.facts,
      tags: result.tags,
      secrets: [...secrets],
      syncedAt: now,
    });
    await finishRun(runId, connection.id, { status: "succeeded", factsWritten });
    await recordSyncSuccess(connection.id, {
      at: now,
      dataThrough: result.dataThrough ?? range.end,
    });
    return { status: "succeeded", runId, factsWritten };
  } catch (raw) {
    const error = toConnectorError(raw);
    const retry = error.code === "transient" && attempt < maxAttempts;
    const message = userFacingSyncError(error, { runId, retry, attempt });
    const detail = redact(error.detail, [...secrets]);
    await finishRun(runId, connection.id, {
      status: "failed",
      code: error.code,
      error: detail ? `${message} — ${detail}` : message,
    });
    await recordSyncFailure(connection.id, {
      at: now,
      code: error.code,
      message,
      // Pending retries/rate-limit waits aren't counted until they give up.
      final: !retry && error.code !== "rate_limited",
    });
    if (detail) console.warn(`[connectors] ${adapter.key} sync ${runId} failed: ${detail}`);
    return {
      status: "failed",
      runId,
      code: error.code,
      message,
      retry,
      retryAfterMs: error.code === "rate_limited" ? (error.retryAfterMs ?? 60_000) : null,
    };
  }
}

/** "Sync now" / post-connect sync. Not blocked by a queued scheduled job. */
export async function queueConnectorSync(input: {
  connectionId: string;
  trigger: "manual" | "connect";
}) {
  return enqueueConnectorSync(input);
}

/**
 * (Re)queue the scheduled job for a connection's next occurrence, or cancel
 * it when sync is disabled. Mirrors the fact schedule pattern.
 */
export async function scheduleConnectorSync(
  connection: Pick<
    ConnectorConnection,
    "id" | "status" | "syncEnabled" | "scheduleCron" | "scheduleTimezone"
  >,
  after = new Date(),
): Promise<Date | null> {
  await cancelQueuedJobByDedupeKey(
    connectorScheduleDedupeKey(connection.id),
    "Connector schedule updated",
  );
  const next =
    connection.status === "connected" && connection.syncEnabled && connection.scheduleCron
      ? nextFactRun(
          { cron: connection.scheduleCron, timezone: connection.scheduleTimezone },
          after,
        )
      : null;
  await setConnectionNextSync(connection.id, next);
  if (next) await enqueueConnectorSchedule({ connectionId: connection.id, occurrence: next });
  return next;
}

/** Cancel every queued job for a connection (disconnect). */
export async function cancelConnectorJobs(connectionId: string): Promise<void> {
  await cancelQueuedJobByDedupeKey(connectorScheduleDedupeKey(connectionId), "Connector disconnected");
  await cancelQueuedJobByDedupeKey(connectorSyncDedupeKey(connectionId), "Connector disconnected");
}

export async function listConnectorSyncRuns(
  connectionId: string,
  limit = 10,
): Promise<ConnectorSyncRun[]> {
  const rows = await sql<{
    id: string;
    connection_id: string;
    connector_key: string;
    trigger: string;
    status: string;
    attempt: number;
    range_start: string | Date | null;
    range_end: string | Date | null;
    facts_written: number;
    error_code: string;
    error: string;
    started_at: string | Date;
    finished_at: string | Date | null;
  }>(
    `select * from connector_sync_runs where connection_id = $1
     order by started_at desc limit $2`,
    [connectionId, Math.min(50, Math.max(1, limit))],
  );
  return rows.map((row) => ({
    id: row.id,
    connectionId: row.connection_id,
    connectorKey: row.connector_key,
    trigger: (row.trigger as SyncTrigger) ?? "manual",
    status: row.status as ConnectorSyncRun["status"],
    attempt: Number(row.attempt),
    rangeStart: isoDate(row.range_start),
    rangeEnd: isoDate(row.range_end),
    factsWritten: Number(row.facts_written),
    errorCode: isConnectorErrorCode(row.error_code) ? row.error_code : null,
    error: row.error,
    startedAt: new Date(row.started_at).toISOString(),
    finishedAt: row.finished_at ? new Date(row.finished_at).toISOString() : null,
  }));
}

/** Is a run in progress for this connection? */
export async function isConnectorSyncing(connectionId: string): Promise<boolean> {
  const rows = await sql<{ n: number }>(
    `select count(*)::int as n from connector_sync_runs
     where connection_id = $1 and status = 'running'`,
    [connectionId],
  );
  return (rows[0]?.n ?? 0) > 0;
}
