/**
 * Connector health: connected | stale | error (or not_connected), derived
 * from stored sync state. `deriveHealth` is pure; staleness is measured from
 * the last *successful sync*, not from `data_through` (provider lag such as
 * Search Console's 2–3 days is reported, never counted as stale).
 */
import {
  listConnectorConnections,
  type ConnectorConnection,
} from "@/lib/connectors/connections";
import { listConnectors } from "@/lib/connectors/registry";
import { isConnectorSyncing } from "@/lib/connectors/sync";
import type {
  ConnectorAdapter,
  ConnectorHealth,
} from "@/lib/connectors/types";

/** This many failed syncs in a row turns a connector `error`. */
export const ERROR_AFTER_CONSECUTIVE_FAILURES = 3;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "3 days", "5 hours", "12 minutes", "less than a minute". */
export function formatAge(ms: number): string {
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (ms < MINUTE) return "less than a minute";
  if (ms < HOUR) return plural(Math.floor(ms / MINUTE), "minute");
  if (ms < DAY) return plural(Math.floor(ms / HOUR), "hour");
  return plural(Math.floor(ms / DAY), "day");
}

export function deriveHealth(
  connection: ConnectorConnection | null,
  adapter: Pick<ConnectorAdapter, "key" | "name" | "auth" | "defaults">,
  now: Date,
  options: { syncing?: boolean } = {},
): ConnectorHealth {
  const base: ConnectorHealth = {
    key: adapter.key,
    name: adapter.name,
    state: "not_connected",
    syncing: Boolean(options.syncing),
    authKind: adapter.auth.kind,
    accessMode: "read",
    account: "",
    lastSyncAt: null,
    lastSuccessAt: null,
    dataThrough: null,
    ageText: null,
    nextSyncAt: null,
    scheduleCron: null,
    consecutiveFailures: 0,
    error: null,
  };
  if (!connection || connection.status !== "connected") return base;

  const lastSuccessMs = connection.lastSuccessAt
    ? Date.parse(connection.lastSuccessAt)
    : null;
  const age = lastSuccessMs !== null ? Math.max(0, now.getTime() - lastSuccessMs) : null;
  const error =
    connection.lastErrorCode && connection.lastError
      ? { code: connection.lastErrorCode, message: connection.lastError }
      : null;

  let state: ConnectorHealth["state"];
  if (
    connection.lastErrorCode === "auth" ||
    connection.lastErrorCode === "config" ||
    connection.consecutiveFailures >= ERROR_AFTER_CONSECUTIVE_FAILURES
  ) {
    state = "error";
  } else if (age === null || age > adapter.defaults.staleAfterMs) {
    state = "stale";
  } else {
    state = "connected";
  }

  return {
    ...base,
    state,
    accessMode: connection.accessMode,
    account: connection.accountLabel,
    lastSyncAt: connection.lastSyncAt,
    lastSuccessAt: connection.lastSuccessAt,
    dataThrough: connection.dataThrough,
    ageText: age === null ? null : formatAge(age),
    nextSyncAt: connection.syncEnabled ? connection.nextSyncAt : null,
    scheduleCron: connection.syncEnabled ? connection.scheduleCron : null,
    consecutiveFailures: connection.consecutiveFailures,
    error,
  };
}

/** Health for every registered connector in a workspace. */
export async function getConnectorHealth(
  organizationId: string,
  now = new Date(),
): Promise<ConnectorHealth[]> {
  const adapters = listConnectors();
  if (adapters.length === 0) return [];
  const connections = await listConnectorConnections(organizationId);
  const byKey = new Map(connections.map((c) => [c.connectorKey, c]));
  return Promise.all(
    adapters.map(async (adapter) => {
      const connection = byKey.get(adapter.key) ?? null;
      const syncing = connection ? await isConnectorSyncing(connection.id) : false;
      return deriveHealth(connection, adapter, now, { syncing });
    }),
  );
}

export async function getOneConnectorHealth(
  organizationId: string,
  key: string,
  now = new Date(),
): Promise<ConnectorHealth | null> {
  return (await getConnectorHealth(organizationId, now)).find((h) => h.key === key) ?? null;
}
