import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { legalOutcomesForStage } from "@/lib/flows/transitions";
import { runsWhenEntered } from "@/lib/flows/stage-config";
import { softwareDeliveryFlow } from "@/lib/flows/software-delivery";
import type { Stage, StageTransition } from "@/lib/factory";
import {
  changedLockfiles,
  classifyListener,
  executePullAndRun,
  interpretSmoke,
  isConsolPackageJson,
  pullAndRunBlockedReason,
  pullAndRunDryRun,
  runPullAndRun,
  type CommandResult,
  type PullAndRunDeps,
  type ServerMode,
} from "@/lib/flows/scripts/pull-and-run";

function deps(overrides: Partial<PullAndRunDeps> = {}): PullAndRunDeps & {
  calls: string[];
} {
  const calls: string[] = [];
  const lock = new Map<string, string>([["package-lock.json", "aaa"]]);
  const ok = (summary: string): CommandResult => ({ ok: true, summary });
  return {
    calls,
    checkoutDir: "/tmp/consol",
    gitPull: async () => {
      calls.push("pull");
      return ok("Pulled main.");
    },
    lockfiles: async () => lock,
    install: async () => {
      calls.push("install");
      return ok("Installed dependencies (package-lock.json changed).");
    },
    probe: async () => {
      calls.push("probe");
      return "inline" as ServerMode;
    },
    start: async () => {
      calls.push("start");
      return ok("Started Consol.");
    },
    restartExternal: async () => {
      calls.push("restart");
      return ok("Restarted Consol.");
    },
    scheduleInlineRestart: async () => {
      calls.push("schedule");
      return ok("Restart scheduled.");
    },
    smoke: async () => {
      calls.push("smoke");
      return ok("Smoke check: Home loaded. Forge responded.");
    },
    smokeEnabled: true,
    ...overrides,
  };
}

describe("pull-and-run helpers", () => {
  it("detects a Consol package and a changed lockfile", () => {
    assert.equal(isConsolPackageJson('{"name":"consol"}'), true);
    assert.equal(isConsolPackageJson('{"name":"other"}'), false);
    assert.equal(isConsolPackageJson("nope"), false);
    const before = new Map([["package-lock.json", "a"]]);
    assert.deepEqual(changedLockfiles(before, before), []);
    assert.deepEqual(
      changedLockfiles(before, new Map([["package-lock.json", "b"]])),
      ["package-lock.json"],
    );
    assert.deepEqual(
      changedLockfiles(before, new Map()),
      ["package-lock.json"],
    );
  });

  it("classifies the process listening on the app port", () => {
    assert.equal(
      classifyListener({
        healthUp: false,
        pid: 10,
        selfPid: 10,
        ancestor: true,
        cmdline: "next dev",
      }),
      "down",
    );
    assert.equal(
      classifyListener({
        healthUp: true,
        pid: 10,
        selfPid: 10,
        ancestor: true,
        cmdline: "next dev",
      }),
      "inline",
    );
    assert.equal(
      classifyListener({
        healthUp: true,
        pid: 42,
        selfPid: 10,
        ancestor: false,
        cmdline: "node /app/node_modules/next/dist/server/lib/start-server.js",
      }),
      "external",
    );
    assert.equal(
      classifyListener({
        healthUp: true,
        pid: 42,
        selfPid: 10,
        ancestor: false,
        cmdline: "python -m http.server",
      }),
      "busy",
    );
  });

  it("reads smoke results", () => {
    assert.equal(
      interpretSmoke({
        healthOk: true,
        homeStatus: 200,
        forgeStatus: 200,
        forgeReply: "pong",
      }).ok,
      true,
    );
    const signedOut = interpretSmoke({
      healthOk: true,
      homeStatus: 307,
      homeLocation: "/login?returnTo=%2Fapp",
      forgeStatus: 401,
      forgeFallback: { ok: true, summary: "Forge responded (sample reply)." },
    });
    assert.equal(signedOut.ok, true);
    assert.match(signedOut.summary, /sign-in/);
    assert.match(signedOut.summary, /Forge responded/);
    assert.equal(
      interpretSmoke({ healthOk: false, homeStatus: 200 }).ok,
      false,
    );
    assert.equal(
      interpretSmoke({
        healthOk: true,
        homeStatus: 500,
        forgeFallback: { ok: true, summary: "Forge responded." },
      }).ok,
      false,
    );
  });

  it("blocks hosted deploys and honors dry-run", () => {
    assert.match(
      pullAndRunBlockedReason({ RAILWAY_ENVIRONMENT: "production" }) ?? "",
      /hosted/,
    );
    assert.equal(
      pullAndRunBlockedReason({
        RAILWAY_ENVIRONMENT: "production",
        CONSOL_PULL_RUN: "1",
      }),
      null,
    );
    assert.match(
      pullAndRunBlockedReason({ NODE_ENV: "production" }) ?? "",
      /production/,
    );
    assert.equal(pullAndRunDryRun({ CONSOL_PULL_RUN_DRY_RUN: "1" }), true);
    assert.equal(pullAndRunDryRun({}), false);
  });
});

