import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isMeetingStage, parseStageConfig } from "@/lib/flows/stage-config";

describe("isMeetingStage", () => {
  it("detects meeting kind on a human stage config", () => {
    assert.equal(
      isMeetingStage({ stage_type: "human", config: { kind: "meeting" } }),
      true,
    );
    assert.equal(
      isMeetingStage({ stage_type: "human", config: { kind: "gate" } }),
      false,
    );
    assert.equal(isMeetingStage({ stage_type: "human", config: {} }), false);
    assert.equal(isMeetingStage({ stage_type: "agent", config: { kind: "meeting" } }), false);
  });

  it("reads kind from FlowDefinition-style stages", () => {
    assert.equal(isMeetingStage({ type: "human", kind: "meeting" }), true);
    assert.equal(isMeetingStage({ type: "human", kind: "gate" }), false);
  });

  it("parses JSON string configs", () => {
    assert.equal(parseStageConfig('{"kind":"meeting"}').kind, "meeting");
    assert.equal(
      isMeetingStage({ stage_type: "human", config: '{"kind":"meeting"}' }),
      true,
    );
  });
});
