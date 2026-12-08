/**
 * Template test — copy alongside your adapter. Uses the fake fetch harness,
 * so it never calls the real provider.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { templateConnector } from "@/lib/connectors/_template/adapter";
import { validateConnectorFacts } from "@/lib/connectors/facts";
import { fakeContext, fakeFetch } from "@/lib/connectors/testing";

describe("template connector", () => {
  it("test() passes with a valid key and maps 401 to auth", async () => {
    const ok = await templateConnector.test(
      fakeContext({ fetch: fakeFetch([{ match: "/me", json: { id: "acct" } }]) }),
    );
    assert.equal(ok.ok, true);

    const bad = await templateConnector.test(
      fakeContext({ fetch: fakeFetch([{ match: "/me", status: 401 }]) }),
    );
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.error.code, "auth");
  });

  it("sync() returns valid, prefixed aggregate facts for the range", async () => {
    const fetch = fakeFetch([
      { match: "/summary", json: { visits: 1200, conversions: 34, data_through: "2026-12-05" } },
    ]);
    const range = { start: "2026-11-08", end: "2026-12-05" };
    const result = await templateConnector.sync(fakeContext({ fetch }), {
      range,
      signal: new AbortController().signal,
    });
    assert.deepEqual(validateConnectorFacts(templateConnector, result.facts), []);
    assert.equal(result.facts[0]?.value, 1200);
    assert.equal(result.facts[0]?.valueType, "count");
    assert.equal(result.facts[0]?.periodStart, range.start);
    assert.equal(result.dataThrough, "2026-12-05");
    // Sync is read-only: one GET, no writes.
    assert.ok(fetch.calls.every((c) => (c.init?.method ?? "GET") === "GET"));
  });
});
