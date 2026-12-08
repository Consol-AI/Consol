import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatFactsContext, formatMetricBlock } from "@/lib/facts/context";
import {
  formatPeriod,
  formatTimestamp,
  groupFacts,
  ownPeriod,
  stripWindowSuffix,
} from "@/lib/facts/display";
import { metricValueLabel } from "@/lib/facts/hydrate";
import {
  formatFactDisplay,
  formatTableCell,
  inferValueType,
  normalizeValueOptions,
  parseTypedInput,
  typedValueText,
  validateFactValue,
  type FactTable,
} from "@/lib/facts/value-types";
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
      valueType: "count",
      valueOptions: {},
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
      valueType: "count",
      valueOptions: {},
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

const SAMPLE_TABLE: FactTable = {
  columns: [
    { key: "page", label: "Page", type: "identifier" },
    { key: "clicks", label: "Clicks", type: "count" },
    { key: "impressions", label: "Impressions", type: "count" },
    { key: "ctr", label: "CTR", type: "ratio" },
    { key: "position", label: "Avg. position", type: "rank" },
  ],
  rows: [
    {
      page: "https://leaguesports.co.za/guides/best-sports-bars-cape-town",
      clicks: 18,
      impressions: 3379,
      ctr: 0.00533,
      position: 7.6,
    },
    { page: "https://leaguesports.co.za/", clicks: 9, impressions: 120, ctr: null, position: 3.25 },
  ],
  sortedBy: "clicks",
  complete: true,
};

describe("value types: validation", () => {
  it("enforces the per-type rules", () => {
    assert.equal(validateFactValue("count", 213), null);
    assert.ok(validateFactValue("count", 2.5));
    assert.ok(validateFactValue("count", -1));
    assert.equal(validateFactValue("ratio", 0.004287), null);
    assert.ok(validateFactValue("ratio", 1.4));
    assert.ok(validateFactValue("rank", 0.5));
    assert.equal(validateFactValue("rank", 8.704301), null);
    assert.ok(validateFactValue("identifier", "a\nb"));
    assert.ok(validateFactValue("identifier", ""));
    assert.ok(validateFactValue("boolean", "true"));
    assert.equal(validateFactValue("json", { tier: "pro" }), null);
    assert.ok(validateFactValue("text", 42));
  });

  it("validates tables: shape, caps and typed cells", () => {
    assert.equal(validateFactValue("table", SAMPLE_TABLE), null);
    assert.ok(validateFactValue("table", "a — 1; b — 2"), "legacy strings are not tables");
    const nine = {
      columns: Array.from({ length: 9 }, (_, i) => ({ key: `c${i}`, label: `C${i}`, type: i ? "count" : "text" })),
      rows: [],
    };
    assert.match(validateFactValue("table", nine) ?? "", /1 to 8 columns/);
    const many = { ...SAMPLE_TABLE, rows: Array.from({ length: 26 }, () => SAMPLE_TABLE.rows[0]!) };
    assert.match(validateFactValue("table", many) ?? "", /at most 25 rows/);
    const badCell = { ...SAMPLE_TABLE, rows: [{ ...SAMPLE_TABLE.rows[0]!, ctr: 3 }] };
    assert.match(validateFactValue("table", badCell) ?? "", /CTR: Ratio must be between 0 and 1/);
    const numericLabel = {
      columns: [{ key: "n", label: "N", type: "count" }],
      rows: [],
    };
    assert.match(validateFactValue("table", numericLabel) ?? "", /first table column/);
  });

  it("normalizes options per type", () => {
    assert.deepEqual(normalizeValueOptions("currency", { currency: "zar", decimals: "0" }), {
      ok: true,
      options: { currency: "ZAR", decimals: 0 },
    });
    assert.equal(normalizeValueOptions("currency", {}).ok, false);
    assert.equal(normalizeValueOptions("number", { decimals: 9 }).ok, false);
    // Options that don't apply to the type are dropped.
    assert.deepEqual(normalizeValueOptions("count", { decimals: 2, currency: "USD" }), {
      ok: true,
      options: {},
    });
  });

  it("parses editor input by the selected type, not by guessing", () => {
    assert.deepEqual(parseTypedInput("text", "42"), { ok: true, value: "42" });
    assert.deepEqual(parseTypedInput("number", "1,234.5"), { ok: true, value: 1234.5 });
    assert.deepEqual(parseTypedInput("ratio", "0.43%"), { ok: true, value: 0.0043 });
    assert.deepEqual(parseTypedInput("ratio", "0.0043"), { ok: true, value: 0.0043 });
    assert.deepEqual(parseTypedInput("percent", "42.5%"), { ok: true, value: 42.5 });
    assert.deepEqual(parseTypedInput("currency", "R 12,400.00"), { ok: true, value: 12400 });
    assert.deepEqual(parseTypedInput("boolean", "yes"), { ok: true, value: true });
    assert.deepEqual(parseTypedInput("json", '{"tier":"pro"}'), { ok: true, value: { tier: "pro" } });
    assert.deepEqual(parseTypedInput("count", ""), { ok: true, value: undefined });
    const bad = parseTypedInput("ratio", "43");
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.match(bad.error, /between 0 and 1/);
    assert.equal(parseTypedInput("count", "abc").ok, false);
  });

  it("infers a type every value fits", () => {
    for (const value of [12, 0.5, -3, "pro", true, { a: 1 }, [1, 2], "x".repeat(5000)]) {
      const type = inferValueType(value);
      assert.equal(validateFactValue(type, value), null, `${JSON.stringify(value).slice(0, 20)} → ${type}`);
    }
    assert.equal(inferValueType(null, "users"), "number");
    assert.equal(inferValueType(undefined), "text");
  });
});

