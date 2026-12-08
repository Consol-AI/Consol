import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { withFailover } from "@/lib/models/failover";
import type { ModelUsage, TextModel } from "@/lib/models/types";
import {
  aiSdkUsage,
  anthropicUsage,
  claudeCliUsage,
  grokCliUsage,
  sumUsage,
} from "@/lib/models/usage";

describe("anthropicUsage", () => {
  it("maps Messages API usage", () => {
    assert.deepEqual(
      anthropicUsage(
        "anthropic:claude-opus-5-5",
        {
          input_tokens: 120,
          output_tokens: 40,
          cache_read_input_tokens: 1000,
          cache_creation_input_tokens: 50,
        },
        1234.4,
      ),
      {
        modelRef: "anthropic:claude-opus-5-5",
        inputTokens: 120,
        outputTokens: 40,
        cacheReadTokens: 1000,
        cacheWriteTokens: 50,
        costUsd: null,
        costSource: "unknown",
        durationMs: 1234,
      },
    );
  });

  it("reports missing fields as unknown (null), never 0", () => {
    const usage = anthropicUsage("anthropic:x", { input_tokens: 5 }, 1);
    assert.equal(usage.inputTokens, 5);
    assert.equal(usage.outputTokens, null);
    assert.equal(usage.cacheReadTokens, null);
    assert.equal(anthropicUsage("anthropic:x", undefined, 1).inputTokens, null);
  });
});

describe("claudeCliUsage", () => {
  it("reads usage, provider cost and duration from the result event", () => {
    const usage = claudeCliUsage(
      "claude-cli:default",
      {
        type: "result",
        duration_ms: 9000,
        total_cost_usd: 0.0123,
        usage: {
          input_tokens: 10,
          output_tokens: 20,
          cache_read_input_tokens: 30,
          cache_creation_input_tokens: 40,
        },
      },
      9500,
    );
    assert.equal(usage.inputTokens, 10);
    assert.equal(usage.outputTokens, 20);
    assert.equal(usage.cacheReadTokens, 30);
    assert.equal(usage.cacheWriteTokens, 40);
    assert.equal(usage.costUsd, 0.0123);
    assert.equal(usage.costSource, "provider");
    assert.equal(usage.durationMs, 9000);
  });

  it("falls back to wall-clock time with no result event", () => {
    const usage = claudeCliUsage("claude-cli:default", null, 700);
    assert.equal(usage.durationMs, 700);
    assert.equal(usage.inputTokens, null);
    assert.equal(usage.costSource, "unknown");
  });
});

describe("grokCliUsage", () => {
  it("reads snake_case and camelCase usage fields", () => {
    const usage = grokCliUsage(
      "grok-cli:default",
      {
        type: "result",
        duration_ms: 1200,
        total_cost_usd: 0.004,
        usage: {
          input_tokens: 11,
          outputTokens: 22,
          cacheReadTokens: 33,
          cache_creation_input_tokens: 44,
        },
      },
      2000,
    );
    assert.equal(usage.inputTokens, 11);
    assert.equal(usage.outputTokens, 22);
    assert.equal(usage.cacheReadTokens, 33);
    assert.equal(usage.cacheWriteTokens, 44);
    assert.equal(usage.costUsd, 0.004);
    assert.equal(usage.durationMs, 1200);
  });
});

describe("aiSdkUsage", () => {
  it("reports uncached input tokens and cache detail", () => {
    const usage = aiSdkUsage(
      "openai:gpt-4o-mini",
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
      { inputTokens: 100, outputTokens: 1, inputTokenDetails: { cacheReadTokens: 30 } },
      10,
    );
    assert.equal(usage.inputTokens, 70);
  });
});

describe("sumUsage", () => {
  const a = anthropicUsage(
    "anthropic:a",
    { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    100,
  );
  it("returns null for no calls and the call itself for one", () => {
    assert.equal(sumUsage([]), null);
    assert.equal(sumUsage([a]), a);
  });
  it("adds counts, and keeps unknown as unknown", () => {
    const b = anthropicUsage("anthropic:b", { input_tokens: 3 }, 50);
    const total = sumUsage([a, a, b])!;
    assert.equal(total.inputTokens, 5);
    assert.equal(total.outputTokens, null);
    assert.equal(total.durationMs, 250);
    assert.equal(total.modelRef, "anthropic:a,anthropic:b");
  });
});

describe("failover usage", () => {
  function fake(ref: string, fail: boolean): TextModel {
    return {
      ref,
      async generate({ onUsage }) {
        if (fail) throw Object.assign(new Error("rate limited"), { status: 429 });
        onUsage?.(anthropicUsage(ref, { input_tokens: 1, output_tokens: 1 }, 1));
        return "ok";
      },
      async *stream() {},
    };
  }

  it("reports the fallback model that actually answered", async () => {
    const seen: ModelUsage[] = [];
    const model = withFailover([fake("anthropic:primary", true), fake("openai:fallback", false)]);
    const text = await model.generate({
      system: "",
      prompt: "",
      onUsage: (u) => seen.push(u),
    });
    assert.equal(text, "ok");
    assert.equal(seen.length, 1);
    assert.equal(seen[0]!.modelRef, "openai:fallback");
  });
});
