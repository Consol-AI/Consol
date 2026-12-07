import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatFactsContext } from "@/lib/facts/context";
import {
  normalizeFactSchedule,
  nextFactRun,
} from "@/lib/facts/schedule";
import {
  formatFactValue,
  normalizeSourceConfig,
  readJsonPath,
} from "@/lib/facts/sources";
import type { SemanticMetric } from "@/lib/facts/types";

describe("readJsonPath", () => {
  it("walks objects and arrays", () => {
    const doc = { data: { metrics: [{ value: 42 }] } };
    assert.equal(readJsonPath(doc, "data.metrics.0.value"), 42);
    assert.equal(readJsonPath(doc, "$.data.metrics.0.value"), 42);
    assert.deepEqual(readJsonPath(doc, ""), doc);
    assert.equal(readJsonPath(doc, "missing"), undefined);
  });
});

describe("normalizeSourceConfig", () => {
  it("accepts http urls and rejects other schemes", () => {
    const ok = normalizeSourceConfig("http", {
      url: "https://example.com/m",
      path: "n",
    });
    assert.equal(ok.ok, true);
    const bad = normalizeSourceConfig("http", { url: "file:///etc/passwd" });
    assert.equal(bad.ok, false);
  });

  it("requires a static value", () => {
    assert.equal(normalizeSourceConfig("static", {}).ok, false);
    assert.deepEqual(normalizeSourceConfig("static", { value: 3 }), {
      ok: true,
      config: { value: 3 },
    });
  });
});

describe("normalizeFactSchedule", () => {
  it("allows empty cron and rejects too-frequent schedules", () => {
    const empty = normalizeFactSchedule("", "UTC");
    assert.equal(empty.ok, true);
    if (empty.ok) assert.equal(empty.nextRunAt, null);

    const frequent = normalizeFactSchedule("* * * * *", "UTC");
    assert.equal(frequent.ok, false);

    const hourly = normalizeFactSchedule("0 * * * *", "UTC");
    assert.equal(hourly.ok, true);
    if (hourly.ok) assert.ok(hourly.nextRunAt);
  });

  it("computes the next run after a given time", () => {
    const after = new Date("2026-03-26T10:15:00.000Z");
    const next = nextFactRun({ cron: "0 * * * *", timezone: "UTC" }, after);
    assert.equal(next?.toISOString(), "2026-03-26T11:00:00.000Z");
  });
});

describe("formatFactValue / formatFactsContext", () => {
  it("formats numbers with units", () => {
    assert.equal(formatFactValue(12450, "users"), "12,450 users");
    assert.equal(formatFactValue({ a: 1 }), '{"a":1}');
  });

  it("builds an authoritative figures section", () => {
    const metric = {
      id: "smt_1",
      organizationId: "org",
      key: "monthly_active_users",
      name: "Monthly active users",
      description: "Unique users with a session in the last 30 days.",
      unit: "users",
      tags: [],
      sourceKind: "manual",
      sourceConfig: {},
      scheduleCron: null,
      scheduleTimezone: "UTC",
      enabled: true,
      value: 12450,
      valueText: "12,450 users",
      asOf: "2026-03-26T00:00:00.000Z",
      hydratedAt: "2026-03-26T00:00:00.000Z",
      hydratedBy: "u",
      provenance: { source: "manual" },
      lastError: "",
      nextRunAt: null,
      connectorKey: null,
      connectionId: null,
      periodStart: null,
      periodEnd: null,
      createdBy: "u",
      updatedBy: null,
      createdAt: "2026-03-26T00:00:00.000Z",
      updatedAt: "2026-03-26T00:00:00.000Z",
    } satisfies SemanticMetric;

    const text = formatFactsContext([metric]);
    assert.match(text, /## Authoritative figures/);
    assert.match(text, /Do not invent/);
    assert.match(text, /12,450 users/);
    assert.match(text, /monthly_active_users/);
    assert.doesNotMatch(text, /Period:/);
    assert.equal(formatFactsContext([]), "");
  });

  it("prints period and connector source for connector facts", () => {
    const metric = {
      id: "smt_2",
      organizationId: "org",
      key: "gsc_clicks_last_28d",
      name: "Search clicks (28 days)",
      description: "",
      unit: "clicks",
      tags: [],
      sourceKind: "connector",
      sourceConfig: {},
      scheduleCron: null,
      scheduleTimezone: "UTC",
      enabled: true,
      value: 1234,
      valueText: "1,234 clicks",
      asOf: "2026-12-05T06:02:00.000Z",
      hydratedAt: "2026-12-05T06:02:00.000Z",
      hydratedBy: "connector:search-console",
      provenance: {
        source: "Google Search Console",
        connector: "search-console",
        synced_at: "2026-12-05T06:02:11.000Z",
      },
      lastError: "",
      nextRunAt: null,
      connectorKey: "search-console",
      connectionId: "con_1",
      periodStart: "2026-11-06",
      periodEnd: "2026-12-03",
      createdBy: "u",
      updatedBy: null,
      createdAt: "2026-12-05T06:02:00.000Z",
      updatedAt: "2026-12-05T06:02:00.000Z",
    } satisfies SemanticMetric;

    const text = formatFactsContext([metric]);
    assert.match(text, /Period:\*\* 2026-11-06 – 2026-12-03/);
    assert.match(
      text,
      /Source:\*\* Google Search Console \(synced 2026-12-05 06:02 UTC\)/,
    );
  });
});
