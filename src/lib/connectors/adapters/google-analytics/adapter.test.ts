/**
 * Google Analytics adapter against a scripted fake fetch (never the real API).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ANALYTICS_READONLY_SCOPE,
  CHOOSE_PROPERTY,
  googleAnalyticsConnector,
} from "@/lib/connectors/adapters/google-analytics/adapter";
import {
  apiDisabledMessage,
  INVALID_PROPERTY,
  PROPERTY_NOT_FOUND,
  PROPERTY_NOT_VISIBLE,
  REPORT_REFUSED,
  SCOPE_NOT_GRANTED,
} from "@/lib/connectors/adapters/google-analytics/api";
import { ConnectorError } from "@/lib/connectors/errors";
import { validateConnectorFacts } from "@/lib/connectors/facts";
import { defineConnector } from "@/lib/connectors/registry";
import { fakeContext, fakeFetch, type FakeRoute } from "@/lib/connectors/testing";
import type { ConnectorFactWrite, OAuth2AuthSpec } from "@/lib/connectors/types";
import type { FactTable } from "@/lib/facts/value-types";

const PROPERTY = "properties/123456789";
const RANGE = { start: "2026-11-09", end: "2026-12-06" };
const TOKEN = "ya29.secret-access-token-456";
const signal = new AbortController().signal;

const SUMMARIES: FakeRoute = {
  match: "/accountSummaries",
  json: {
    accountSummaries: [
      {
        displayName: "Acme",
        propertySummaries: [
          { property: PROPERTY, displayName: "acme.com" },
          { property: "not-a-property", displayName: "junk" },
        ],
      },
    ],
  },
};

type ReportBody = {
  dimensions?: { name: string }[];
  metrics: { name: string }[];
  limit?: string;
};

function header(names: string[]) {
  return names.map((name) => ({ name }));
}

/** Fake runReport: totals + channel/landing page/source breakdowns. */
function reports(input: {
  totals?: Record<string, number> | null;
  channels?: Array<[string, number]>;
  channelRowCount?: number;
  thresholded?: boolean;
  status?: number;
}): FakeRoute {
  return {
    match: `${PROPERTY}:runReport`,
    method: "POST",
    status: input.status,
    json: (_url: string, init?: RequestInit) => {
      if (input.status) return { error: { message: "leaky provider text" } };
      const b = JSON.parse(String(init?.body)) as ReportBody;
      const metrics = b.metrics.map((m) => m.name);
      const metadata = { timeZone: "Europe/Amsterdam", subjectToThresholding: input.thresholded ?? false };
      const dim = b.dimensions?.[0]?.name;
      if (!dim) {
        if (input.totals === null) return { metricHeaders: header(metrics), rowCount: 0, metadata };
        const t = input.totals ?? {};
        return {
          metricHeaders: header(metrics),
          rows: [{ metricValues: metrics.map((m) => ({ value: String(t[m] ?? 0) })) }],
          rowCount: 1,
          metadata,
        };
      }
      const source: Array<[string, number]> =
        dim === "sessionDefaultChannelGroup"
          ? (input.channels ?? [])
          : Array.from({ length: 15 }, (_, i) => [`${dim}-${i}`, 100 - i]);
      const limit = Number(b.limit ?? 10000);
      const rows = source.slice(0, limit).map(([key, sessions]) => ({
        dimensionValues: [{ value: key }],
        metricValues: metrics.map((m) => ({ value: String(m === "sessions" ? sessions : 1) })),
      }));
      return {
        metricHeaders: header(metrics),
        rows,
        rowCount:
          dim === "sessionDefaultChannelGroup" ? (input.channelRowCount ?? source.length) : source.length,
        metadata,
      };
    },
  };
}

function byKey(facts: ConnectorFactWrite[]) {
  return new Map(facts.map((f) => [f.key, f]));
}

async function sync(routes: FakeRoute[], config: Record<string, unknown> = { property: PROPERTY }) {
  const fetch = fakeFetch(routes);
  const ctx = fakeContext({ fetch, accessToken: TOKEN, config, connectorKey: "google-analytics" });
  const result = await googleAnalyticsConnector.sync(ctx, { range: RANGE, signal });
  return { result, fetch };
}