describe("value types: display", () => {
  it("formats current Search Console figures for people", () => {
    assert.equal(formatFactDisplay("ratio", 0.004287), "0.43%");
    assert.equal(formatFactDisplay("rank", 8.704301), "8.7");
    assert.equal(formatFactDisplay("count", 49689, "impressions"), "49,689 impressions");
    assert.equal(formatFactDisplay("identifier", "sc-domain:leaguesports.co.za"), "sc-domain:leaguesports.co.za");
    assert.equal(formatFactDisplay("duration", 134), "2m 14s");
    assert.equal(formatFactDisplay("duration", 2, "", { durationUnit: "hours" }), "2h");
    assert.equal(formatFactDisplay("percent", 42.5), "42.5%");
    assert.equal(formatFactDisplay("currency", 12400, "", { currency: "USD" }), "$12,400.00");
    assert.equal(formatFactDisplay("boolean", false, "", { falseLabel: "Off" }), "Off");
    assert.equal(formatFactDisplay("json", { a: 1, b: 2 }), "JSON · 2 keys");
  });

  it("summarises tables on one line and legacy strings by their first row", () => {
    assert.equal(
      formatFactDisplay("table", SAMPLE_TABLE),
      "2 rows · Top: /guides/best-sports-bars-cape-town · 18 clicks",
    );
    assert.equal(formatFactDisplay("table", { ...SAMPLE_TABLE, rows: [] }), "None in period");
    assert.equal(
      formatFactDisplay("table", "query a — 12 clicks; query b — 3 clicks"),
      "2 rows · Top: query a — 12 clicks",
    );
    assert.equal(formatTableCell("ratio", 0.00533), "0.53%");
    assert.equal(formatTableCell("ratio", null), "—");
  });

  it("keeps the last good value when a refresh failed", () => {
    const base = { valueType: "ratio" as const, valueOptions: {}, unit: "", valueText: "0.004287" };
    assert.equal(metricValueLabel({ ...base, value: 0.004287, lastError: "HTTP 500" }), "0.43%");
    assert.equal(metricValueLabel({ ...base, value: null, valueText: null, lastError: "HTTP 500" }), "Error: HTTP 500");
  });
});

