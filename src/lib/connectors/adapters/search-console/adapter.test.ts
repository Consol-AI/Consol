/**
 * Search Console adapter against a scripted fake fetch (never the real API).
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHOOSE_PROPERTY,
  createSearchConsoleConnector,
  rangeDays,
  searchConsoleConnector,
  WEBMASTERS_READONLY_SCOPE,
} from "@/lib/connectors/adapters/search-console/adapter";
import { NO_PROPERTY_ACCESS } from "@/lib/connectors/adapters/search-console/api";
import { ConnectorError } from "@/lib/connectors/errors";
import { validateConnectorFacts } from "@/lib/connectors/facts";
import { buildConnectorAuthorizeUrl } from "@/lib/connectors/oauth";
import { defineConnector } from "@/lib/connectors/registry";
import { fakeContext, fakeFetch, type FakeRoute } from "@/lib/connectors/testing";
import type { ConnectorFactWrite, OAuth2AuthSpec } from "@/lib/connectors/types";
import type { FactTable } from "@/lib/facts/value-types";

const PROPERTY = "sc-domain:example.com";
const RANGE = { start: "2026-11-07", end: "2026-12-04" };
const TOKEN = "ya29.secret-access-token-123";
const signal = new AbortController().signal;

const SITES: FakeRoute = {
  match: /\/webmasters\/v3\/sites$/,
  json: {
    siteEntry: [
      { siteUrl: PROPERTY, permissionLevel: "siteOwner" },
      { siteUrl: "https://unverified.example/", permissionLevel: "siteUnverifiedUser" },
    ],
  },
};

type QueryBody = {
  dimensions?: string[];
  rowLimit?: number;
  startRow?: number;
  dataState?: string;
  startDate: string;
  endDate: string;
};

function body(init?: RequestInit): QueryBody {
  return JSON.parse(String(init?.body ?? "{}")) as QueryBody;
}

function row(key: string, clicks: number, impressions = clicks * 10) {
  return { keys: [key], clicks, impressions, ctr: clicks / impressions, position: 4.2 };
}

/** Fake Search Analytics: totals row + `n` query rows + `n` page rows, paged. */
function analytics(input: {
  totals?: { clicks: number; impressions: number; ctr: number; position: number } | null;
  queries?: number;
  pages?: number;
}): FakeRoute {
  const make = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => row(`${prefix}${i}`, n - i));
  const all = {
    query: make("query ", input.queries ?? 0),
    page: make("https://example.com/p", input.pages ?? 0),
  };
  return {
    match: "/searchAnalytics/query",
    method: "POST",
    json: (_url: string, init?: RequestInit) => {
      const b = body(init);
      const dim = b.dimensions?.[0] as "query" | "page" | undefined;
      if (!dim) return input.totals === null ? {} : { rows: [input.totals] };
      const start = b.startRow ?? 0;
      const rows = all[dim].slice(start, start + (b.rowLimit ?? 1000));
      return rows.length ? { rows } : {};
    },
  };
}

function byKey(facts: ConnectorFactWrite[]): Map<string, ConnectorFactWrite> {
  return new Map(facts.map((f) => [f.key, f]));
}

