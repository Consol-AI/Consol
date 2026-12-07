/**
 * The one credential path for connectors: save (OAuth or API key), read with
 * automatic refresh, revoke, delete. Secrets are encrypted with the existing
 * `encryptSecret` and never returned in public types.
 */
import { sql } from "@/lib/db";
import {
  getConnectionSecrets,
  getConnectorConnection,
  type ConnectorConnection,
} from "@/lib/connectors/connections";
import { ConnectorError } from "@/lib/connectors/errors";
import {
  oauthClientFor,
  oauthSpec,
  refreshConnectorToken,
  revokeConnectorToken,
  tokenExpiresAt,
} from "@/lib/connectors/oauth";
import type {
  ConnectorAccessMode,
  ConnectorAccount,
  ConnectorAdapter,
  ConnectorAuthKind,
  FetchLike,
} from "@/lib/connectors/types";
import {
  deleteOrganizationConnection,
  upsertOrganizationConnection,
} from "@/lib/integrations/connections";
import { decryptSecret } from "@/lib/integrations/crypto";

const REFRESH_BUFFER_MS = 60_000;

export type SaveCredentialsInput = {
  adapter: ConnectorAdapter;
  organizationId: string;
  actorSub: string;
  account: ConnectorAccount;
  /** OAuth access token or the API key. */
  secret: string;
  refreshToken?: string;
  expiresAt?: Date | null;
  tokenType?: string;
  scope?: string;
  accessMode: ConnectorAccessMode;
};

/** Store (or replace) a connection's credentials. Encrypts at rest. */
export async function saveConnectorCredentials(
  input: SaveCredentialsInput,
): Promise<ConnectorConnection> {
  const authKind: ConnectorAuthKind = input.adapter.auth.kind;
  const saved = await upsertOrganizationConnection({
    organizationId: input.organizationId,
    provider: input.adapter.key,
    accountId: input.account.id,
    accountLogin: input.account.label,
    accountAvatarUrl: input.account.avatarUrl,
    scope: input.scope ?? "",
    accessToken: input.secret,
    tokenType: input.tokenType ?? (authKind === "api_key" ? "api_key" : "bearer"),
    refreshToken: input.refreshToken,
    expiresAt: input.expiresAt ?? null,
    createdBy: input.actorSub,
  });
  await sql(
    `update organization_connections set
       auth_kind = $2,
       access_mode = $3,
       write_enabled_by = case when $3 = 'readwrite' then $4 else null end,
       write_enabled_at = case when $3 = 'readwrite' then now() else null end,
       last_error_code = '', last_error = '', consecutive_failures = 0,
       updated_at = now()
     where id = $1`,
    [saved.id, authKind, input.accessMode, input.actorSub],
  );
  return (await getConnectorConnection(input.organizationId, input.adapter.key))!;
}

function decryptOrAuthError(payload: string, what: string): string {
  try {
    return decryptSecret(payload);
  } catch {
    // Usually a rotated CONNECTOR_TOKEN_SECRET: the only fix is reconnecting.
    throw new ConnectorError("auth", { detail: `Could not decrypt ${what}` });
  }
}

function needsRefresh(expiresAt: string | null, now: number): boolean {
  if (!expiresAt) return false;
  const ms = Date.parse(expiresAt);
  return Number.isFinite(ms) && ms <= now + REFRESH_BUFFER_MS;
}

/**
 * Usable access token (OAuth, refreshed when near expiry) or API key.
 * Refresh failures are `auth` errors — never falls back to an expired token.
 * `onSecret` receives every secret handed out so callers can redact it.
 */
export async function getConnectorAccessToken(
  connection: ConnectorConnection,
  adapter: ConnectorAdapter,
  options: { fetchImpl?: FetchLike; onSecret?: (secret: string) => void } = {},
): Promise<string> {
  const secrets = await getConnectionSecrets(connection.id);
  if (!secrets || connection.status !== "connected" || !secrets.accessTokenEnc) {
    throw new ConnectorError("auth", { detail: "No stored credentials" });
  }
  const accessToken = decryptOrAuthError(secrets.accessTokenEnc, "access token");
  options.onSecret?.(accessToken);

  const auth = oauthSpec(adapter);
  if (!auth || !needsRefresh(secrets.expiresAt, Date.now())) return accessToken;
  if (!secrets.refreshTokenEnc) {
    throw new ConnectorError("auth", { detail: "Access token expired; no refresh token" });
  }
  const refreshToken = decryptOrAuthError(secrets.refreshTokenEnc, "refresh token");
  options.onSecret?.(refreshToken);
  const client = oauthClientFor(auth);
  if (!client) {
    throw new ConnectorError("config", {
      safeMessage: "Connector OAuth is not configured on this server",
      detail: `Missing ${auth.clientEnv.id}/${auth.clientEnv.secret}`,
    });
  }
  const refreshed = await refreshConnectorToken({
    auth,
    client,
    refreshToken,
    fetchImpl: options.fetchImpl,
  });
  options.onSecret?.(refreshed.access_token);
  await upsertOrganizationConnection({
    organizationId: connection.organizationId,
    provider: connection.connectorKey,
    accountId: connection.accountId,
    accountLogin: connection.accountLabel,
    scope: connection.scope,
    accessToken: refreshed.access_token,
    tokenType: refreshed.token_type ?? secrets.tokenType,
    // Many providers omit refresh_token on refresh; keep the existing one.
    refreshToken: refreshed.refresh_token ?? refreshToken,
    expiresAt: tokenExpiresAt(refreshed.expires_in),
    createdBy: connection.createdBy,
  });
  return refreshed.access_token;
}

/** Decrypt both stored secrets (for redaction lists). Never throws. */
export async function knownSecretsFor(connectionId: string): Promise<string[]> {
  const secrets = await getConnectionSecrets(connectionId).catch(() => null);
  if (!secrets) return [];
  const out: string[] = [];
  for (const enc of [secrets.accessTokenEnc, secrets.refreshTokenEnc]) {
    if (!enc) continue;
    try {
      out.push(decryptSecret(enc));
    } catch {
      // ignore
    }
  }
  return out;
}

/** Best-effort provider revoke, then delete the stored credentials. */
export async function deleteConnectorCredentials(
  connection: ConnectorConnection,
  adapter: ConnectorAdapter,
  options: { fetchImpl?: FetchLike } = {},
): Promise<void> {
  const auth = oauthSpec(adapter);
  if (auth?.revokeUrl) {
    const [token] = await knownSecretsFor(connection.id);
    if (token) {
      await revokeConnectorToken({ auth, token, fetchImpl: options.fetchImpl });
    }
  }
  await deleteOrganizationConnection(connection.organizationId, connection.connectorKey);
}
