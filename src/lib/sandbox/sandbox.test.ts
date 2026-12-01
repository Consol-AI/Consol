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
  "CONSOL_CURSOR_DRY_RUN",
  "CURSOR_API_KEY",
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

  it("treats unset runner as disabled", () => {
    setEnv("CONSOL_SANDBOX_RUNNER", undefined);
    assert.equal(configuredSandboxRunnerKey(), null);
    assert.equal(getSandboxRuntime(), null);
  });

  it("resolves the docker runner when configured", () => {
    setEnv("CONSOL_SANDBOX_RUNNER", "docker");
    assert.equal(configuredSandboxRunnerKey(), "docker");
    assert.equal(getSandboxRuntime()?.key, "docker");
  });

  it("prefers sandbox in default coding-agent selection when runner is set", () => {
    setEnv("CONSOL_CODING_AGENT", undefined);
    setEnv("CONSOL_SANDBOX_RUNNER", "docker");
    setEnv("CURSOR_API_KEY", undefined);
    setEnv("CONSOL_CURSOR_DRY_RUN", undefined);
    assert.equal(defaultCodingAgentKey(), "sandbox");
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