describe("search console adapter: definition", () => {
  it("passes framework validation and requests only webmasters.readonly", () => {
    assert.doesNotThrow(() => defineConnector(searchConsoleConnector));
    assert.equal(searchConsoleConnector.key, "search-console");
    assert.equal(searchConsoleConnector.factKeyPrefix, "gsc_");
    const auth = searchConsoleConnector.auth as OAuth2AuthSpec;
    assert.equal(auth.kind, "oauth2");
    assert.deepEqual(auth.scopes.read, [WEBMASTERS_READONLY_SCOPE]);
    assert.equal(auth.scopes.write, undefined);

    const url = new URL(
      buildConnectorAuthorizeUrl({
        auth,
        clientId: "cid",
        redirectUri: "https://consol.app/api/connectors/search-console/oauth/callback",
        state: "s",
        mode: "read",
      }),
    );
    assert.equal(url.searchParams.get("scope"), WEBMASTERS_READONLY_SCOPE);
    assert.equal(url.searchParams.get("include_granted_scopes"), null);
    assert.equal(url.searchParams.get("access_type"), "offline");
    assert.equal(url.searchParams.get("prompt"), "consent");
  });

  it("uses a daily UTC schedule with 7/28/90-day windows and a 3-day lag", () => {
    const d = searchConsoleConnector.defaults;
    assert.equal(d.scheduleCron, "0 6 * * *");
    assert.equal(d.scheduleTimezone, "UTC");
    assert.equal(d.staleAfterMs, 36 * 60 * 60 * 1000);
    assert.deepEqual(d.windowOptions, [7, 28, 90]);
    assert.equal(d.syncWindowDays, 28);
    assert.equal(d.expectedDataLagDays, 3);
  });

  it("labels the account without identity scopes", async () => {
    const auth = searchConsoleConnector.auth as OAuth2AuthSpec;
    const account = await auth.describeAccount({
      accessToken: TOKEN,
      token: { access_token: TOKEN },
      fetch: fakeFetch([SITES]),
    });
    assert.equal(account.label, "Google account · 1 Search Console property");
    assert.ok(!account.label.includes(TOKEN));
  });
});

describe("search console adapter: auth failure", () => {
  it("test() maps 401 on sites.list to auth with fixed wording", async () => {
    const result = await searchConsoleConnector.test(
      fakeContext({ fetch: fakeFetch([{ ...SITES, status: 401, json: { error: { message: `bad ${TOKEN}` } } }]) }),
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.error.code, "auth");
      assert.equal(result.error.message, "Reconnect required");
    }
  });

  it("sync() fails with auth on a 401 and never calls Search Analytics", async () => {
    const fetch = fakeFetch([{ ...SITES, status: 401 }, analytics({ totals: null })]);
    await assert.rejects(
      () =>
        searchConsoleConnector.sync(fakeContext({ fetch, config: { property: PROPERTY } }), {
          range: RANGE,
          signal,
        }),
      (e: unknown) => e instanceof ConnectorError && e.code === "auth" && !e.message.includes(TOKEN),
    );
    assert.ok(fetch.calls.every((c) => !c.url.includes("searchAnalytics")));
  });

  it("sync() surfaces a failed token refresh as auth", async () => {
    const ctx = fakeContext({ fetch: fakeFetch([SITES]), config: { property: PROPERTY } });
    ctx.getAccessToken = async () => {
      throw new ConnectorError("auth", { detail: "Token refresh failed (400 invalid_grant)" });
    };
    await assert.rejects(
      () => searchConsoleConnector.sync(ctx, { range: RANGE, signal }),
      (e: unknown) => e instanceof ConnectorError && e.code === "auth",
    );
  });
});

