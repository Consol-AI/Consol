import {
  GOOGLE_AUTHORIZE_URL,
  GOOGLE_TOKEN_URL,
  type FetchLike,
} from "@/lib/google-auth/oidc";

/** Read-only Search Console + identity for the connected account label. */
export const SEARCH_CONSOLE_OAUTH_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/webmasters.readonly",
].join(" ");

export const SEARCH_CONSOLE_PROVIDER = "search-console";

const TOKEN_TIMEOUT_MS = 10_000;
/** From Google's OpenID Connect discovery `userinfo_endpoint`. */
export const SEARCH_CONSOLE_USERINFO_URL =
  "https://openidconnect.googleapis.com/v1/userinfo";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";

export type SearchConsoleOAuthConfig = {
  clientId: string;
  clientSecret: string;
};

export type SearchConsoleTokenResponse = {
  access_token: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  id_token?: string;
};

export type SearchConsoleUser = {
  sub: string;
  email: string;
  name: string;
  picture: string;
};

/**
 * Reuses the Google sign-in OAuth client (`GOOGLE_CLIENT_ID` /
 * `GOOGLE_CLIENT_SECRET`). Add the Search Console callback URI on that
 * client and enable the Search Console API in Google Cloud.
 */
export function searchConsoleOAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim(),
  );
}

export function getSearchConsoleOAuthConfig(): SearchConsoleOAuthConfig {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) {
    throw new Error(
      "Search Console OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
    );
  }
  return { clientId, clientSecret };
}

export function defaultSearchConsoleRedirectUri(origin: string): string {
  const configured = process.env.SEARCH_CONSOLE_OAUTH_REDIRECT_URI?.trim();
  if (configured) return configured;
  return `${origin.replace(/\/$/, "")}/api/connectors/search-console/oauth/callback`;
}

export function buildSearchConsoleAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  scopes?: string;
}): string {
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", input.scopes ?? SEARCH_CONSOLE_OAUTH_SCOPES);
  url.searchParams.set("state", input.state);
  // Offline access so we can refresh short-lived Google access tokens.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("include_granted_scopes", "true");
  // Force consent so Google returns a refresh_token on reconnect.
  url.searchParams.set("prompt", "consent");
  return url.toString();
}

export async function exchangeSearchConsoleCode(input: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  fetchImpl?: FetchLike;
}): Promise<SearchConsoleTokenResponse> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: input.code,
    client_id: input.clientId,
    client_secret: input.clientSecret,
    redirect_uri: input.redirectUri,
  });
  let response: Response;
  try {
    response = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.name : "network_error";
    throw new Error(`Search Console token exchange failed (${reason})`);
  }
  if (!response.ok) {
    throw new Error(
      `Search Console token exchange failed (${response.status})`,
    );
  }
  const json = (await response.json().catch(() => null)) as
    | (SearchConsoleTokenResponse & {
        error?: string;
        error_description?: string;
      })
    | null;
  if (!json?.access_token) {
    throw new Error(
      json?.error_description ||
        json?.error ||
        "Search Console token exchange returned no access_token",
    );
  }
  return json;
}

export async function refreshSearchConsoleToken(input: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  fetchImpl?: FetchLike;
}): Promise<SearchConsoleTokenResponse> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: input.refreshToken,
    client_id: input.clientId,
    client_secret: input.clientSecret,
  });
  let response: Response;
  try {
    response = await fetchImpl(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.name : "network_error";
    throw new Error(`Search Console token refresh failed (${reason})`);
  }
  if (!response.ok) {
    throw new Error(`Search Console token refresh failed (${response.status})`);
  }
  const json = (await response.json().catch(() => null)) as
    | (SearchConsoleTokenResponse & {
        error?: string;
        error_description?: string;
      })
    | null;
  if (!json?.access_token) {
    throw new Error(
      json?.error_description ||
        json?.error ||
        "Search Console token refresh returned no access_token",
    );
  }
  return json;
}

/**
 * Resolve the connected Google account label. Prefers the OIDC userinfo
 * endpoint; falls back to decoding the id_token payload when present.
 */
export async function fetchSearchConsoleUser(
  accessToken: string,
  fetchImpl: FetchLike = fetch,
  idToken?: string,
): Promise<SearchConsoleUser> {
  let response: Response;
  try {
    response = await fetchImpl(SEARCH_CONSOLE_USERINFO_URL, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
  } catch (error) {
    const fromId = idToken ? userFromIdToken(idToken) : null;
    if (fromId) return fromId;
    const reason = error instanceof Error ? error.name : "network_error";
    throw new Error(`Search Console user lookup failed (${reason})`);
  }
  if (!response.ok) {
    const fromId = idToken ? userFromIdToken(idToken) : null;
    if (fromId) return fromId;
    throw new Error(`Search Console user lookup failed (${response.status})`);
  }
  const json = (await response.json()) as {
    sub?: string;
    email?: string;
    name?: string;
    picture?: string;
  };
  if (!json.sub) {
    const fromId = idToken ? userFromIdToken(idToken) : null;
    if (fromId) return fromId;
    throw new Error("Search Console userinfo missing sub");
  }
  return {
    sub: json.sub,
    email: json.email?.trim() || json.sub,
    name: json.name?.trim() || json.email?.trim() || json.sub,
    picture: json.picture?.trim() || "",
  };
}

/** Best-effort profile from an ID token JWT payload (no signature verify). */
export function userFromIdToken(idToken: string): SearchConsoleUser | null {
  try {
    const parts = idToken.split(".");
    if (parts.length < 2 || !parts[1]) return null;
    const payload = JSON.parse(
      Buffer.from(parts[1], "base64url").toString("utf8"),
    ) as {
      sub?: unknown;
      email?: unknown;
      name?: unknown;
      picture?: unknown;
    };
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    const email =
      typeof payload.email === "string" ? payload.email.trim() : "";
    const name = typeof payload.name === "string" ? payload.name.trim() : "";
    const picture =
      typeof payload.picture === "string" ? payload.picture.trim() : "";
    return {
      sub: payload.sub,
      email: email || payload.sub,
      name: name || email || payload.sub,
      picture,
    };
  } catch {
    return null;
  }
}

export async function revokeSearchConsoleToken(input: {
  accessToken: string;
  fetchImpl?: FetchLike;
}): Promise<void> {
  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(REVOKE_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ token: input.accessToken }),
      signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
    });
    if (!response.ok && response.status !== 400) {
      console.warn(`Search Console token revoke returned ${response.status}`);
    }
  } catch {
    // Best-effort revoke; connection row is still deleted locally.
  }
}

export function tokenExpiresAt(expiresInSeconds?: number): Date | null {
  if (!expiresInSeconds || !Number.isFinite(expiresInSeconds)) return null;
  // Refresh a minute early so callers rarely hit a 401 mid-request.
  const skewMs = 60_000;
  return new Date(Date.now() + Math.max(0, expiresInSeconds * 1000 - skewMs));
}