describe("google analytics adapter", () => {
  it("passes defineConnector and asks only for analytics.readonly", () => {
    assert.doesNotThrow(() => defineConnector(googleAnalyticsConnector));
    const auth = googleAnalyticsConnector.auth as OAuth2AuthSpec;
    assert.deepEqual(auth.scopes, { read: [ANALYTICS_READONLY_SCOPE] });
    assert.equal(auth.scopes.write, undefined);
  });

  it("writes totals, rates, organic sessions and top lists", async () => {
    const { result, fetch } = await sync([
      SUMMARIES,
      reports({
        totals: {
          sessions: 1200,
          totalUsers: 900,
          newUsers: 600,
          screenPageViews: 3400,
          engagedSessions: 700,
          engagementRate: 0.5833,
          bounceRate: 0.4167,
          averageSessionDuration: 87.5,
          keyEvents: 42,
        },
        channels: [
          ["Organic Search", 500],
          ["Direct", 400],
          ["Referral", 300],
        ],
      }),
    ]);
    assert.deepEqual(validateConnectorFacts(googleAnalyticsConnector, result.facts), []);
    assert.ok(result.facts.length <= 25);
    // Every fact declares its data type.
    assert.deepEqual(
      Object.fromEntries(result.facts.map((f) => [f.key, f.valueType])),
      {
        ga4_property: "identifier",
        ga4_sessions_28d: "count",
        ga4_users_28d: "count",
        ga4_new_users_28d: "count",
        ga4_pageviews_28d: "count",
        ga4_engaged_sessions_28d: "count",
        ga4_key_events_28d: "number",
        ga4_engagement_rate_28d: "ratio",
        ga4_bounce_rate_28d: "ratio",
        ga4_avg_session_duration_28d: "duration",
        ga4_organic_sessions_28d: "count",
        ga4_top_channels_28d: "table",
        ga4_top_landing_pages_28d: "table",
        ga4_top_sources_28d: "table",
      },
    );
    const facts = byKey(result.facts);
    assert.equal(facts.get("ga4_property")?.value, `acme.com (${PROPERTY})`);
    assert.equal(facts.get("ga4_sessions_28d")?.value, 1200);
    assert.equal(facts.get("ga4_users_28d")?.value, 900);
    assert.equal(facts.get("ga4_key_events_28d")?.value, 42);
    assert.equal(facts.get("ga4_engagement_rate_28d")?.value, 0.5833);
    assert.equal(facts.get("ga4_avg_session_duration_28d")?.value, 87.5);
    assert.equal(facts.get("ga4_organic_sessions_28d")?.value, 500);
    assert.match(String(facts.get("ga4_top_channels_28d")?.valueText), /^Organic Search — 500 sessions/);
    assert.equal(String(facts.get("ga4_top_landing_pages_28d")?.valueText).split("; ").length, 10);
    const channels = facts.get("ga4_top_channels_28d")?.value as FactTable;
    assert.deepEqual(
      channels.columns.map((c) => [c.key, c.type]),
      [
        ["channel", "identifier"],
        ["sessions", "count"],
        ["engaged_sessions", "count"],
        ["key_events", "number"],
      ],
    );
    assert.deepEqual(channels.rows[0], {
      channel: "Organic Search",
      sessions: 500,
      engaged_sessions: 1,
      key_events: 1,
    });
    const landing = facts.get("ga4_top_landing_pages_28d")?.value as FactTable;
    assert.deepEqual(
      landing.columns.map((c) => c.type),
      ["identifier", "count", "ratio", "number"],
    );
    assert.equal(landing.rows.length, 10);
    assert.equal(
      (facts.get("ga4_top_sources_28d")?.value as FactTable).columns[0]!.key,
      "source_medium",
    );
    for (const f of result.facts) {
      assert.equal(f.periodStart, RANGE.start);
      assert.equal(f.periodEnd, RANGE.end);
    }
    assert.deepEqual(result.tags, {
      property: PROPERTY,
      window_days: "28",
      time_zone: "Europe/Amsterdam",
    });
    // Bearer token on every call, never in facts.
    for (const call of fetch.calls) {
      assert.equal(new Headers(call.init?.headers).get("authorization"), `Bearer ${TOKEN}`);
    }
    assert.ok(!JSON.stringify(result).includes(TOKEN));
  });

  it("writes zeros but no rates when there was no traffic", async () => {
    const { result } = await sync([SUMMARIES, reports({ totals: null, channels: [] })]);
    const facts = byKey(result.facts);
    assert.equal(facts.get("ga4_sessions_28d")?.value, 0);
    assert.equal(facts.has("ga4_engagement_rate_28d"), false);
    assert.equal(facts.has("ga4_bounce_rate_28d"), false);
    assert.equal(facts.get("ga4_organic_sessions_28d")?.value, 0);
    assert.equal(facts.get("ga4_top_channels_28d")?.valueText, "None in period");
    assert.deepEqual((facts.get("ga4_top_channels_28d")?.value as FactTable).rows, []);
    assert.deepEqual(validateConnectorFacts(googleAnalyticsConnector, result.facts), []);
  });

  it("skips organic sessions when the channel breakdown is incomplete", async () => {
    const { result } = await sync([
      SUMMARIES,
      reports({ totals: { sessions: 10 }, channels: [["Direct", 10]], channelRowCount: 80 }),
    ]);
    assert.equal(byKey(result.facts).has("ga4_organic_sessions_28d"), false);
  });

  it("tags thresholded data", async () => {
    const { result } = await sync([SUMMARIES, reports({ totals: { sessions: 5 }, thresholded: true })]);
    assert.equal(result.tags?.thresholded, "true");
  });

  it("needs a property", async () => {
    await assert.rejects(sync([SUMMARIES], {}), (e: unknown) =>
      e instanceof ConnectorError && e.code === "config" && e.safeMessage === CHOOSE_PROPERTY,
    );
  });

  it("rejects a property the account can't see", async () => {
    await assert.rejects(sync([SUMMARIES], { property: "properties/999" }), (e: unknown) =>
      e instanceof ConnectorError &&
      e.code === "config" &&
      e.safeMessage === PROPERTY_NOT_VISIBLE &&
      e.detail === "Selected property is not in accountSummaries",
    );
  });

  it("rejects a malformed saved property without calling Google", async () => {
    const fetch = fakeFetch([SUMMARIES]);
    const ctx = fakeContext({ fetch, config: { property: "G-ABC123" }, connectorKey: "google-analytics" });
    await assert.rejects(googleAnalyticsConnector.sync(ctx, { range: RANGE, signal }), (e: unknown) =>
      e instanceof ConnectorError && e.code === "config" && e.safeMessage === INVALID_PROPERTY,
    );
    assert.equal(fetch.calls.length, 0);
  });

  it("maps a 403 on runReport to config and 401 to auth", async () => {
    await assert.rejects(sync([SUMMARIES, reports({ status: 403 })]), (e: unknown) =>
      e instanceof ConnectorError &&
      e.code === "config" &&
      e.safeMessage === REPORT_REFUSED &&
      e.detail === "POST runReport failed (403)",
    );
    await assert.rejects(sync([{ ...SUMMARIES, status: 401 }]), (e: unknown) =>
      e instanceof ConnectorError && e.code === "auth",
    );
  });

  /** A Google-style error body with provider text that must never leak. */
  function googleError(status: number, code: string, reason?: string): FakeRoute["json"] {
    return {
      error: {
        code: status,
        message: "leaky provider text: Google Analytics Data API has not been used in project 1234",
        status: code,
        details: reason
          ? [
              { "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason, domain: "googleapis.com" },
              { "@type": "type.googleapis.com/google.rpc.Help", links: [{ url: "https://leaky.example" }] },
            ]
          : [],
      },
    };
  }

  function noLeak(e: ConnectorError) {
    return !`${e.safeMessage} ${e.detail}`.includes("leaky");
  }

  it("names the Data API when runReport is SERVICE_DISABLED", async () => {
    const disabled: FakeRoute = {
      match: ":runReport",
      method: "POST",
      status: 403,
      json: googleError(403, "PERMISSION_DENIED", "SERVICE_DISABLED"),
    };
    await assert.rejects(sync([SUMMARIES, disabled]), (e: unknown) =>
      e instanceof ConnectorError &&
      e.code === "config" &&
      e.safeMessage === apiDisabledMessage("Data") &&
      e.detail === "POST runReport failed (403 SERVICE_DISABLED)" &&
      noLeak(e),
    );
  });

  it("names the Admin API when accountSummaries is SERVICE_DISABLED (not 'Reconnect required')", async () => {
    const disabled: FakeRoute = {
      ...SUMMARIES,
      status: 403,
      json: googleError(403, "PERMISSION_DENIED", "SERVICE_DISABLED"),
    };
    await assert.rejects(sync([disabled]), (e: unknown) =>
      e instanceof ConnectorError &&
      e.code === "config" &&
      e.safeMessage === apiDisabledMessage("Admin") &&
      e.detail === "GET accountSummaries failed (403 SERVICE_DISABLED)" &&
      noLeak(e),
    );
    // The connection test and settings form show the same message.
    const ctx = fakeContext({ fetch: fakeFetch([disabled]) });
    assert.deepEqual(await googleAnalyticsConnector.test(ctx), {
      ok: false,
      error: { code: "config", message: apiDisabledMessage("Admin") },
    });
  });

  it("maps an insufficient scope to auth", async () => {
    const scope: FakeRoute = {
      match: ":runReport",
      method: "POST",
      status: 403,
      json: googleError(403, "PERMISSION_DENIED", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"),
    };
    await assert.rejects(sync([SUMMARIES, scope]), (e: unknown) =>
      e instanceof ConnectorError &&
      e.code === "auth" &&
      e.safeMessage === SCOPE_NOT_GRANTED &&
      e.detail === "POST runReport failed (403 ACCESS_TOKEN_SCOPE_INSUFFICIENT)",
    );
  });

  it("maps PERMISSION_DENIED and 404 on runReport to distinct messages", async () => {
    const denied: FakeRoute = {
      match: ":runReport",
      method: "POST",
      status: 403,
      json: googleError(403, "PERMISSION_DENIED"),
    };
    await assert.rejects(sync([SUMMARIES, denied]), (e: unknown) =>
      e instanceof ConnectorError &&
      e.code === "config" &&
      e.safeMessage === REPORT_REFUSED &&
      e.detail === "POST runReport failed (403 PERMISSION_DENIED)" &&
      noLeak(e),
    );
    const missing: FakeRoute = {
      match: ":runReport",
      method: "POST",
      status: 404,
      json: googleError(404, "NOT_FOUND"),
    };
    await assert.rejects(sync([SUMMARIES, missing]), (e: unknown) =>
      e instanceof ConnectorError &&
      e.code === "config" &&
      e.safeMessage === PROPERTY_NOT_FOUND &&
      e.detail === "POST runReport failed (404 NOT_FOUND)",
    );
    // An unknown reason or status is dropped, not echoed.
    const odd: FakeRoute = {
      match: ":runReport",
      method: "POST",
      status: 403,
      json: googleError(403, "leaky_STATUS", "leaky_REASON"),
    };
    await assert.rejects(sync([SUMMARIES, odd]), (e: unknown) =>
      e instanceof ConnectorError && e.detail === "POST runReport failed (403)" && noLeak(e),
    );
  });

  it("reconcile drops a saved property the reconnected account can't see", async () => {
    const reconcile = googleAnalyticsConnector.settings!.reconcile!;
    const fetch = fakeFetch([SUMMARIES]);
    // Still visible → keep the config.
    assert.equal(
      await reconcile(fakeContext({ fetch, config: { property: PROPERTY, windowDays: 7 } })),
      null,
    );
    // No property saved → nothing to do, no API call.
    const idle = fakeFetch([SUMMARIES]);
    assert.equal(await reconcile(fakeContext({ fetch: idle, config: { windowDays: 7 } })), null);
    assert.equal(idle.calls.length, 0);
    // Not visible to the new account → property dropped, window kept.
    const next = await reconcile(
      fakeContext({
        fetch,
        config: { property: "properties/999", propertyName: "old.example", windowDays: 7 },
      }),
    );
    assert.deepEqual(next, { windowDays: 7 });
    // …so the next sync asks for a property instead of failing with no access.
    await assert.rejects(sync([SUMMARIES], next!), (e: unknown) =>
      e instanceof ConnectorError && e.code === "config" && e.safeMessage === CHOOSE_PROPERTY,
    );
  });

  it("settings flag a saved property the account can't see", async () => {
    const ctx = fakeContext({ fetch: fakeFetch([SUMMARIES]), config: { property: "properties/999" } });
    const [field] = await googleAnalyticsConnector.settings!.describe(ctx);
    assert.equal(field.value, "");
    assert.match(String(field.help), /isn't visible to the connected Google account/);
  });

  it("retries on 429 and 5xx", async () => {
    await assert.rejects(sync([SUMMARIES, reports({ status: 429 })]), (e: unknown) =>
      e instanceof ConnectorError && e.code === "rate_limited",
    );
    await assert.rejects(sync([SUMMARIES, reports({ status: 503 })]), (e: unknown) =>
      e instanceof ConnectorError && e.code === "transient",
    );
  });

  it("fails on a malformed metric value", async () => {
    const bad: FakeRoute = {
      match: ":runReport",
      method: "POST",
      json: { metricHeaders: [{ name: "sessions" }], rows: [{ metricValues: [{ value: "lots" }] }] },
    };
    await assert.rejects(sync([SUMMARIES, bad]), (e: unknown) =>
      e instanceof ConnectorError && e.code === "permanent",
    );
  });

  it("settings list properties and validate against the live list", async () => {
    const ctx = fakeContext({ fetch: fakeFetch([SUMMARIES]), config: {} });
    const fields = await googleAnalyticsConnector.settings!.describe(ctx);
    assert.deepEqual(
      fields[0].options.map((o) => o.value),
      [PROPERTY],
    );
    assert.deepEqual(
      await googleAnalyticsConnector.settings!.validate(ctx, { property: PROPERTY, windowDays: "7" }),
      { property: PROPERTY, propertyName: "acme.com", windowDays: 7 },
    );
    await assert.rejects(
      googleAnalyticsConnector.settings!.validate(ctx, { property: "properties/1", windowDays: "7" }),
      (e: unknown) => e instanceof ConnectorError && e.code === "config",
    );
    await assert.rejects(
      googleAnalyticsConnector.settings!.validate(ctx, { property: PROPERTY, windowDays: "30" }),
      (e: unknown) => e instanceof ConnectorError && e.code === "config",
    );
  });
});
