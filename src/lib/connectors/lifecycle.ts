/**
 * Framework-owned lifecycle: connect (API key or OAuth callback), test,
 * sync now, schedule, write opt-in, disconnect. Server actions and routes
 * call these; adapters only implement test/sync/disconnect/health.
 */
import {
  getConnectorConnection,
  setConnectionAccessMode,
  setConnectionConfig,
  setConnectionSchedule,
  type ConnectorConnection,
} from "@/lib/connectors/connections";
import {
  deleteConnectorCredentials,
  saveConnectorCredentials,
} from "@/lib/connectors/credentials";
import {
  ConnectorError,
  safeMessageFor,
  toConnectorError,
  type ConnectorErrorCode,
} from "@/lib/connectors/errors";
import { redact } from "@/lib/connectors/redact";
import { getConnector } from "@/lib/connectors/registry";
import { hasWriteScopes } from "@/lib/connectors/scopes";
import {
  buildConnectorContext,
  cancelConnectorJobs,
  queueConnectorSync,
  scheduleConnectorSync,
} from "@/lib/connectors/sync";
import type {
  ConnectorAccessMode,
  ConnectorAccount,
  ConnectorAdapter,
  ConnectorSettingField,
  ConnectorTestResult,
  FetchLike,
  OAuthTokenResponse,
} from "@/lib/connectors/types";
import { normalizeFactSchedule } from "@/lib/facts/schedule";
import { tokenExpiresAt } from "@/lib/connectors/oauth";

function requireAdapter(key: string): ConnectorAdapter {
  const adapter = getConnector(key);
  if (!adapter) throw new ConnectorError("config", { safeMessage: "Unknown connector" });
  return adapter;
}

/** Turn on the adapter's default schedule and queue the first sync. */
async function activate(connection: ConnectorConnection, adapter: ConnectorAdapter) {
  const cron = connection.scheduleCron ?? adapter.defaults.scheduleCron;
  const timezone =
    connection.scheduleCron ? connection.scheduleTimezone : (adapter.defaults.scheduleTimezone ?? "UTC");
  await setConnectionSchedule(connection.id, {
    cron,
    timezone,
    enabled: connection.syncEnabled,
    nextSyncAt: null,
  });
  await scheduleConnectorSync({
    id: connection.id,
    status: "connected",
    syncEnabled: connection.syncEnabled,
    scheduleCron: cron,
    scheduleTimezone: timezone,
  });
  await queueConnectorSync({ connectionId: connection.id, trigger: "connect" });
}

/**
 * Connect with an API key. `adapter.test()` runs first; nothing is stored
 * unless it passes. The key is never echoed back.
 */
export async function connectApiKey(input: {
  organizationId: string;
  key: string;
  secret: string;
  actorSub: string;
  fetchImpl?: FetchLike;
}): Promise<{ ok: true; account: string } | { ok: false; error: string }> {
  const adapter = getConnector(input.key);
  if (!adapter || adapter.auth.kind !== "api_key") {
    return { ok: false, error: "This connector doesn't use an API key." };
  }
  const secret = input.secret.trim();
  if (!secret) return { ok: false, error: `Enter the ${adapter.auth.label}.` };

  const draft: ConnectorConnection = {
    id: "pending",
    organizationId: input.organizationId,
    connectorKey: adapter.key,
    status: "connected",
    authKind: "api_key",
    accessMode: "read",
    writeEnabledBy: null,
    writeEnabledAt: null,
    accountId: "",
    accountLabel: "",
    scope: "",
    config: {},
    scheduleCron: null,
    scheduleTimezone: "UTC",
    syncEnabled: true,
    nextSyncAt: null,
    lastSyncAt: null,
    lastSuccessAt: null,
    dataThrough: null,
    lastErrorCode: null,
    lastError: "",
    consecutiveFailures: 0,
    createdBy: input.actorSub,
    createdAt: new Date().toISOString(),
  };
  const result = await runTest(adapter, draft, {
    fetchImpl: input.fetchImpl,
    accessToken: secret,
    secrets: [secret],
  });
  if (!result.ok) return { ok: false, error: result.error.message };

  const account: ConnectorAccount = result.account ?? {
    id: adapter.key,
    label: `${adapter.name} (${adapter.auth.label} …${secret.slice(-4)})`,
  };
  const saved = await saveConnectorCredentials({
    adapter,
    organizationId: input.organizationId,
    actorSub: input.actorSub,
    account,
    secret,
    accessMode: "read",
  });
  await activate(saved, adapter);
  return { ok: true, account: account.label };
}