describe("value types: prompt", () => {
  function metric(overrides: Partial<SemanticMetric>): SemanticMetric {
    return {
      id: "smt_t",
      organizationId: "org",
      key: "fact",
      name: "Fact",
      description: "Meaning.",
      unit: "",
      tags: [],
      sourceKind: "connector",
      sourceConfig: {},
      valueType: "count",
      valueOptions: {},
      scheduleCron: null,
      scheduleTimezone: "UTC",
      enabled: true,
      value: 1,
      valueText: null,
      asOf: "2026-12-08T08:09:00.000Z",
      hydratedAt: "2026-12-08T08:09:00.000Z",
      hydratedBy: "connector:search-console",
      provenance: { source: "Google Search Console" },
      lastError: "",
      nextRunAt: null,
      connectorKey: "search-console",
      connectionId: "con_1",
      periodStart: "2026-11-08",
      periodEnd: "2026-12-05",
      createdBy: "u",
      updatedBy: null,
      createdAt: "2026-12-08T08:09:00.000Z",
      updatedAt: "2026-12-08T08:09:00.000Z",
      ...overrides,
    };
  }

  it("groups facts by source, then by section, each fact exactly once", () => {
    const facts = [
      metric({ id: "a", key: "gsc_clicks_28d", name: "Search clicks (28 days)", valueType: "count" }),
      metric({ id: "b", key: "gsc_ctr_28d", name: "Search CTR (28 days)", valueType: "ratio" }),
      metric({ id: "c", key: "gsc_top_pages_28d", name: "Top pages (28 days)", valueType: "table" }),
      metric({ id: "d", key: "gsc_property", name: "Search Console property", valueType: "identifier" }),
      metric({
        id: "e",
        key: "gsc_clicks_7d",
        name: "Search clicks (7 days)",
        periodStart: "2026-11-29",
        periodEnd: "2026-12-05",
      }),
      metric({ id: "f", key: "ga4_sessions_28d", connectorKey: "google-analytics", provenance: { source: "Google Analytics" } }),
      metric({ id: "g", key: "mrr", name: "MRR", sourceKind: "manual", connectorKey: null, valueType: "currency" }),
      metric({ id: "h", key: "plan", name: "Plan", sourceKind: "static", connectorKey: null, valueType: "text" }),
    ];
    const groups = groupFacts(facts, new Map([["search-console", "Google Search Console"]]));
    assert.deepEqual(
      groups.map((g) => g.name),
      ["Google Analytics", "Google Search Console", "Workspace facts"],
    );
    const gsc = groups[1]!;
    assert.deepEqual(gsc.period, { start: "2026-11-08", end: "2026-12-05" });
    assert.deepEqual(gsc.sections.summary.map((m) => m.id), ["a", "e", "b"]);
    assert.deepEqual(gsc.sections.breakdown.map((m) => m.id), ["c"]);
    assert.deepEqual(gsc.sections.detail.map((m) => m.id), ["d"]);
    assert.equal(ownPeriod(facts[0]!, gsc), null);
    assert.deepEqual(ownPeriod(facts[4]!, gsc), { start: "2026-11-29", end: "2026-12-05" });
    const workspace = groups[2]!;
    assert.deepEqual(workspace.sections.summary.map((m) => m.id), ["g"]);
    assert.deepEqual(workspace.sections.detail.map((m) => m.id), ["h"]);
    const placed = groups.flatMap((g) => Object.values(g.sections).flat().map((m) => m.id)).sort();
    assert.deepEqual(placed, ["a", "b", "c", "d", "e", "f", "g", "h"]);
  });

  it("formats periods and strips the window from names", () => {
    assert.equal(formatPeriod("2026-11-08", "2026-12-05"), "8 Nov – 5 Dec 2026 (28 days)");
    assert.equal(formatPeriod("2025-12-20", "2026-01-02"), "20 Dec 2025 – 2 Jan 2026 (14 days)");
    assert.equal(formatPeriod("2026-12-05", "2026-12-05"), "5 Dec 2026");
    assert.equal(stripWindowSuffix("Search clicks (28 days)", 28), "Search clicks");
    assert.equal(stripWindowSuffix("Search clicks (7 days)", 28), "Search clicks (7 days)");
    assert.equal(formatTimestamp("2026-12-08T08:09:31.000Z"), "8 Dec 2026, 08:09 UTC");
  });

  it("starts ratio, rank and duration values with the exact stored number", () => {
    assert.equal(typedValueText("ratio", 0.004287), "0.004287 (0.43%)");
    assert.equal(typedValueText("rank", 8.704301), "8.704301 (1 = top; lower is better)");
    assert.equal(typedValueText("duration", 134), "134 seconds (2m 14s)");
    assert.equal(typedValueText("count", 49689, "impressions"), "49,689 impressions");
    assert.equal(typedValueText("currency", 12400, "", { currency: "ZAR" }), "12400 ZAR");
  });

  it("writes tables as a '; '-joined line from the rows", () => {
    assert.equal(
      typedValueText("table", SAMPLE_TABLE),
      "https://leaguesports.co.za/guides/best-sports-bars-cape-town — Clicks 18, Impressions 3,379, CTR 0.00533, Avg. position 7.6; " +
        "https://leaguesports.co.za/ — Clicks 9, Impressions 120, Avg. position 3.25",
    );
    assert.equal(typedValueText("table", { ...SAMPLE_TABLE, rows: [] }), "None in period");
  });

  it("keeps the block order and adds a Type line only where needed", () => {
    const cases: Array<[Partial<SemanticMetric>, RegExp | null]> = [
      [{ valueType: "count", value: 213, unit: "clicks" }, null],
      [{ valueType: "ratio", value: 0.004287 }, /- \*\*Type:\*\* ratio \(0–1\)/],
      [{ valueType: "rank", value: 8.704301 }, /- \*\*Type:\*\* rank \(1 = top; lower is better\)/],
      [{ valueType: "duration", value: 87.5 }, /- \*\*Type:\*\* duration \(seconds\)/],
      [{ valueType: "percent", value: 42 }, /- \*\*Type:\*\* percent \(0–100\)/],
      [{ valueType: "currency", value: 10, valueOptions: { currency: "USD" } }, /- \*\*Type:\*\* currency \(USD\)/],
      [{ valueType: "identifier", value: "sc-domain:x" }, null],
      [{ valueType: "text", value: "Pro" }, null],
      [{ valueType: "boolean", value: true }, null],
      [{ valueType: "json", value: { tier: "pro" } }, null],
      [{ valueType: "table", value: SAMPLE_TABLE, valueText: "a — 1 clicks; b — 2 clicks" }, null],
    ];
    for (const [overrides, typeLine] of cases) {
      const block = formatMetricBlock(metric(overrides));
      const labels = block
        .split("\n")
        .slice(1)
        .map((line) => /^- \*\*(\w[\w ]*):\*\*/.exec(line)?.[1]);
      const expected = ["Value", typeLine ? "Type" : null, "Period", "As of", "Meaning", "Hydrated", "Source"]
        .filter(Boolean);
      assert.deepEqual(labels, expected, `${overrides.valueType}: ${block}`);
      if (typeLine) assert.match(block, typeLine);
      assert.match(block, /^### Fact \(`fact`\)/);
    }
    const ratio = formatMetricBlock(metric({ valueType: "ratio", value: 0.004287 }));
    assert.match(ratio, /- \*\*Value:\*\* 0\.004287 \(0\.43%\)/);
    const table = formatMetricBlock(
      metric({ valueType: "table", value: SAMPLE_TABLE, valueText: "a — 1 clicks; b — 2 clicks" }),
    );
    assert.match(table, /- \*\*Value:\*\* a — 1 clicks; b — 2 clicks/);
  });
});
