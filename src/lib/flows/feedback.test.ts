import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  feedbackExcerpt,
  MAX_FEEDBACK_LENGTH,
  normalizeFeedback,
  pendingFeedbackForStage,
} from "@/lib/flows/feedback";

let clock = 0;
function ev(
  stage_key: string,
  stage_type: string,
  outcome: string,
  metadata?: Record<string, unknown> | string,
) {
  clock += 1;
  return {
    id: `sre_${clock}`,
    stage_key,
    stage_type,
    outcome,
    metadata,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, clock)).toISOString(),
  };
}

const specDone = () => ev("spec", "agent", "done");
const reject = (feedback: string, targetStageKey = "spec") =>
  ev("spec-approve", "human", "reject", { feedback, targetStageKey });

describe("pendingFeedbackForStage", () => {
  it("returns null when nobody requested changes", () => {
    assert.equal(pendingFeedbackForStage([], "spec"), null);
    assert.equal(
      pendingFeedbackForStage(
        [specDone(), ev("spec-approve", "human", "approve")],
        "spec",
      ),
      null,
    );
  });

  it("returns outstanding feedback for the target stage", () => {
    const done = specDone();
    const r = reject("Add rollback plan");
    const result = pendingFeedbackForStage([done, r], "spec");
    assert.deepEqual(result, { eventId: r.id, feedback: "Add rollback plan" });
    assert.equal(pendingFeedbackForStage([done, r], "build"), null);
  });

  it("drops feedback once the stage produced a new draft", () => {
    const events = [specDone(), reject("Add rollback plan"), specDone()];
    assert.equal(pendingFeedbackForStage(events, "spec"), null);
  });

  it("keeps feedback through a failed rerun", () => {
    const done = specDone();
    const r = reject("Add rollback plan");
    const events = [done, r, ev("spec", "agent", "failure")];
    assert.equal(pendingFeedbackForStage(events, "spec")?.eventId, r.id);
  });

  it("returns only the latest outstanding round", () => {
    const events = [specDone(), reject("First round"), specDone()];
    const second = reject("Second round");
    events.push(second);
    assert.deepEqual(pendingFeedbackForStage(events, "spec"), {
      eventId: second.id,
      feedback: "Second round",
    });
  });

  it("parses string metadata and ignores legacy rejects without feedback", () => {
    const done = specDone();
    const r = ev(
      "spec-approve",
      "human",
      "reject",
      JSON.stringify({ feedback: "From a string", targetStageKey: "spec" }),
    );
    assert.equal(pendingFeedbackForStage([done, r], "spec")?.feedback, "From a string");
    const legacy = ev("spec-approve", "human", "reject", {});
    assert.equal(pendingFeedbackForStage([done, legacy], "spec"), null);
    const broken = ev("spec-approve", "human", "reject", "not json");
    assert.equal(pendingFeedbackForStage([done, broken], "spec"), null);
  });
});

describe("feedback text helpers", () => {
  it("trims and caps feedback", () => {
    assert.equal(normalizeFeedback("  hi  "), "hi");
    assert.equal(normalizeFeedback(undefined), "");
    assert.equal(normalizeFeedback("x".repeat(5000)).length, MAX_FEEDBACK_LENGTH);
  });

  it("shortens excerpts to one line", () => {
    assert.equal(feedbackExcerpt("a\n\nb"), "a b");
    const long = feedbackExcerpt("y".repeat(300));
    assert.equal(long.length, 140);
    assert.ok(long.endsWith("…"));
  });
});
