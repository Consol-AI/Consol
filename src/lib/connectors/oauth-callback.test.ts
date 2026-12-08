/**
 * Shared OAuth callback: routing by signed state, before any sign-in or
 * provider call.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { handleConnectorOAuthCallback } from "@/lib/connectors/oauth-callback";
import { createOauthState } from "@/lib/integrations/oauth-state";

const BASE = "http://127.0.0.1:43123/api/connectors/oauth/callback";

function location(response: Response): URL {
  return new URL(response.headers.get("location") ?? "");
}

describe("shared connector OAuth callback", () => {
  it("sends a callback without state back to the catalog", async () => {
    const res = await handleConnectorOAuthCallback(new Request(`${BASE}?code=abc`));
    assert.equal(location(res).pathname, "/app/connectors");
    assert.equal(location(res).searchParams.get("error"), "invalid_state");
  });

  it("rejects a forged state", async () => {
    const forged = `${Buffer.from(JSON.stringify({ provider: "google-analytics" })).toString("base64url")}.bad`;
    const res = await handleConnectorOAuthCallback(
      new Request(`${BASE}?code=abc&state=${encodeURIComponent(forged)}`),
    );
    assert.equal(location(res).searchParams.get("error"), "invalid_state");
  });

  it("routes by the signed state's connector", async () => {
    const state = createOauthState({ orgId: "org_1", userSub: "u_1", provider: "google-analytics", mode: "read" });
    const res = await handleConnectorOAuthCallback(
      new Request(`${BASE}?error=access_denied&state=${encodeURIComponent(state)}`),
    );
    assert.equal(location(res).pathname, "/app/connectors/google-analytics");
    assert.equal(location(res).searchParams.get("error"), "access_denied");
  });

  it("rejects a state for a connector that doesn't exist", async () => {
    const state = createOauthState({ orgId: "org_1", userSub: "u_1", provider: "nope" });
    const res = await handleConnectorOAuthCallback(
      new Request(`${BASE}?code=abc&state=${encodeURIComponent(state)}`),
    );
    assert.equal(location(res).searchParams.get("error"), "unknown_connector");
  });
});
