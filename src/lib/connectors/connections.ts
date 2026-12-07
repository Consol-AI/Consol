/**
 * Connector view of `organization_connections` (migration 024 columns).
 * Encrypted token columns never leave this module and credentials.ts.
 */
import { sql } from "@/lib/db";
import { isConnectorErrorCode, type ConnectorErrorCode } from "@/lib/connectors/errors";
import { normalizeAccessMode } from "@/lib/connectors/scopes";
import type {
  ConnectorAccessMode,
  ConnectorAuthKind,
} from "@/lib/connectors/types";
import { isoDate } from "@/lib/facts/store";

type Row = {
  id: string;
  organization_id: string;
  provider: string;
  status: string;
  account_id: string;
  account_login: string;
  account_avatar_url: string;
  scope: string;
  access_token_enc: string;
  token_type: string;
  refresh_token_enc: string;
  expires_at: string | Date | null;
  created_by: string;
  created_at: string | Date;
  updated_at: string | Date;
  auth_kind: string;
  access_mode: string;
  write_enabled_by: string | null;
  write_enabled_at: string | Date | null;
  config: unknown;
  schedule_cron: string | null;
  schedule_timezone: string;
  sync_enabled: boolean;
  next_sync_at: string | Date | null;
  last_sync_at: string | Date | null;
  last_success_at: string | Date | null;
  data_through: string | Date | null;
  last_error_code: string;
  last_error: string;
  consecutive_failures: number;
};

/** Public connection state: no secrets. Safe for pages, actions, prompts. */
export type ConnectorConnection = {
  id: string;
  organizationId: string;
  connectorKey: string;
  status: string;
  authKind: ConnectorAuthKind;
  accessMode: ConnectorAccessMode;
  writeEnabledBy: string | null;
  writeEnabledAt: string | null;
  accountId: string;
  accountLabel: string;
  scope: string;
  config: Record<string, unknown>;
  scheduleCron: string | null;
  scheduleTimezone: string;
  syncEnabled: boolean;
  nextSyncAt: string | null;
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  dataThrough: string | null;
  lastErrorCode: ConnectorErrorCode | null;
  lastError: string;
  consecutiveFailures: number;
  createdBy: string;
  createdAt: string;
};

/** Internal: includes encrypted secrets. Never return from actions/pages. */
export type ConnectorConnectionSecrets = {
  accessTokenEnc: string;
  refreshTokenEnc: string;
  tokenType: string;
  expiresAt: string | null;
};

function iso(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return new Date(value).toISOString();
}

function record(raw: unknown): Record<string, unknown> {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return {};
    }
  }
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function toConnection(row: Row): ConnectorConnection {
  return {
    id: row.id,
    organizationId: row.organization_id,
    connectorKey: row.provider,
    status: row.status,
    authKind: row.auth_kind === "api_key" ? "api_key" : "oauth2",
    accessMode: normalizeAccessMode(row.access_mode),
    writeEnabledBy: row.write_enabled_by,
    writeEnabledAt: iso(row.write_enabled_at),
    accountId: row.account_id,
    accountLabel: row.account_login,
    scope: row.scope,
    config: record(row.config),
    scheduleCron: row.schedule_cron,
    scheduleTimezone: row.schedule_timezone || "UTC",
    syncEnabled: Boolean(row.sync_enabled),
    nextSyncAt: iso(row.next_sync_at),
    lastSyncAt: iso(row.last_sync_at),
    lastSuccessAt: iso(row.last_success_at),
    dataThrough: isoDate(row.data_through),
    lastErrorCode: isConnectorErrorCode(row.last_error_code)
      ? row.last_error_code
      : null,
    lastError: row.last_error ?? "",
    consecutiveFailures: Number(row.consecutive_failures ?? 0),
    createdBy: row.created_by,
    createdAt: iso(row.created_at)!,
  };
}

function toSecrets(row: Row): ConnectorConnectionSecrets {
  return {
    accessTokenEnc: row.access_token_enc,
    refreshTokenEnc: row.refresh_token_enc,
    tokenType: row.token_type,
    expiresAt: iso(row.expires_at),
  };
}

