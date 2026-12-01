import assert from "node:assert/strict";
import { describe, it } from "node:test";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  interpretRunningSandboxPoll,
  sandboxPidAlive,
} from "@/lib/coding-agents/sandbox";
import { createFakeSandboxRuntime } from "@/lib/sandbox";

describe("interpretRunningSandboxPoll", () => {
  it("keeps RUNNING during startup when pid is not written yet", () => {
    const result = interpretRunningSandboxPoll({
      containerRunning: true,
      text: "Starting…",
      prUrl: null,
      branch: "consol/x",
    });
    assert.equal(result.status, "RUNNING");
  });

  it("errors when the harness pid is dead but the container is still up", () => {
    const result = interpretRunningSandboxPoll({
      containerRunning: true,
      pid: 42,
      pidAlive: false,
      text: "working",
      prUrl: null,
      branch: "consol/x",
    });
    assert.equal(result.status, "ERROR");
    assert.match(String(result.text), /exited without reporting/);
  });

  it("errors when the container is gone", () => {
    const result = interpretRunningSandboxPoll({
      containerRunning: false,
      pid: 42,
      pidAlive: true,
      text: null,
      prUrl: null,
      branch: null,
    });
    assert.equal(result.status, "ERROR");
    assert.match(String(result.text), /container exited/);
  });

  it("stays RUNNING when pid is alive", () => {
    const result = interpretRunningSandboxPoll({
      containerRunning: true,
      pid: 42,
      pidAlive: true,
      text: "working",
      prUrl: null,
      branch: "consol/x",
    });
    assert.equal(result.status, "RUNNING");
    assert.equal(result.text, "working");
  });
});

describe("sandboxPidAlive", () => {
  it("uses kill -0 inside the sandbox session", async () => {
    const runtime = createFakeSandboxRuntime({
      exec: async (cmd, args) => {
        if (cmd === "kill" && args[0] === "-0" && args[1] === "7") {
          return { exitCode: 0, stdout: "", stderr: "" };
        }
        if (cmd === "kill" && args[0] === "-0") {
          return { exitCode: 1, stdout: "", stderr: "No such process" };
        }
        return { exitCode: 0, stdout: "", stderr: "" };
      },
    });
    const session = await runtime.create();
    assert.equal(await sandboxPidAlive(session, 7), true);
    assert.equal(await sandboxPidAlive(session, 99), false);
  });
});

describe("sandbox-agent-runner helpers", () => {
  it("uses a plain HTTPS clone URL and redacts embedded credentials", async () => {
    const runnerPath = path.join(
      process.cwd(),
      "scripts",
      "sandbox-agent-runner.mjs",
    );
    const mod = await import(pathToFileURL(runnerPath).href);
    assert.equal(
      mod.cloneUrl("acme", "widgets"),
      "https://github.com/acme/widgets.git",
    );
    assert.equal(
      mod.redactSensitiveArg(
        "https://x-access-token:ghs_supersecret@github.com/acme/widgets.git",
      ),
      "https://x-access-token:***@github.com/acme/widgets.git",
    );
    assert.equal(
      mod.redactSensitiveArg(
        "https://user:ghs_supersecret@github.com/acme/widgets.git",
      ),
      "https://***:***@github.com/acme/widgets.git",
    );
    assert.equal(
      mod.redactSensitiveArg("Authorization: Bearer ghs_supersecret"),
      "Authorization: Bearer ***",
    );
  });
});
