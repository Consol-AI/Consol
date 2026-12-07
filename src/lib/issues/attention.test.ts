import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Stage, WorkItem } from "@/lib/factory";
import {
  attentionBucketForItem,
  classifyAttention,
  type AttentionBucket,
} from "@/lib/issues/attention";

describe("classifyAttention", () => {
  const cases: [string, Parameters<typeof classifyAttention>[0], AttentionBucket][] = [
    ["human gate", { status: "open", stage_type: "human" }, "needs_you"],
    ["legacy stage", { status: "open", stage_type: "legacy" }, "needs_you"],
    ["missing stage type", { status: "open", stage_type: "" }, "needs_you"],
    ["agent stage", { status: "open", stage_type: "agent", stage_key: "spec" }, "agents_working"],
    ["http stage", { status: "open", stage_type: "http", stage_key: "notify" }, "agents_working"],
    ["script build", { status: "open", stage_type: "script", stage_key: "build" }, "agents_working"],
    ["script validate", { status: "open", stage_type: "script", stage_key: "validate" }, "agents_working"],
    ["script cursor-build", { status: "open", stage_type: "script", stage_key: "cursor-build" }, "agents_working"],
    ["other script stage", { status: "open", stage_type: "script", stage_key: "merge" }, "waiting"],
    ["optional pull and run", { status: "open", stage_type: "script", stage_key: "pull-and-run" }, "needs_you"],
    ["optional script flag", { status: "open", stage_type: "script", stage_key: "custom", optional: true }, "needs_you"],
    ["script named like a build but keyed otherwise", { status: "open", stage_type: "script", stage_key: "check-ci" }, "waiting"],
    ["unknown stage type", { status: "open", stage_type: "mystery" }, "waiting"],
    ["failed job at an agent stage", { status: "open", stage_type: "agent", failed: true }, "failed"],
    ["failed job at a script stage", { status: "open", stage_type: "script", stage_key: "merge", failed: true }, "failed"],
    ["stopped", { status: "stopped", stage_type: "human" }, "done"],
    ["stopped even if its last job failed", { status: "stopped", stage_type: "agent", failed: true }, "done"],
    ["done", { status: "done", stage_type: "agent" }, "done"],
  ];
  for (const [name, input, bucket] of cases) {
    it(`${name} → ${bucket}`, () => {
      assert.equal(classifyAttention(input), bucket);
    });
  }
});

describe("attentionBucketForItem", () => {
  const stage = (id: string, stage_type: string, stage_key = ""): Stage => ({
    id,
    process_id: "prc",
    name: id,
    position: 0,
    description: "",
    stage_key,
    stage_type,
    config: {},
  });
  const item = (stage_id: string, status = "open") =>
    ({ id: "wit", stage_id, status }) as WorkItem;
  const stages = new Map(
    [stage("gate", "human"), stage("build", "script", "build")].map((s) => [s.id, s]),
  );

  it("uses the shared rule via the item's stage", () => {
    assert.equal(attentionBucketForItem(item("gate"), stages), "needs_you");
    assert.equal(attentionBucketForItem(item("build"), stages), "agents_working");
    assert.equal(attentionBucketForItem(item("gate", "done"), stages), "done");
  });

  it("treats an unknown stage as waiting", () => {
    assert.equal(attentionBucketForItem(item("gone"), stages), "waiting");
  });
});
