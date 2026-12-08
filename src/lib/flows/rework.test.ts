import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  automaticFailureStreak,
  existingPrReworkReason,
  MAX_AUTO_REWORK_CYCLES,
  reworkLimitReached,
} from "@/lib/flows/rework";

let clock = 0;
function ev(
  stage_key: string,
  stage_type: string,
  outcome: string,
  extra: { summary?: string; metadata?: Record<string, unknown> } = {},
) {
  clock += 1;
  return {
    stage_key,
    stage_type,
    outcome,
    summary: extra.summary ?? "",
    metadata: extra.metadata,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, clock)).toISOString(),
  };
}

const specApproved = () => ev("spec-approve", "human", "approve");
const buildOk = () => ev("build", "script", "success");
const buildFail = () => ev("build", "script", "failure");
const validateFail = (summary = "1 check failed: lint") =>
  ev("validate", "script", "failure", { summary });
const validateOk = () => ev("validate", "script", "success");

describe("automaticFailureStreak", () => {
  it("counts consecutive failures of the stage", () => {
    const events = [
      specApproved(),
      buildOk(),
      validateFail(),
      buildOk(),
      validateFail(),
      buildOk(),
      validateFail(),
    ];
    assert.equal(automaticFailureStreak(events, "validate"), 3);
    assert.equal(
      reworkLimitReached(events, "validate"),
      3 > MAX_AUTO_REWORK_CYCLES,
    );
  });

  it("resets when the stage succeeds", () => {
    const events = [validateFail(), validateOk(), buildOk(), validateFail()];
    assert.equal(automaticFailureStreak(events, "validate"), 1);
  });

  it("resets when a person acts on the item", () => {
    const events = [
      validateFail(),
      validateFail(),
      validateFail(),
      ev("ship-approve", "human", "reject", {
        metadata: { targetStageKey: "build" },
      }),
      validateFail(),
    ];
    assert.equal(automaticFailureStreak(events, "validate"), 1);
    assert.equal(reworkLimitReached(events, "validate"), false);
  });

  it("caps the Validate → Build loop at the limit", () => {
    const events = [specApproved(), buildOk()];
    let cycles = 0;
    // Simulate the runtime: each validate failure sends the item back to
    // build only while the limit is not reached.
    for (;;) {
      events.push(validateFail());
      if (reworkLimitReached(events, "validate")) break;
      cycles++;
      events.push(buildOk());
      assert.ok(cycles < 100, "loop must terminate");
    }
    assert.equal(cycles, MAX_AUTO_REWORK_CYCLES);
  });
});

describe("existingPrReworkReason", () => {
  it("lets the first build (or a rerun with nothing new) proceed", () => {
    assert.equal(existingPrReworkReason([], "build"), null);
    assert.equal(existingPrReworkReason([specApproved()], "build"), null);
    assert.equal(
      existingPrReworkReason([specApproved(), buildOk()], "build"),
      null,
    );
  });

  it("blocks when checks failed after the PR was built", () => {
    const reason = existingPrReworkReason(
      [specApproved(), buildOk(), validateFail("2 checks failed: test, lint")],
      "build",
    );
    assert.match(reason ?? "", /validate failed: 2 checks failed/);
  });

  it("blocks when a reviewer sent it back, quoting feedback", () => {
    const reason = existingPrReworkReason(
      [
        buildOk(),
        validateOk(),
        ev("ship-approve", "human", "reject", {
          metadata: { feedback: "Rename the flag", targetStageKey: "build" },
        }),
      ],
      "build",
    );
    assert.match(reason ?? "", /Rename the flag/);
  });

  it("blocks a reject without feedback too", () => {
    const reason = existingPrReworkReason(
      [
        buildOk(),
        ev("ship-approve", "human", "reject", {
          metadata: { targetStageKey: "build" },
        }),
      ],
      "build",
    );
    assert.ok(reason);
  });

  it("proceeds once Build reported the block and someone ran it again", () => {
    const events = [specApproved(), buildOk(), validateFail(), buildFail()];
    assert.equal(existingPrReworkReason(events, "build"), null);
  });

  it("ignores approvals and rejects aimed at other stages", () => {
    assert.equal(
      existingPrReworkReason(
        [
          buildOk(),
          ev("spec-approve", "human", "reject", {
            metadata: { targetStageKey: "spec" },
          }),
        ],
        "build",
      ),
      null,
    );
  });
});
