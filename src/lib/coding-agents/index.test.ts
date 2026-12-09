import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  defaultCodingAgentKey,
  explainDefaultCodingAgent,
} from "@/lib/coding-agents";

const KEYS = [
  "CONSOL_CODING_AGENT",
  "CONSOL_SANDBOX_RUNNER",
  "CONSOL_SANDBOX_DRY_RUN",
  "AI_GATEWAY_API_KEY",
  "VERCEL_TOKEN",
  "VERCEL_OIDC_TOKEN",
] as const;

describe("explainDefaultCodingAgent", () => {
  const saved: Partial<Record<(typeof KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  function check(expectedKey: string, reason: RegExp) {
    const choice = explainDefaultCodingAgent();
    assert.equal(choice.key, expectedKey);
    assert.match(choice.reason, reason);
    assert.equal(defaultCodingAgentKey(), choice.key);
  }

  it("honours CONSOL_CODING_AGENT=consol", () => {
    process.env.CONSOL_CODING_AGENT = "consol";
    check("consol", /CONSOL_CODING_AGENT/);
  });

  it("ignores an unknown CONSOL_CODING_AGENT and still picks consol", () => {
    process.env.CONSOL_CODING_AGENT = "nope";
    check("consol", /only coding agent/);
  });

  it("picks consol when sandbox dry run is forced", () => {
    process.env.CONSOL_SANDBOX_DRY_RUN = "1";
    check("consol", /CONSOL_SANDBOX_DRY_RUN/);
  });

  it("picks consol when vercel runner is set", () => {
    process.env.CONSOL_SANDBOX_RUNNER = "vercel";
    check("consol", /vercel/i);
  });

  it("picks consol when AI Gateway is configured", () => {
    process.env.AI_GATEWAY_API_KEY = "key";
    check("consol", /AI_GATEWAY_API_KEY/);
  });

  it("defaults to consol", () => {
    check("consol", /only coding agent/);
  });
});