/** Called by the generic OAuth callback after the code exchange. */
export async function completeOAuthConnect(input: {
  adapter: ConnectorAdapter;
  organizationId: string;
  actorSub: string;
  token: OAuthTokenResponse;
  scope: string;
  account: ConnectorAccount;
  accessMode: ConnectorAccessMode;
}): Promise<ConnectorConnection> {
  const saved = await saveConnectorCredentials({
    adapter: input.adapter,
    organizationId: input.organizationId,
    actorSub: input.actorSub,
    account: input.account,
    secret: input.token.access_token,
    refreshToken: input.token.refresh_token,
    expiresAt: tokenExpiresAt(input.token.expires_in),
    tokenType: input.token.token_type,
    scope: input.scope,
    accessMode: input.accessMode,
  });
  const connection = await reconcileConfig(saved, input.adapter, input.token.access_token);
  await activate(connection, input.adapter);
  return connection;
}

/**
 * Reconnecting keeps the saved config, but the new grant may be for another
 * account. Let the adapter drop settings the new credentials can't use.
 */
async function reconcileConfig(
  connection: ConnectorConnection,
  adapter: ConnectorAdapter,
  accessToken: string,
): Promise<ConnectorConnection> {
  if (!adapter.settings?.reconcile || !Object.keys(connection.config).length) return connection;
  try {
    const ctx = buildConnectorContext({
      connection,
      adapter,
      signal: AbortSignal.timeout(20_000),
      accessToken,
    });
    const next = await adapter.settings.reconcile(ctx);
    if (!next) return connection;
    await setConnectionConfig(connection.id, next);
    return { ...connection, config: next };
  } catch (raw) {
    // Best-effort: the first sync reports the problem with a clear message.
    const error = toConnectorError(raw);
    if (error.detail) {
      console.warn(`[connectors] ${adapter.key} reconcile failed: ${redact(error.detail, [accessToken])}`);
    }
    return connection;
  }
}

async function runTest(
  adapter: ConnectorAdapter,
  connection: ConnectorConnection,
  options: { fetchImpl?: FetchLike; accessToken?: string; secrets?: string[] },
): Promise<ConnectorTestResult> {
  const secrets = new Set(options.secrets ?? []);
  try {
    const ctx = buildConnectorContext({
      connection,
      adapter,
      signal: AbortSignal.timeout(20_000),
      fetchImpl: options.fetchImpl,
      accessToken: options.accessToken,
      onSecret: (s) => secrets.add(s),
    });
    const result = await adapter.test(ctx);
    if (result.ok) return result;
    // Adapters may only return fixed messages, but redact defensively.
    return {
      ok: false,
      error: {
        code: result.error.code,
        message: redact(result.error.message || safeMessageFor(result.error.code), [...secrets]),
      },
    };
  } catch (raw) {
    const error = toConnectorError(raw);
    return { ok: false, error: { code: error.code, message: error.safeMessage } };
  }
}