export async function getConnectorConnection(
  organizationId: string,
  connectorKey: string,
): Promise<ConnectorConnection | null> {
  const [row] = await sql<Row>(
    `select * from organization_connections
     where organization_id = $1 and provider = $2 limit 1`,
    [organizationId, connectorKey],
  );
  return row ? toConnection(row) : null;
}

export async function getConnectorConnectionById(
  connectionId: string,
): Promise<ConnectorConnection | null> {
  const [row] = await sql<Row>(
    `select * from organization_connections where id = $1`,
    [connectionId],
  );
  return row ? toConnection(row) : null;
}

/** Internal to the framework (credentials.ts). */
export async function getConnectionSecrets(
  connectionId: string,
): Promise<ConnectorConnectionSecrets | null> {
  const [row] = await sql<Row>(
    `select * from organization_connections where id = $1`,
    [connectionId],
  );
  return row ? toSecrets(row) : null;
}

export async function listConnectorConnections(
  organizationId: string,
): Promise<ConnectorConnection[]> {
  const rows = await sql<Row>(
    `select * from organization_connections where organization_id = $1`,
    [organizationId],
  );
  return rows.map(toConnection);
}

/** Connections due a schedule job (worker reconcile). */
export async function listScheduledConnections(): Promise<ConnectorConnection[]> {
  const rows = await sql<Row>(
    `select * from organization_connections
     where status = 'connected' and sync_enabled = true
       and schedule_cron is not null and next_sync_at is not null`,
  );
  return rows.map(toConnection);
}

export async function setConnectionSchedule(
  connectionId: string,
  input: {
    cron: string | null;
    timezone: string;
    enabled: boolean;
    nextSyncAt: Date | null;
  },
): Promise<void> {
  await sql(
    `update organization_connections set
       schedule_cron = $2, schedule_timezone = $3, sync_enabled = $4,
       next_sync_at = $5::timestamptz, updated_at = now()
     where id = $1`,
    [
      connectionId,
      input.cron,
      input.timezone,
      input.enabled,
      input.nextSyncAt?.toISOString() ?? null,
    ],
  );
}

export async function setConnectionNextSync(
  connectionId: string,
  nextSyncAt: Date | null,
): Promise<void> {
  await sql(
    `update organization_connections set next_sync_at = $2::timestamptz, updated_at = now()
     where id = $1`,
    [connectionId, nextSyncAt?.toISOString() ?? null],
  );
}

export async function setConnectionConfig(
  connectionId: string,
  config: Record<string, unknown>,
): Promise<void> {
  await sql(
    `update organization_connections set config = $2::jsonb, updated_at = now()
     where id = $1`,
    [connectionId, JSON.stringify(config)],
  );
}

export async function setConnectionAccessMode(
  connectionId: string,
  mode: ConnectorAccessMode,
  actorSub: string | null,
): Promise<void> {
  await sql(
    `update organization_connections set
       access_mode = $2,
       write_enabled_by = case when $2 = 'readwrite' then $3 else null end,
       write_enabled_at = case when $2 = 'readwrite' then now() else null end,
       updated_at = now()
     where id = $1`,
    [connectionId, mode, actorSub],
  );
}

export async function recordSyncSuccess(
  connectionId: string,
  input: { at: Date; dataThrough: string | null },
): Promise<void> {
  await sql(
    `update organization_connections set
       last_sync_at = $2::timestamptz,
       last_success_at = $2::timestamptz,
       data_through = coalesce($3::date, data_through),
       last_error_code = '', last_error = '', consecutive_failures = 0,
       updated_at = now()
     where id = $1`,
    [connectionId, input.at.toISOString(), input.dataThrough],
  );
}

export async function recordSyncFailure(
  connectionId: string,
  input: {
    at: Date;
    code: ConnectorErrorCode;
    message: string;
    /** False while a retry is still pending (does not count as a failure). */
    final: boolean;
  },
): Promise<void> {
  await sql(
    `update organization_connections set
       last_sync_at = $2::timestamptz,
       last_error_code = $3,
       last_error = $4,
       consecutive_failures = consecutive_failures + case when $5::boolean then 1 else 0 end,
       updated_at = now()
     where id = $1`,
    [connectionId, input.at.toISOString(), input.code, input.message.slice(0, 500), input.final],
  );
}
