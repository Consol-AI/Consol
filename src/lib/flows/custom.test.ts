import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  customFlowKey,
  isCustomFlowKey,
  parseCustomFlowKey,
} from "@/lib/flows/custom";

describe("custom flow keys", () => {
  it("pins work to one immutable version", () => {
    const key = customFlowKey("cfl_abc123", 4);
    assert.equal(key, "custom:cfl_abc123:v4");
    assert.deepEqual(parseCustomFlowKey(key), { flowId: "cfl_abc123", versionNumber: 4 });
    assert.equal(isCustomFlowKey(key), true);
  });

  it("ignores template keys and malformed input", () => {
    assert.equal(parseCustomFlowKey("software-delivery"), null);
    assert.equal(parseCustomFlowKey("custom:cfl_x"), null);
    assert.equal(parseCustomFlowKey("custom:../x:v1"), null);
    assert.equal(isCustomFlowKey("design"), false);
  });
});
