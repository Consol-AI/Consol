import {
  getOrganizationConnection,
  upsertOrganizationConnection,
} from "@/lib/integrations/connections";
import { decryptSecret } from "@/lib/integrations/crypto";
import {
  getSearchConsoleOAuthConfig,
  refreshSearchConsoleToken,
  SEARCH_CONSOLE_PROVIDER,
  tokenExpiresAt,
} from "@/lib/integrations/search-console/oauth";

const REFRESH_BUFFER_MS = 60_000;

function needsRefresh(expiresAt: string | null): boolean {
  if (!expiresAt) return false;
  const ms = Date.parse(expiresAt);
  if (!Number.isFinite(ms)) return false;
  return ms <= Date.now() + REFRESH_BUFFER_MS;
}

/**
 * Returns a usable Search Console access token for the workspace, refreshing
 * via the stored Google refresh token when the access token is near expiry.
 */
export async function getSearchConsoleAccessToken(
  organizationId: string,
): Promise<string | null> {
  const row = await getOrganizationConnection(
    organizationId,
    SEARCH_CONSOLE_PROVIDER,
  );
  if (!row || row.status !== "connected" || !row.access_token_enc) {
    return null;
  }

  let accessToken: string;
  try {
    accessToken = decryptSecret(row.access_token_enc);
  } catch {
    return null;
  }

  if (!needsRefresh(row.expires_at) || !row.refresh_token_enc) {
    return accessToken;
  }

  let refreshToken: string;
  try {
    refreshToken = decryptSecret(row.refresh_token_enc);
  } catch {
    return accessToken;
  }

  try {
    const { clientId, clientSecret } = getSearchConsoleOAuthConfig();
    const refreshed = await refreshSearchConsoleToken({
      clientId,
      clientSecret,
      refreshToken,
    });
    await upsertOrganizationConnection({
      organizationId,
      provider: SEARCH_CONSOLE_PROVIDER,
      accountId: row.account_id,
      accountLogin: row.account_login,
      accountAvatarUrl: row.account_avatar_url,
      scope: refreshed.scope ?? row.scope,
      accessToken: refreshed.access_token,
      tokenType: refreshed.token_type ?? row.token_type,
      // Google often omits refresh_token on refresh; keep the existing one.
      refreshToken: refreshed.refresh_token ?? refreshToken,
      expiresAt: tokenExpiresAt(refreshed.expires_in),
      createdBy: row.created_by,
    });
    return refreshed.access_token;
  } catch (error) {
    console.warn(
      "Search Console token refresh failed; using existing access token",
      error instanceof Error ? error.message : error,
    );
    return accessToken;
  }
}
