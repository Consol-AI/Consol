import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  connectorKeyForLocalCli,
  localCliDetectionEnabled,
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

describe("connectorKeyForLocalCli", () => {
  it("maps gh to github", () => {
    assert.equal(connectorKeyForLocalCli("gh"), "github");
  });
});
