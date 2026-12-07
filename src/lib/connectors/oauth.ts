/**
 * Generic OAuth 2.0 authorization-code helpers for connector adapters.
 * Used by /api/connectors/[key]/oauth/{start,callback}.
 */
import {
  ConnectorError,
  connectorErrorFromResponse,
  toConnectorError,
} from "@/lib/connectors/errors";
import { requestedScopes } from "@/lib/connectors/scopes";
import type {
  ConnectorAccessMode,
  ConnectorAdapter,
  FetchLike,
  OAuth2AuthSpec,
  OAuthTokenResponse,
} from "@/lib/connectors/types";

const TOKEN_TIMEOUT_MS = 10_000;

export type OAuthClient = { clientId: string; clientSecret: string };

export function oauthSpec(adapter: ConnectorAdapter): OAuth2AuthSpec | null {
  return adapter.auth.kind === "oauth2" ? adapter.auth : null;
}

export function oauthClientFor(
  auth: OAuth2AuthSpec,
  env: Record<string, string | undefined> = process.env,
): OAuthClient | null {
  const clientId = env[auth.clientEnv.id]?.trim() ?? "";
  const clientSecret = env[auth.clientEnv.secret]?.trim() ?? "";
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

/**
 * `/api/connectors/<key>/oauth/callback`, unless `<KEY>_OAUTH_REDIRECT_URI`
 * is set (e.g. SEARCH_CONSOLE_OAUTH_REDIRECT_URI). Same URL the dedicated
 * routes use, so moving a provider onto the generic route needs no change at
 * the provider.
 */
export function connectorRedirectUri(
  key: string,
  origin: string,
  env: Record<string, string | undefined> = process.env,
): string {
  const envName = `${key.toUpperCase().replace(/-/g, "_")}_OAUTH_REDIRECT_URI`;
  const configured = env[envName]?.trim();
  if (configured) return configured;
  return `${origin.replace(/\/$/, "")}/api/connectors/${key}/oauth/callback`;
}

/** Authorize URL requesting only read scopes unless mode is readwrite. */
export function buildConnectorAuthorizeUrl(input: {
  auth: OAuth2AuthSpec;
  clientId: string;
  redirectUri: string;
  state: string;
  mode: ConnectorAccessMode;
}): string {
  const url = new URL(input.auth.authorizeUrl);
  for (const [name, value] of Object.entries(input.auth.authorizeParams ?? {})) {
    url.searchParams.set(name, value);
  }
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", requestedScopes(input.auth, input.mode).join(" "));
  url.searchParams.set("state", input.state);
  // Never inherit scopes granted elsewhere: the connection gets exactly what
  // it asked for. Adapters can't override this through authorizeParams.
  url.searchParams.delete("include_granted_scopes");
  return url.toString();
}

async function tokenRequest(
  auth: OAuth2AuthSpec,
  body: URLSearchParams,
  fetchImpl: FetchLike,
  label: string,
): Promise<OAuthTokenResponse> {
  let response: Response;
  try {
    response = await fetchImpl(auth.tokenUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
  } catch (error) {
    throw toConnectorError(error);
  }
  const json = (await response.json().catch(() => null)) as
    | (OAuthTokenResponse & { error?: string })
    | null;
  if (!response.ok || !json?.access_token) {
    // invalid_grant / invalid_client: the grant is gone → reconnect.
    if (
      response.status === 400 ||
      json?.error === "invalid_grant" ||
      json?.error === "invalid_client"
    ) {
      throw new ConnectorError("auth", {
        detail: `${label} failed (${response.status} ${json?.error ?? ""})`,
      });
    }
    if (!response.ok) throw connectorErrorFromResponse(response, label);
    throw new ConnectorError("auth", { detail: `${label} returned no access_token` });
  }
  return json;
}

export function exchangeConnectorCode(input: {
  auth: OAuth2AuthSpec;
  client: OAuthClient;
  code: string;
  redirectUri: string;
  fetchImpl?: FetchLike;
}): Promise<OAuthTokenResponse> {
  return tokenRequest(
    input.auth,
    new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      client_id: input.client.clientId,
      client_secret: input.client.clientSecret,
      redirect_uri: input.redirectUri,
    }),
    input.fetchImpl ?? fetch,
    "Token exchange",
  );
}

export function refreshConnectorToken(input: {
  auth: OAuth2AuthSpec;
  client: OAuthClient;
  refreshToken: string;
  fetchImpl?: FetchLike;
}): Promise<OAuthTokenResponse> {
  return tokenRequest(
    input.auth,
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.client.clientId,
      client_secret: input.client.clientSecret,
    }),
    input.fetchImpl ?? fetch,
    "Token refresh",
  );
}

/** Best-effort RFC 7009 revoke. Never throws. */
export async function revokeConnectorToken(input: {
  auth: OAuth2AuthSpec;
  token: string;
  fetchImpl?: FetchLike;
}): Promise<void> {
  if (!input.auth.revokeUrl || !input.token) return;
  try {
    await (input.fetchImpl ?? fetch)(input.auth.revokeUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: input.token }),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
  } catch {
    // The local credentials are deleted regardless.
  }
}

export function tokenExpiresAt(
  expiresInSeconds: number | undefined,
  now = Date.now(),
): Date | null {
  if (!expiresInSeconds || !Number.isFinite(expiresInSeconds)) return null;
  // Refresh a minute early so adapters rarely hit a 401 mid-request.
  return new Date(now + Math.max(0, expiresInSeconds * 1000 - 60_000));
}
