import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  connectorKeyForLocalCli,
  localCliDetectionEnabled,
  parseClaudeAuthStatus,
  parseCursorAuthStatus,
} from "@/lib/integrations/local-clis";

describe("localCliDetectionEnabled", () => {
  it("is on in local/dev by default", () => {
    assert.equal(localCliDetectionEnabled({}), true);
    assert.equal(localCliDetectionEnabled({ NODE_ENV: "development" }), true);
  });

  it("is off on hosted / production markers", () => {
    assert.equal(localCliDetectionEnabled({ NODE_ENV: "production" }), false);
    assert.equal(localCliDetectionEnabled({ VERCEL: "1" }), false);
    assert.equal(
      localCliDetectionEnabled({ RAILWAY_ENVIRONMENT: "production" }),
      false,
    );
  });

  it("respects CONSOL_LOCAL_CLIS override", () => {
    assert.equal(
      localCliDetectionEnabled({ NODE_ENV: "production", CONSOL_LOCAL_CLIS: "1" }),
      true,
    );
    assert.equal(
      localCliDetectionEnabled({ NODE_ENV: "development", CONSOL_LOCAL_CLIS: "0" }),
      false,
    );
  });
});

describe("parseClaudeAuthStatus", () => {
  it("reads logged-in JSON", () => {
    const parsed = parseClaudeAuthStatus(
      JSON.stringify({
        loggedIn: true,
        authMethod: "claude.ai",
        email: "dev@example.com",
      }),
      true,
    );
    assert.equal(parsed.authenticated, true);
    assert.equal(parsed.accountLabel, "dev@example.com");
  });

  it("treats authMethod none as unauthenticated", () => {
    const parsed = parseClaudeAuthStatus(
      JSON.stringify({ authMethod: "none" }),
      false,
    );
    assert.equal(parsed.authenticated, false);
  });

  it("falls back to exit status for empty output", () => {
    assert.equal(parseClaudeAuthStatus("", true).authenticated, true);
    assert.equal(parseClaudeAuthStatus("", false).authenticated, false);
  });
});

describe("parseCursorAuthStatus", () => {
  it("reads authenticated JSON", () => {
    const parsed = parseCursorAuthStatus(
      JSON.stringify({
        authenticated: true,
        user: { email: "me@cursor.com" },
      }),
      true,
    );
    assert.equal(parsed.authenticated, true);
    assert.equal(parsed.accountLabel, "me@cursor.com");
  });

  it("detects not signed in text", () => {
    const parsed = parseCursorAuthStatus("Not logged in", false);
    assert.equal(parsed.authenticated, false);
  });
});

describe("connectorKeyForLocalCli", () => {
  it("maps CLIs onto connector catalog keys", () => {
    assert.equal(connectorKeyForLocalCli("claude"), "models");
    assert.equal(connectorKeyForLocalCli("cursor"), "cursor");
    assert.equal(connectorKeyForLocalCli("gh"), "github");
  });
});