/** Live credential check for a saved connection. */
export async function testConnector(
  organizationId: string,
  key: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<ConnectorTestResult> {
  const adapter = requireAdapter(key);
  const connection = await getConnectorConnection(organizationId, key);
  if (!connection || connection.status !== "connected") {
    return { ok: false, error: { code: "auth", message: "Not connected" } };
  }
  return runTest(adapter, connection, options);
}

/** Queue "Sync now". Returns immediately. */
export async function syncConnectorNow(
  organizationId: string,
  key: string,
): Promise<{ ok: true; queued: boolean } | { ok: false; error: string }> {
  requireAdapter(key);
  const connection = await getConnectorConnection(organizationId, key);
  if (!connection || connection.status !== "connected") {
    return { ok: false, error: "Connect this source first." };
  }
  const job = await queueConnectorSync({ connectionId: connection.id, trigger: "manual" });
  return { ok: true, queued: Boolean(job) };
}

export async function updateConnectorSchedule(input: {
  organizationId: string;
  key: string;
  cron: string;
  timezone: string;
  enabled: boolean;
}): Promise<{ ok: true; nextSyncAt: Date | null } | { ok: false; error: string }> {
  requireAdapter(input.key);
  const connection = await getConnectorConnection(input.organizationId, input.key);
  if (!connection) return { ok: false, error: "Connect this source first." };
  const schedule = normalizeFactSchedule(input.cron, input.timezone);
  if (!schedule.ok) return { ok: false, error: schedule.error };
  const cron = schedule.schedule.cron || null;
  await setConnectionSchedule(connection.id, {
    cron,
    timezone: schedule.schedule.timezone,
    enabled: input.enabled && Boolean(cron),
    nextSyncAt: null,
  });
  const nextSyncAt = await scheduleConnectorSync({
    id: connection.id,
    status: connection.status,
    syncEnabled: input.enabled && Boolean(cron),
    scheduleCron: cron,
    scheduleTimezone: schedule.schedule.timezone,
  });
  return { ok: true, nextSyncAt };
}

/**
 * The adapter's settings form for a connected source. Provider failures come
 * back as fixed wording, never provider text.
 */
export async function getConnectorSettings(
  organizationId: string,
  key: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<
  | { ok: true; fields: ConnectorSettingField[] }
  | { ok: false; code: ConnectorErrorCode; error: string }
  | null
> {
  const adapter = requireAdapter(key);
  if (!adapter.settings) return null;
  const connection = await getConnectorConnection(organizationId, key);
  if (!connection || connection.status !== "connected") return null;
  try {
    const ctx = buildConnectorContext({
      connection,
      adapter,
      signal: AbortSignal.timeout(20_000),
      fetchImpl: options.fetchImpl,
    });
    return { ok: true, fields: await adapter.settings.describe(ctx) };
  } catch (raw) {
    const error = toConnectorError(raw);
    return { ok: false, code: error.code, error: error.safeMessage };
  }
}

/**
 * Save per-connection settings after the adapter validates them. Old
 * connections without a schedule get the adapter's default one; a sync is
 * then queued so the new settings take effect straight away.
 */
export async function updateConnectorConfig(input: {
  organizationId: string;
  key: string;
  input: Record<string, string>;
  fetchImpl?: FetchLike;
}): Promise<{ ok: true } | { ok: false; code: ConnectorErrorCode; error: string }> {
  const adapter = requireAdapter(input.key);
  if (!adapter.settings) {
    return { ok: false, code: "config", error: "This connector has no settings." };
  }
  const connection = await getConnectorConnection(input.organizationId, input.key);
  if (!connection || connection.status !== "connected") {
    return { ok: false, code: "auth", error: "Connect this source first." };
  }
  let config: Record<string, unknown>;
  try {
    const ctx = buildConnectorContext({
      connection,
      adapter,
      signal: AbortSignal.timeout(20_000),
      fetchImpl: input.fetchImpl,
    });
    config = await adapter.settings.validate(ctx, input.input);
  } catch (raw) {
    const error = toConnectorError(raw);
    return { ok: false, code: error.code, error: error.safeMessage };
  }
  const next = { ...connection, config: { ...connection.config, ...config } };
  await setConnectionConfig(connection.id, next.config);
  if (!connection.scheduleCron) {
    await activate(next, adapter);
  } else {
    await queueConnectorSync({ connectionId: connection.id, trigger: "manual" });
  }
  return { ok: true };
}

export function connectorSupportsWrite(adapter: ConnectorAdapter): boolean {
  return adapter.auth.kind === "oauth2"
    ? hasWriteScopes(adapter.auth)
    : Boolean(adapter.auth.supportsWrite);
}

/**
 * Change access mode. Turning writes on requires `confirmed` (the UI's
 * explicit confirmation step). For OAuth connectors the new scopes only
 * take effect after re-running OAuth with `reauthorize` = true; API-key
 * connectors switch immediately. Turning writes off is always immediate
 * locally; OAuth connectors should reconnect with read scopes only.
 */
export async function setConnectorAccessMode(input: {
  organizationId: string;
  key: string;
  mode: ConnectorAccessMode;
  actorSub: string;
  confirmed?: boolean;
}): Promise<{ ok: true; reauthorize: boolean } | { ok: false; error: string }> {
  const adapter = requireAdapter(input.key);
  const connection = await getConnectorConnection(input.organizationId, input.key);
  if (!connection) return { ok: false, error: "Connect this source first." };
  if (input.mode === "readwrite") {
    if (!connectorSupportsWrite(adapter)) {
      return { ok: false, error: `${adapter.name} has no write access to enable.` };
    }
    if (!input.confirmed) {
      return { ok: false, error: "Confirm that you want to grant write access." };
    }
    if (adapter.auth.kind === "oauth2") return { ok: true, reauthorize: true };
    await setConnectionAccessMode(connection.id, "readwrite", input.actorSub);
    return { ok: true, reauthorize: false };
  }
  await setConnectionAccessMode(connection.id, "read", null);
  return { ok: true, reauthorize: adapter.auth.kind === "oauth2" };
}

/**
 * Disconnect: provider hook + token revoke (best-effort), cancel queued
 * syncs, delete credentials. Facts are kept, still labelled with their
 * connector, source and period (connection_id becomes null).
 */
export async function disconnectConnector(
  organizationId: string,
  key: string,
  options: { fetchImpl?: FetchLike } = {},
): Promise<boolean> {
  const adapter = requireAdapter(key);
  const connection = await getConnectorConnection(organizationId, key);
  if (!connection) return false;
  if (adapter.disconnect) {
    try {
      await adapter.disconnect(
        buildConnectorContext({
          connection,
          adapter,
          signal: AbortSignal.timeout(10_000),
          fetchImpl: options.fetchImpl,
        }),
      );
    } catch {
      // Best-effort: local credentials are removed regardless.
    }
  }
  await cancelConnectorJobs(connection.id);
  await deleteConnectorCredentials(connection, adapter, options);
  return true;
}
