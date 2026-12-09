import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withFailover } from "@/lib/models/failover";
import type { ModelUsage, TextModel } from "@/lib/models/types";
import { aiSdkUsage, sumUsage } from "@/lib/models/usage";

function sample(
  modelRef: string,
  inputTokens: number | null,
  outputTokens: number | null,
  durationMs: number,
): ModelUsage {
  return {
    modelRef,
    inputTokens,
    outputTokens,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: null,
    costSource: "unknown",
    durationMs,
  };
}

describe("aiSdkUsage", () => {
  it("reports uncached input tokens and cache detail", () => {
    const usage = aiSdkUsage(
      "gateway:openai/gpt-4o-mini",
      {
        inputTokens: 100,
        outputTokens: 7,
        inputTokenDetails: {
          noCacheTokens: 60,
          cacheReadTokens: 40,
          cacheWriteTokens: undefined,
        },
      },
      10,
    );
    assert.equal(usage.inputTokens, 60);
    assert.equal(usage.outputTokens, 7);
    assert.equal(usage.cacheReadTokens, 40);
    assert.equal(usage.cacheWriteTokens, null);
  });

  it("derives uncached input when the detail is missing", () => {
    const usage = aiSdkUsage(
      "gateway:x",
      {
        inputTokens: 100,
        outputTokens: 1,
        inputTokenDetails: { cacheReadTokens: 30 },
      },
      10,
    );
    assert.equal(usage.inputTokens, 70);
  });
});

describe("sumUsage", () => {
  const a = sample("gateway:a", 1, 2, 100);
  it("returns null for no calls and the call itself for one", () => {
    assert.equal(sumUsage([]), null);
    assert.equal(sumUsage([a]), a);
  });
  it("adds counts, and keeps unknown as unknown", () => {
    const b = sample("gateway:b", 3, null, 50);
    const total = sumUsage([a, a, b])!;
    assert.equal(total.inputTokens, 5);
    assert.equal(total.outputTokens, null);
    assert.equal(total.durationMs, 250);
    assert.equal(total.modelRef, "gateway:a,gateway:b");
  });
});

describe("failover usage", () => {
  function fake(ref: string, fail: boolean): TextModel {
    return {
      ref,
      async generate({ onUsage }) {
        if (fail) throw Object.assign(new Error("rate limited"), { status: 429 });
        onUsage?.(sample(ref, 1, 1, 1));
        return "ok";
      },
      async *stream() {},
    };
  }

  it("reports the fallback model that actually answered", async () => {
    const seen: ModelUsage[] = [];
    const model = withFailover([
      fake("gateway:primary", true),
      fake("gateway:fallback", false),
    ]);
    const text = await model.generate({
      system: "",
      prompt: "",
      onUsage: (u) => seen.push(u),
    });
    assert.equal(text, "ok");
    assert.equal(seen.length, 1);
    assert.equal(seen[0]!.modelRef, "gateway:fallback");
  });
});
