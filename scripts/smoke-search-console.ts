/**
 * Smoke-test Search Console OAuth helpers + org connection storage.
 * Run: npx tsx scripts/smoke-search-console.ts
 */
process.env.CONNECTOR_TOKEN_SECRET = "smoke-test-secret";
process.env.GOOGLE_CLIENT_ID = "smoke-client-id";
process.env.GOOGLE_CLIENT_SECRET = "smoke-client-secret";
delete process.env.DATABASE_URL;

import { createId } from "../src/lib/id";
import { sql } from "../src/lib/db";
import {
  getOrganizationAccessToken,
  getPublicOrganizationConnection,
  upsertOrganizationConnection,
} from "../src/lib/integrations/connections";
import {
  createOauthState,
  parseOauthState,
} from "../src/lib/integrations/oauth-state";
import {
  buildSearchConsoleAuthorizeUrl,
  defaultSearchConsoleRedirectUri,
  SEARCH_CONSOLE_OAUTH_SCOPES,
  SEARCH_CONSOLE_PROVIDER,
  searchConsoleOAuthConfigured,
  tokenExpiresAt,
} from "../src/lib/integrations/search-console/oauth";

async function main() {
  if (!searchConsoleOAuthConfigured()) {
    throw new Error("expected searchConsoleOAuthConfigured() true");
  }
  console.log("ok: oauth configured");

  const state = createOauthState({
    orgId: "org_smoke",
    userSub: "user:smoke",
    returnTo: "/app/connectors/search-console",
  });
  const parsed = parseOauthState(state);
  if (parsed.orgId !== "org_smoke" || parsed.userSub !== "user:smoke") {
    throw new Error(`bad oauth state: ${JSON.stringify(parsed)}`);
  }
  console.log("ok: oauth state round-trip");

  const authorize = buildSearchConsoleAuthorizeUrl({
    clientId: "smoke-client-id",
    redirectUri: defaultSearchConsoleRedirectUri("http://127.0.0.1:43123"),
    state,
  });
  if (!authorize.includes("webmasters.readonly")) {
    throw new Error(`authorize URL missing scope: ${authorize}`);
  }
  if (!authorize.includes("access_type=offline")) {
    throw new Error(`authorize URL missing offline access: ${authorize}`);
  }
  console.log("ok: authorize url", SEARCH_CONSOLE_OAUTH_SCOPES);

  const orgId = createId("org");
  const slug = `smoke-gsc-${orgId.slice(-8)}`;
  await sql(
    `insert into organizations (id, name, slug, created_by) values ($1, $2, $3, $4)`,
    [orgId, "Smoke GSC Org", slug, "smoke"],
  );

  await upsertOrganizationConnection({
    organizationId: orgId,
    provider: SEARCH_CONSOLE_PROVIDER,
    accountId: "sub-smoke",
    accountLogin: "smoke@example.com",
    accountAvatarUrl: "",
    scope: SEARCH_CONSOLE_OAUTH_SCOPES,
    accessToken: "ya29.smoke",
    refreshToken: "1//smoke-refresh",
    expiresAt: tokenExpiresAt(3600),
    createdBy: "smoke",
  });

  const connection = await getPublicOrganizationConnection(
    orgId,
    SEARCH_CONSOLE_PROVIDER,
  );
  if (!connection || connection.account_login !== "smoke@example.com") {
    throw new Error(`Unexpected connection: ${JSON.stringify(connection)}`);
  }
  if ("access_token_enc" in connection) {
    throw new Error("Public connection leaked encrypted token field");
  }
  const token = await getOrganizationAccessToken(
    orgId,
    SEARCH_CONSOLE_PROVIDER,
  );
  if (token !== "ya29.smoke") {
    throw new Error(`Unexpected decrypted token: ${token}`);
  }
  console.log("ok: org Search Console connection", connection.account_login);
  console.log("smoke-search-console: all good");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
