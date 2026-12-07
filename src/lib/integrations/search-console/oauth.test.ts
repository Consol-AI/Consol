import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  createOauthState,
  parseOauthState,
} from "@/lib/integrations/oauth-state";
import {
  buildSearchConsoleAuthorizeUrl,
  defaultSearchConsoleRedirectUri,
  exchangeSearchConsoleCode,
  fetchSearchConsoleUser,
  refreshSearchConsoleToken,
  SEARCH_CONSOLE_OAUTH_SCOPES,
  searchConsoleOAuthConfigured,
  tokenExpiresAt,
} from "@/lib/integrations/search-console/oauth";
import type { FetchLike } from "@/lib/google-auth/oidc";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("search console oauth", () => {
  it("reports configured when Google client env is set", () => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
    assert.equal(searchConsoleOAuthConfigured(), false);

    process.env.GOOGLE_CLIENT_ID = "cid";
    process.env.GOOGLE_CLIENT_SECRET = "csecret";
    assert.equal(searchConsoleOAuthConfigured(), true);
  });

  it("builds authorize URL with offline access and webmasters scope", () => {
    const url = new URL(
      buildSearchConsoleAuthorizeUrl({
        clientId: "cid",
        redirectUri: "http://127.0.0.1:43123/api/connectors/search-console/oauth/callback",
        state: "state.sig",
      }),
    );
    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(url.searchParams.get("client_id"), "cid");
    assert.equal(url.searchParams.get("access_type"), "offline");
    assert.equal(url.searchParams.get("prompt"), "consent");
    assert.equal(url.searchParams.get("scope"), SEARCH_CONSOLE_OAUTH_SCOPES);
    assert.ok(
      SEARCH_CONSOLE_OAUTH_SCOPES.includes(
        "https://www.googleapis.com/auth/webmasters.readonly",
      ),
    );
  });

  it("defaults and overrides the redirect URI", () => {
    delete process.env.SEARCH_CONSOLE_OAUTH_REDIRECT_URI;
    assert.equal(
      defaultSearchConsoleRedirectUri("http://127.0.0.1:43123"),
      "http://127.0.0.1:43123/api/connectors/search-console/oauth/callback",
    );
    process.env.SEARCH_CONSOLE_OAUTH_REDIRECT_URI =
      "https://app.example/api/connectors/search-console/oauth/callback";
    assert.equal(
      defaultSearchConsoleRedirectUri("http://ignored"),
      "https://app.example/api/connectors/search-console/oauth/callback",
    );
  });

  it("round-trips connector oauth state", () => {
    process.env.CONNECTOR_TOKEN_SECRET = "test-state-secret";
    const state = createOauthState({
      orgId: "org_1",
      userSub: "google:abc",
      returnTo: "/app/connectors/search-console",
    });
    const parsed = parseOauthState(state);
    assert.equal(parsed.orgId, "org_1");
    assert.equal(parsed.userSub, "google:abc");
    assert.equal(parsed.returnTo, "/app/connectors/search-console");
  });

  it("exchanges an auth code for tokens", async () => {
    const fetchImpl: FetchLike = async (_url, init) => {
      const body = String(init?.body ?? "");
      assert.ok(body.includes("grant_type=authorization_code"));
      assert.ok(body.includes("code=auth-code"));
      return new Response(
        JSON.stringify({
          access_token: "ya29.access",
          refresh_token: "1//refresh",
          expires_in: 3600,
          token_type: "Bearer",
          scope: SEARCH_CONSOLE_OAUTH_SCOPES,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const token = await exchangeSearchConsoleCode({
      clientId: "cid",
      clientSecret: "sec",
      code: "auth-code",
      redirectUri: "http://localhost/callback",
      fetchImpl,
    });
    assert.equal(token.access_token, "ya29.access");
    assert.equal(token.refresh_token, "1//refresh");
  });

  it("refreshes an access token", async () => {
    const fetchImpl: FetchLike = async (_url, init) => {
      const body = String(init?.body ?? "");
      assert.ok(body.includes("grant_type=refresh_token"));
      assert.ok(body.includes("refresh_token=1%2F%2Frefresh"));
      return new Response(
        JSON.stringify({
          access_token: "ya29.new",
          expires_in: 3600,
          token_type: "Bearer",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const token = await refreshSearchConsoleToken({
      clientId: "cid",
      clientSecret: "sec",
      refreshToken: "1//refresh",
      fetchImpl,
    });
    assert.equal(token.access_token, "ya29.new");
  });

  it("loads the connected Google user from the v1 userinfo endpoint", async () => {
    const fetchImpl: FetchLike = async (url) => {
      assert.equal(
        url,
        "https://openidconnect.googleapis.com/v1/userinfo",
      );
      return new Response(
        JSON.stringify({
          sub: "sub-123",
          email: "ops@example.com",
          name: "Ops",
          picture: "https://example.com/a.png",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };
    const user = await fetchSearchConsoleUser("ya29.access", fetchImpl);
    assert.equal(user.email, "ops@example.com");
    assert.equal(user.sub, "sub-123");
  });

  it("falls back to the id_token when userinfo returns 404", async () => {
    const fetchImpl: FetchLike = async () =>
      new Response("Not Found", { status: 404 });
    const payload = Buffer.from(
      JSON.stringify({
        sub: "sub-fallback",
        email: "fallback@example.com",
        name: "Fallback",
      }),
      "utf8",
    ).toString("base64url");
    const idToken = `hdr.${payload}.sig`;
    const user = await fetchSearchConsoleUser(
      "ya29.access",
      fetchImpl,
      idToken,
    );
    assert.equal(user.sub, "sub-fallback");
    assert.equal(user.email, "fallback@example.com");
  });

  it("computes expiry with a refresh skew", () => {
    const before = Date.now();
    const expires = tokenExpiresAt(120);
    assert.ok(expires);
    const delta = expires.getTime() - before;
    assert.ok(delta > 50_000 && delta < 70_000);
    assert.equal(tokenExpiresAt(undefined), null);
  });
});