describe("executePullAndRun", () => {
  it("pulls, skips install when the lockfile is unchanged, smokes, then schedules an inline restart", async () => {
    const io = deps();
    const result = await executePullAndRun(io);
    assert.equal(result.ok, true);
    assert.equal(result.outcome, "success");
    assert.match(result.summary, /skipped install/);
    assert.match(result.summary, /Smoke check/);
    assert.deepEqual(io.calls, ["pull", "probe", "smoke", "schedule"]);
  });

  it("installs only after the lockfile changes", async () => {
    let reads = 0;
    const io = deps({
      lockfiles: async () => {
        reads += 1;
        return new Map([["package-lock.json", reads === 1 ? "old" : "new"]]);
      },
    });
    const result = await executePullAndRun(io);
    assert.equal(result.ok, true);
    assert.ok(io.calls.includes("install"));
    assert.match(result.summary, /Installed dependencies/);
  });

  it("does not install or restart when the pull fails", async () => {
    const io = deps({
      gitPull: async () => ({ ok: false, summary: "dirty tree" }),
    });
    const result = await executePullAndRun(io);
    assert.equal(result.outcome, "failure");
    assert.deepEqual(io.calls, []);
    assert.match(result.summary, /dirty tree/);
  });

  it("starts Consol when nothing is listening, then smokes", async () => {
    const io = deps();
    io.probe = async () => {
      io.calls.push("probe");
      return "down";
    };
    const result = await executePullAndRun(io);
    assert.equal(result.ok, true);
    assert.deepEqual(io.calls, ["pull", "probe", "start", "smoke"]);
  });

  it("restarts an external Consol process before the smoke check", async () => {
    const io = deps();
    io.probe = async () => {
      io.calls.push("probe");
      return "external";
    };
    const result = await executePullAndRun(io);
    assert.equal(result.ok, true);
    assert.deepEqual(io.calls, ["pull", "probe", "restart", "smoke"]);
  });

  it("leaves an unrelated listener running", async () => {
    const io = deps();
    io.probe = async () => {
      io.calls.push("probe");
      return "busy";
    };
    const result = await executePullAndRun(io);
    assert.equal(result.ok, true);
    assert.match(result.summary, /left running/);
    assert.equal(io.calls.includes("restart"), false);
    assert.equal(io.calls.includes("schedule"), false);
  });

  it("does not restart this process when the smoke check fails", async () => {
    const io = deps({
      smoke: async () => ({ ok: false, summary: "Smoke check: home returned 500." }),
    });
    const result = await executePullAndRun(io);
    assert.equal(result.outcome, "failure");
    assert.equal(io.calls.includes("schedule"), false);
  });

  it("can skip the smoke check", async () => {
    const io = deps({ smokeEnabled: false });
    const result = await executePullAndRun(io);
    assert.equal(result.ok, true);
    assert.match(result.summary, /Smoke check skipped/);
    assert.deepEqual(io.calls, ["pull", "probe", "schedule"]);
  });
});

describe("software delivery pull-and-run stage", () => {
  it("sits after merge and can be skipped to done", () => {
    const ids = softwareDeliveryFlow.stages.map((stage) => stage.id);
    assert.deepEqual(ids.slice(-2), ["merge", "pull-and-run"]);
    const stage = softwareDeliveryFlow.stages.at(-1);
    assert.equal(stage?.type, "script");
    if (stage?.type !== "script") return;
    assert.equal(stage.optional, true);
    assert.equal(stage.path, "pull-and-run");
    assert.deepEqual(softwareDeliveryFlow.transitions.merge, [
      { next: "pull-and-run", when: "success" },
      { next: "ship-approve", when: "failure" },
    ]);
    assert.deepEqual(softwareDeliveryFlow.transitions["pull-and-run"], [
      { next: "done", when: "success" },
      { next: "done", when: "skip" },
      { next: "pull-and-run", when: "failure" },
    ]);
  });

  it("offers skip only on the optional stage and does not auto-run it", () => {
    const stage = {
      id: "stg",
      process_id: "prc",
      name: "Pull & run",
      position: 6,
      description: "",
      stage_key: "pull-and-run",
      stage_type: "script",
      config: { path: "pull-and-run", optional: true },
    } satisfies Stage;
    const transitions: StageTransition[] = [
      {
        id: "a",
        process_id: "prc",
        from_stage_key: "pull-and-run",
        to_stage_key: "done",
        when_label: "success",
      },
      {
        id: "b",
        process_id: "prc",
        from_stage_key: "pull-and-run",
        to_stage_key: "done",
        when_label: "skip",
      },
      {
        id: "c",
        process_id: "prc",
        from_stage_key: "pull-and-run",
        to_stage_key: "pull-and-run",
        when_label: "failure",
      },
    ];
    assert.deepEqual(legalOutcomesForStage(stage, transitions), [
      "success",
      "failure",
      "skip",
    ]);
    assert.equal(runsWhenEntered(stage), false);
    assert.equal(
      runsWhenEntered({ stage_type: "script", config: { path: "merge-pr" } }),
      true,
    );
  });

  it("dry-run succeeds without a checkout", async () => {
    const previous = process.env.CONSOL_PULL_RUN_DRY_RUN;
    process.env.CONSOL_PULL_RUN_DRY_RUN = "1";
    try {
      const result = await runPullAndRun({
        title: "t",
        body: "",
        stageKey: "pull-and-run",
      });
      assert.equal(result.ok, true);
      assert.match(result.summary, /Dry-run/);
    } finally {
      if (previous === undefined) delete process.env.CONSOL_PULL_RUN_DRY_RUN;
      else process.env.CONSOL_PULL_RUN_DRY_RUN = previous;
    }
  });
});
