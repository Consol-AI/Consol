import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bearerToken,
  generateTriggerToken,
  hashTriggerToken,
  idempotencyExternalId,
  inputsFromBody,
  nextScheduleRun,
  normalizeScheduleConfig,
  renderScheduleInputs,
  triggerTokenMatches,
  type ScheduleConfig,
} from "@/lib/flows/trigger-kinds";

const schedule = (overrides: Record<string, unknown> = {}) =>
  normalizeScheduleConfig({
    cron: "0 9 * * 1-5",
    timezone: "Europe/London",
    inputs: { title: "Triage {{date}}", brief: "Run at {{datetime}}" },
    ...overrides,
  });

describe("schedule config", () => {
  it("accepts a 5-field cron with a timezone and a title", () => {
    const result = schedule();
    assert.ok(result.ok);
    if (!result.ok) return;
    assert.equal(result.config.cron, "0 9 * * 1-5");
    assert.equal(result.config.timezone, "Europe/London");
  });

  it("rejects bad cron, unknown timezones, missing titles and too-frequent runs", () => {
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ cron: "" }, /cron/i],
      [{ cron: "0 0 9 * * 1-5" }, /5-field/],
      [{ cron: "61 * * * *" }, /Invalid cron/],
      [{ timezone: "Mars/Olympus" }, /timezone/],
      [{ inputs: { title: " " } }, /title/],
      [{ cron: "* * * * *" }, /every 5 minutes/],
      [{ cron: "*/2 * * * *" }, /every 5 minutes/],
    ];
    for (const [overrides, error] of cases) {
      const result = schedule(overrides);
      assert.equal(result.ok, false, JSON.stringify(overrides));
      if (!result.ok) assert.match(result.error, error);
    }
    assert.equal(schedule({ cron: "*/5 * * * *" }).ok, true);
  });

  it("computes the next occurrence in the trigger's timezone", () => {
    const config = { cron: "30 9 * * *", timezone: "America/New_York" };
    // 2026-12-01T12:00Z is 07:00 in New York (EST, UTC-5).
    const next = nextScheduleRun(config, new Date("2026-12-01T12:00:00Z"));
    assert.equal(next?.toISOString(), "2026-12-01T14:30:00.000Z");
    // Strictly after: asking at the occurrence gives the following day.
    assert.equal(
      nextScheduleRun(config, next!)?.toISOString(),
      "2026-12-02T14:30:00.000Z",
    );
  });

  it("fills {{date}} and {{datetime}} in the trigger's timezone", () => {
    const config: ScheduleConfig = {
      cron: "0 1 * * *",
      timezone: "Asia/Tokyo",
      inputs: { title: "Report {{date}}", brief: "At {{ datetime }}", repo: "o/r" },
    };
    // 2026-12-01T16:00Z is 01:00 on Dec 2 in Tokyo.
    assert.deepEqual(renderScheduleInputs(config, new Date("2026-12-01T16:00:00Z")), {
      title: "Report 2026-12-02",
      brief: "At 2026-12-02 01:00 Asia/Tokyo",
      repo: "o/r",
    });
  });
});

describe("API tokens and request parsing", () => {
  it("matches only the exact token, in constant time", () => {
    const token = generateTriggerToken();
    const hash = hashTriggerToken(token);
    assert.match(token, /^ctr_[A-Za-z0-9_-]{43}$/);
    assert.equal(triggerTokenMatches(token, hash), true);
    assert.equal(triggerTokenMatches(`${token}x`, hash), false);
    assert.equal(triggerTokenMatches("", hash), false);
    assert.equal(triggerTokenMatches(token, null), false);
    assert.equal(triggerTokenMatches(token, "short"), false);
  });

  it("reads bearer tokens, inputs and idempotency keys defensively", () => {
    assert.equal(bearerToken("Bearer abc"), "abc");
    assert.equal(bearerToken("bearer abc "), "abc");
    assert.equal(bearerToken("Basic abc"), "");
    assert.equal(bearerToken(null), "");
    assert.deepEqual(inputsFromBody({ inputs: { title: "T", n: 3, nested: { x: 1 } } }), {
      title: "T",
      n: "3",
    });
    assert.deepEqual(inputsFromBody([1, 2]), {});
    assert.equal(idempotencyExternalId("  "), null);
    assert.equal(idempotencyExternalId("abc"), "idem:abc");
    assert.equal(idempotencyExternalId("x".repeat(500))!.length, 205);
  });
});