describe("search console adapter: setup and property access", () => {
  it("requires a property", async () => {
    await assert.rejects(
      () => searchConsoleConnector.sync(fakeContext({ fetch: fakeFetch([SITES]) }), { range: RANGE, signal }),
      (e: unknown) => e instanceof ConnectorError && e.code === "config" && e.safeMessage === CHOOSE_PROPERTY,
    );
  });

  it("rejects a property that is missing or unverified", async () => {
    for (const property of ["sc-domain:gone.example", "https://unverified.example/"]) {
      await assert.rejects(
        () =>
          searchConsoleConnector.sync(fakeContext({ fetch: fakeFetch([SITES]), config: { property } }), {
            range: RANGE,
            signal,
          }),
        (e: unknown) =>
          e instanceof ConnectorError && e.code === "config" && e.safeMessage === NO_PROPERTY_ACCESS,
      );
    }
  });

  it("treats a 403 on searchAnalytics.query as lost property access, not reconnect", async () => {
    const fetch = fakeFetch([SITES, { match: "/searchAnalytics/query", method: "POST", status: 403 }]);
    await assert.rejects(
      () =>
        searchConsoleConnector.sync(fakeContext({ fetch, config: { property: PROPERTY } }), {
          range: RANGE,
          signal,
        }),
      (e: unknown) =>
        e instanceof ConnectorError && e.code === "config" && e.safeMessage === NO_PROPERTY_ACCESS,
    );
  });

  it("maps 429 and 5xx to retryable codes", async () => {
    for (const [status, code] of [
      [429, "rate_limited"],
      [503, "transient"],
    ] as const) {
      const fetch = fakeFetch([SITES, { match: "/searchAnalytics/query", method: "POST", status }]);
      await assert.rejects(
        () =>
          searchConsoleConnector.sync(fakeContext({ fetch, config: { property: PROPERTY } }), {
            range: RANGE,
            signal,
          }),
        (e: unknown) => e instanceof ConnectorError && e.code === code,
      );
    }
  });

  it("settings list verified properties and the three windows", async () => {
    const settings = searchConsoleConnector.settings!;
    const fields = await settings.describe(
      fakeContext({ fetch: fakeFetch([SITES]), config: { property: PROPERTY, windowDays: 90 } }),
    );
    const property = fields.find((f) => f.name === "property")!;
    assert.deepEqual(property.options.map((o) => o.value), [PROPERTY]);
    assert.equal(property.value, PROPERTY);
    const window = fields.find((f) => f.name === "windowDays")!;
    assert.deepEqual(window.options.map((o) => o.value), ["7", "28", "90"]);
    assert.equal(window.value, "90");
  });

  it("settings validation re-checks the live property list and the window", async () => {
    const settings = searchConsoleConnector.settings!;
    const ctx = fakeContext({ fetch: fakeFetch([SITES]) });
    assert.deepEqual(await settings.validate(ctx, { property: PROPERTY, windowDays: "7" }), {
      property: PROPERTY,
      windowDays: 7,
    });
    await assert.rejects(
      () => settings.validate(ctx, { property: "sc-domain:other.example", windowDays: "28" }),
      (e: unknown) => e instanceof ConnectorError && e.code === "config",
    );
    await assert.rejects(
      () => settings.validate(ctx, { property: PROPERTY, windowDays: "30" }),
      (e: unknown) => e instanceof ConnectorError && e.code === "config",
    );
  });
});

