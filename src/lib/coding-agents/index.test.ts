import assert from "node:assert/strict";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  defaultCodingAgentKey,
  explainDefaultCodingAgent,
} from "@/lib/coding-agents";

const KEYS = [
  "CONSOL_CODING_AGENT",
  "CONSOL_SANDBOX_RUNNER",
  "CONSOL_SANDBOX_DRY_RUN",
  "CURSOR_API_KEY",
  "CONSOL_CURSOR_DRY_RUN",
  "CONSOL_CLAUDE_BIN",
] as const;

const MISSING_BIN = path.join(process.cwd(), "definitely-not-a-claude-binary");

describe("explainDefaultCodingAgent", () => {
  const saved: Partial<Record<(typeof KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    // Hide any real claude CLI on this machine unless a test opts in.
    process.env.CONSOL_CLAUDE_BIN = MISSING_BIN;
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

  it("honours CONSOL_CODING_AGENT first", () => {
    process.env.CONSOL_CODING_AGENT = "claude-code";
    process.env.CONSOL_SANDBOX_RUNNER = "docker";
    check("claude-code", /CONSOL_CODING_AGENT/);
  });

  it("ignores an unknown CONSOL_CODING_AGENT", () => {
    process.env.CONSOL_CODING_AGENT = "nope";
    check("cursor", /dry run/);
  });

  it("picks sandbox when a runner is set", () => {
    process.env.CONSOL_SANDBOX_RUNNER = "docker";
    check("sandbox", /CONSOL_SANDBOX_RUNNER/);
  });

  it("picks sandbox when sandbox dry run is forced", () => {
    process.env.CONSOL_SANDBOX_DRY_RUN = "1";
    check("sandbox", /CONSOL_SANDBOX_DRY_RUN/);
  });

  it("picks Cursor when the deployment has a key", () => {
    process.env.CURSOR_API_KEY = "key";
    check("cursor", /CURSOR_API_KEY/);
  });

  it("picks Cursor when Cursor dry run is forced", () => {
    process.env.CONSOL_CURSOR_DRY_RUN = "true";
    check("cursor", /CONSOL_CURSOR_DRY_RUN/);
  });

  it("picks Claude Code when the claude CLI is installed", () => {
    process.env.CONSOL_CLAUDE_BIN = process.execPath;
    check("claude-code", /claude CLI/);
  });

  it("falls back to Cursor dry runs", () => {
    check("cursor", /dry run/);
  });
});
