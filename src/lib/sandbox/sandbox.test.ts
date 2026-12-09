import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  configuredSandboxRunnerKey,
  createFakeSandboxRuntime,
  getSandboxRuntime,
} from "@/lib/sandbox";
import { defaultCodingAgentKey } from "@/lib/coding-agents";

const ENV_KEYS = [
  "CONSOL_SANDBOX_RUNNER",
  "CONSOL_CODING_AGENT",
  "CONSOL_SANDBOX_DRY_RUN",
  "AI_GATEWAY_API_KEY",
  "VERCEL_TOKEN",
  "VERCEL_OIDC_TOKEN",
] as const;

const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

describe("sandbox runtime registry", () => {
  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (key in saved) {
        const value = saved[key];
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
        delete saved[key];
      }
    }
  });

  function setEnv(key: (typeof ENV_KEYS)[number], value: string | undefined) {
    if (!(key in saved)) saved[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  it("treats unset runner as disabled when no Vercel creds", () => {
    setEnv("CONSOL_SANDBOX_RUNNER", undefined);
    setEnv("AI_GATEWAY_API_KEY", undefined);
    setEnv("VERCEL_TOKEN", undefined);
    setEnv("VERCEL_OIDC_TOKEN", undefined);
    assert.equal(configuredSandboxRunnerKey(), null);
    assert.equal(getSandboxRuntime(), null);
  });

  it("resolves the vercel runner when configured", () => {
    setEnv("CONSOL_SANDBOX_RUNNER", "vercel");
    assert.equal(configuredSandboxRunnerKey(), "vercel");
    assert.equal(getSandboxRuntime()?.key, "vercel");
  });

  it("defaults coding agent to consol", () => {
    setEnv("CONSOL_CODING_AGENT", undefined);
    setEnv("CONSOL_SANDBOX_RUNNER", "vercel");
    assert.equal(defaultCodingAgentKey(), "consol");
  });

  it("fake runtime supports write/read/exec/destroy", async () => {
    const runtime = createFakeSandboxRuntime();
    const session = await runtime.create({ image: "fake" });
    await session.writeFiles([{ path: "/tmp/a.txt", content: "hi" }]);
    assert.equal((await session.readFile("/tmp/a.txt"))?.toString("utf8"), "hi");
    const result = await session.exec("cat", ["/tmp/a.txt"]);
    assert.equal(result.exitCode, 0);
    assert.equal(result.stdout, "hi");
    await session.destroy();
    await assert.rejects(() => session.exec("true"), /destroyed/);
  });
});