describe("search console adapter: sync", () => {
  it("writes tagged facts with API values exactly as returned", async () => {
    const totals = { clicks: 1234, impressions: 56789, ctr: 0.021729912, position: 11.873 };
    const fetch = fakeFetch([SITES, analytics({ totals, queries: 12, pages: 3 })]);
    const result = await searchConsoleConnector.sync(
      fakeContext({ fetch, accessToken: TOKEN, config: { property: PROPERTY } }),
      { range: RANGE, signal },
    );

    assert.deepEqual(validateConnectorFacts(searchConsoleConnector, result.facts), []);
    assert.ok(result.facts.length <= 25);
    for (const fact of result.facts) {
      assert.ok(fact.key.startsWith("gsc_"));
      assert.equal(fact.periodStart, RANGE.start);
      assert.equal(fact.periodEnd, RANGE.end);
      assert.ok(!JSON.stringify(fact).includes(TOKEN));
    }
    assert.deepEqual(result.tags, { property: PROPERTY, window_days: "28" });
    assert.equal(result.dataThrough, RANGE.end);

    const facts = byKey(result.facts);
    assert.equal(facts.get("gsc_property")?.value, PROPERTY);
    // Totals from the dimensionless query, not summed rows.
    assert.equal(facts.get("gsc_clicks_28d")?.value, 1234);
    assert.equal(facts.get("gsc_impressions_28d")?.value, 56789);
    // Not recalculated or rounded.
    assert.equal(facts.get("gsc_ctr_28d")?.value, 0.021729912);
    assert.equal(facts.get("gsc_avg_position_28d")?.value, 11.873);
    assert.equal(facts.get("gsc_queries_count_28d")?.value, 12);
    assert.equal(facts.get("gsc_pages_count_28d")?.value, 3);
    // Prompt text keeps today's "; "-joined format.
    const top = String(facts.get("gsc_top_queries_28d")?.valueText);
    assert.match(top, /^query 0 — 12 clicks, 120 impr, CTR 0\.1, pos 4\.2; query 1 — 11 clicks/);
    assert.equal(top.split("; ").length, 10);

    // Every fact declares its data type.
    assert.deepEqual(
      Object.fromEntries(result.facts.map((f) => [f.key, f.valueType])),
      {
        gsc_property: "identifier",
        gsc_clicks_28d: "count",
        gsc_impressions_28d: "count",
        gsc_ctr_28d: "ratio",
        gsc_avg_position_28d: "rank",
        gsc_queries_count_28d: "count",
        gsc_pages_count_28d: "count",
        gsc_top_queries_28d: "table",
        gsc_top_pages_28d: "table",
      },
    );

    // Breakdowns are typed tables with the API's numbers, unrounded.
    const table = facts.get("gsc_top_queries_28d")?.value as FactTable;
    assert.deepEqual(
      table.columns.map((c) => [c.key, c.type]),
      [
        ["query", "identifier"],
        ["clicks", "count"],
        ["impressions", "count"],
        ["ctr", "ratio"],
        ["position", "rank"],
      ],
    );
    assert.equal(table.rows.length, 10);
    assert.equal(table.complete, true);
    const { keys: _keys, ...apiRow } = row("query 0", 12);
    void _keys;
    assert.deepEqual(table.rows[0], { query: "query 0", ...apiRow });
    const pagesTable = facts.get("gsc_top_pages_28d")?.value as FactTable;
    assert.equal(pagesTable.columns[0]!.key, "page");
    assert.equal(pagesTable.rows.length, 3);

    // One totals query + one page per dimension, all final data, all read-only.
    const queries = fetch.calls.filter((c) => c.url.includes("searchAnalytics"));
    assert.equal(queries.length, 3);
    for (const call of queries) {
      const b = body(call.init);
      assert.equal(b.dataState, "final");
      assert.equal(b.startDate, RANGE.start);
      assert.equal(b.endDate, RANGE.end);
    }
    assert.equal(body(queries[0]!.init).dimensions, undefined);
    assert.ok(
      fetch.calls.every((c) => ["GET", "POST"].includes((c.init?.method ?? "GET").toUpperCase())),
    );
    assert.equal(
      fetch.calls.find((c) => c.url.includes(encodeURIComponent(PROPERTY))) !== undefined,
      true,
      "property is URL-encoded in the path",
    );
  });

  it("empty results: zeros for totals and counts, no CTR or position", async () => {
    const fetch = fakeFetch([SITES, analytics({ totals: null })]);
    const result = await searchConsoleConnector.sync(
      fakeContext({ fetch, config: { property: PROPERTY } }),
      { range: RANGE, signal },
    );
    assert.deepEqual(validateConnectorFacts(searchConsoleConnector, result.facts), []);
    const facts = byKey(result.facts);
    assert.equal(facts.get("gsc_clicks_28d")?.value, 0);
    assert.equal(facts.get("gsc_impressions_28d")?.value, 0);
    assert.equal(facts.get("gsc_queries_count_28d")?.value, 0);
    assert.equal(facts.get("gsc_pages_count_28d")?.value, 0);
    assert.equal(facts.has("gsc_ctr_28d"), false, "no invented CTR");
    assert.equal(facts.has("gsc_avg_position_28d"), false, "no invented position");
    assert.equal(facts.get("gsc_top_queries_28d")?.valueText, "None in period");
    assert.equal(facts.get("gsc_top_pages_28d")?.valueText, "None in period");
    assert.deepEqual((facts.get("gsc_top_pages_28d")?.value as FactTable).rows, []);
  });

  it("paginates until a short page", async () => {
    const adapter = createSearchConsoleConnector({ rowLimit: 5, maxPages: 4 });
    const fetch = fakeFetch([
      SITES,
      analytics({ totals: { clicks: 99, impressions: 990, ctr: 0.1, position: 3 }, queries: 12, pages: 10 }),
    ]);
    const result = await adapter.sync(fakeContext({ fetch, config: { property: PROPERTY } }), {
      range: RANGE,
      signal,
    });
    const facts = byKey(result.facts);
    assert.equal(facts.get("gsc_queries_count_28d")?.value, 12);
    assert.equal(facts.get("gsc_pages_count_28d")?.value, 10);

    const pages = (dim: string) =>
      fetch.calls
        .map((c) => (c.url.includes("searchAnalytics") ? body(c.init) : null))
        .filter((b): b is QueryBody => b?.dimensions?.[0] === dim)
        .map((b) => [b.startRow, b.rowLimit]);
    // 12 rows in pages of 5: 5, 5, 2 (short) → stop.
    assert.deepEqual(pages("query"), [
      [0, 5],
      [5, 5],
      [10, 5],
    ]);
    // 10 rows: 5, 5, then an empty page confirms the end.
    assert.deepEqual(pages("page"), [
      [0, 5],
      [5, 5],
      [10, 5],
    ]);
  });

  it("stops at the page cap and leaves out counts instead of estimating", async () => {
    const adapter = createSearchConsoleConnector({ rowLimit: 5, maxPages: 2 });
    const fetch = fakeFetch([
      SITES,
      analytics({ totals: { clicks: 99, impressions: 990, ctr: 0.1, position: 3 }, queries: 30, pages: 4 }),
    ]);
    const result = await adapter.sync(fakeContext({ fetch, config: { property: PROPERTY } }), {
      range: RANGE,
      signal,
    });
    const facts = byKey(result.facts);
    assert.equal(facts.has("gsc_queries_count_28d"), false);
    assert.equal(facts.get("gsc_pages_count_28d")?.value, 4);
    // Top list is still exact (rows come back sorted by clicks).
    assert.match(String(facts.get("gsc_top_queries_28d")?.valueText), /^query 0 — 30 clicks/);
    // The provider capped pagination: the table says so.
    assert.equal((facts.get("gsc_top_queries_28d")?.value as FactTable).complete, false);
    assert.deepEqual(validateConnectorFacts(adapter, result.facts), []);
    const queryCalls = fetch.calls.filter(
      (c) => c.url.includes("searchAnalytics") && body(c.init).dimensions?.[0] === "query",
    );
    assert.equal(queryCalls.length, 2);
  });

  it("names facts by the synced window", async () => {
    const range = { start: "2026-11-28", end: "2026-12-04" };
    assert.equal(rangeDays(range), 7);
    const result = await searchConsoleConnector.sync(
      fakeContext({ fetch: fakeFetch([SITES, analytics({ totals: null })]), config: { property: PROPERTY } }),
      { range, signal },
    );
    assert.ok(result.facts.some((f) => f.key === "gsc_clicks_7d"));
    assert.equal(result.tags?.window_days, "7");
  });

  it("fails rather than guessing when a row is malformed", async () => {
    const fetch = fakeFetch([
      SITES,
      { match: "/searchAnalytics/query", method: "POST", json: { rows: [{ clicks: "lots" }] } },
    ]);
    await assert.rejects(
      () =>
        searchConsoleConnector.sync(fakeContext({ fetch, config: { property: PROPERTY } }), {
          range: RANGE,
          signal,
        }),
      (e: unknown) => e instanceof ConnectorError && e.code === "permanent",
    );
  });
});
