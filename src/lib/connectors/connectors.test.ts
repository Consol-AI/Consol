import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ConnectorConnection } from "@/lib/connectors/connections";
import { formatConnectorStatusContext } from "@/lib/connectors/context";
import {
  ConnectorError,
  connectorErrorFromResponse,
  toConnectorError,
} from "@/lib/connectors/errors";
import { sanitizeProvenanceTags, validateConnectorFacts } from "@/lib/connectors/facts";
import { deriveHealth, formatAge } from "@/lib/connectors/health";
import {
  buildConnectorAuthorizeUrl,
  connectorRedirectUri,
  legacyConnectorRedirectUri,
} from "@/lib/connectors/oauth";
import { redact } from "@/lib/connectors/redact";
import { defineConnector } from "@/lib/connectors/registry";
import {
  assertWriteAllowed,
  checkGrantedScopes,
  requestedScopes,
} from "@/lib/connectors/scopes";
import {
  assertStoredScopeAllowed,
  syncRangeFor,
  syncWindowDaysFor,
  userFacingSyncError,
} from "@/lib/connectors/sync";
import type { ConnectorFactWrite, OAuth2AuthSpec } from "@/lib/connectors/types";

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-12-07T12:00:00.000Z");

const adapter = {
  key: "fake",
  name: "Fake Source",
  auth: { kind: "api_key" as const, label: "API key" },
  defaults: { scheduleCron: "0 6 * * *", staleAfterMs: 36 * HOUR, syncWindowDays: 28 },
};

function connection(overrides: Partial<ConnectorConnection> = {}): ConnectorConnection {
  return {
    id: "con_1",
    organizationId: "org",
    connectorKey: "fake",
    status: "connected",
    authKind: "api_key",
    accessMode: "read",
    writeEnabledBy: null,
    writeEnabledAt: null,
    accountId: "acct",
    accountLabel: "acct@example.com",
    scope: "",
    config: {},
    scheduleCron: "0 6 * * *",
    scheduleTimezone: "UTC",
    syncEnabled: true,
    nextSyncAt: "2026-12-08T06:00:00.000Z",
    lastSyncAt: null,
    lastSuccessAt: null,
    dataThrough: null,
    lastErrorCode: null,
    lastError: "",
    consecutiveFailures: 0,
    createdBy: "u",
    createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

const oauth: OAuth2AuthSpec = {
  kind: "oauth2",
  authorizeUrl: "https://provider.example/authorize",
  tokenUrl: "https://provider.example/token",
  clientEnv: { id: "X_ID", secret: "X_SECRET" },
  scopes: { read: ["openid", "email", "read:stats"], write: ["write:stats"] },
  authorizeParams: { access_type: "offline", include_granted_scopes: "true" },
  describeAccount: async () => ({ id: "a", label: "a" }),
};

describe("deriveHealth", () => {
  it("is not_connected without a connection", () => {
    assert.equal(deriveHealth(null, adapter, NOW).state, "not_connected");
    assert.equal(
      deriveHealth(connection({ status: "disconnected" }), adapter, NOW).state,
      "not_connected",
    );
  });

  it("is stale when never synced", () => {
    const h = deriveHealth(connection(), adapter, NOW);
    assert.equal(h.state, "stale");
    assert.equal(h.ageText, null);
  });

  it("is connected within staleAfterMs and stale after it", () => {
    const fresh = deriveHealth(
      connection({ lastSuccessAt: new Date(NOW.getTime() - 5 * HOUR).toISOString() }),
      adapter,
      NOW,
    );
    assert.equal(fresh.state, "connected");
    assert.equal(fresh.ageText, "5 hours");

    const edge = deriveHealth(
      connection({ lastSuccessAt: new Date(NOW.getTime() - 36 * HOUR).toISOString() }),
      adapter,
      NOW,
    );
    assert.equal(edge.state, "connected");

    const old = deriveHealth(
      connection({ lastSuccessAt: new Date(NOW.getTime() - 72 * HOUR).toISOString() }),
      adapter,
      NOW,
    );
    assert.equal(old.state, "stale");
    assert.equal(old.ageText, "3 days");
  });

  it("does not treat provider data lag as stale", () => {
    const h = deriveHealth(
      connection({
        lastSuccessAt: new Date(NOW.getTime() - HOUR).toISOString(),
        dataThrough: "2026-12-04",
      }),
      adapter,
      NOW,
    );
    assert.equal(h.state, "connected");
    assert.equal(h.dataThrough, "2026-12-04");
  });

  it("is error on auth/config codes or 3 failures in a row", () => {
    const recent = new Date(NOW.getTime() - HOUR).toISOString();
    assert.equal(
      deriveHealth(
        connection({ lastSuccessAt: recent, lastErrorCode: "auth", lastError: "Reconnect required" }),
        adapter,
        NOW,
      ).state,
      "error",
    );
    assert.equal(
      deriveHealth(connection({ lastSuccessAt: recent, lastErrorCode: "config", lastError: "x" }), adapter, NOW).state,
      "error",
    );
    assert.equal(
      deriveHealth(
        connection({ lastSuccessAt: recent, lastErrorCode: "transient", lastError: "x", consecutiveFailures: 2 }),
        adapter,
        NOW,
      ).state,
      "connected",
    );
    assert.equal(
      deriveHealth(
        connection({ lastSuccessAt: recent, lastErrorCode: "transient", lastError: "x", consecutiveFailures: 3 }),
        adapter,
        NOW,
      ).state,
      "error",
    );
  });

  it("formats ages", () => {
    assert.equal(formatAge(10_000), "less than a minute");
    assert.equal(formatAge(60_000), "1 minute");
    assert.equal(formatAge(2 * HOUR), "2 hours");
    assert.equal(formatAge(25 * HOUR), "1 day");
  });
});

describe("Forge data sources context", () => {
  it("reports staleness, data age and errors", () => {
    const stale = deriveHealth(
      connection({
        lastSuccessAt: "2026-12-04T12:00:00.000Z",
        dataThrough: "2026-12-02",
        lastErrorCode: "auth",
        lastError: "Reconnect required",
      }),
      adapter,
      NOW,
    );
    const text = formatConnectorStatusContext([
      stale,
      deriveHealth(null, { ...adapter, key: "other", name: "Other" }, NOW),
    ]);
    assert.match(text, /## Data sources/);
    assert.match(text, /say how old the data is/);
    assert.match(
      text,
      /Fake Source — error: last successful sync 3 days ago \(2026-12-04 12:00 UTC\); data through 2026-12-02\. Error: Reconnect required\./,
    );
    assert.match(text, /Other — not connected/);
    assert.equal(formatConnectorStatusContext([]), "");
  });
});

describe("redact", () => {
  it("removes known secrets and credential shapes", () => {
    const secret = "sk_live_abcdef123456";
    const text = redact(
      `failed with key ${secret}; Authorization: Bearer ya29.tok-en; GET https://x.test/a?key=AIzaXYZ&q=1 {"access_token":"abc123"} https://u:p4ss@host/x`,
      [secret],
    );
    assert.doesNotMatch(text, /sk_live_abcdef123456/);
    assert.doesNotMatch(text, /ya29/);
    assert.doesNotMatch(text, /AIzaXYZ/);
    assert.doesNotMatch(text, /abc123/);
    assert.doesNotMatch(text, /p4ss/);
    assert.match(text, /q=1/);
  });

  it("ignores very short secrets", () => {
    assert.equal(redact("abc", ["abc"]), "abc");
  });
});

describe("scopes", () => {
  it("authorize URL requests read scopes only unless opted in", () => {
    const read = new URL(
      buildConnectorAuthorizeUrl({ auth: oauth, clientId: "cid", redirectUri: "https://app/cb", state: "s", mode: "read" }),
    );
    assert.equal(read.searchParams.get("scope"), "openid email read:stats");
    assert.equal(read.searchParams.get("include_granted_scopes"), null);
    assert.equal(read.searchParams.get("access_type"), "offline");

    const rw = new URL(
      buildConnectorAuthorizeUrl({ auth: oauth, clientId: "cid", redirectUri: "https://app/cb", state: "s", mode: "readwrite" }),
    );
    assert.match(rw.searchParams.get("scope") ?? "", /write:stats/);
    assert.deepEqual(requestedScopes(oauth, "read"), ["openid", "email", "read:stats"]);
  });

  it("rejects write scopes granted in read mode and drops other extras", () => {
    assert.deepEqual(
      checkGrantedScopes({ auth: oauth, mode: "read", granted: "openid read:stats write:stats" }),
      { ok: false, reason: "write_scope_in_read_mode", extra: ["write:stats"] },
    );
    const extra = checkGrantedScopes({
      auth: oauth,
      mode: "read",
      granted: "openid https://www.googleapis.com/auth/userinfo.email read:stats calendar",
    });
    assert.equal(extra.ok, true);
    if (extra.ok) {
      assert.deepEqual(extra.extra, ["calendar"]);
      assert.doesNotMatch(extra.scope, /calendar/);
    }
    const omitted = checkGrantedScopes({ auth: oauth, mode: "read", granted: "" });
    assert.equal(omitted.ok && omitted.scope, "openid email read:stats");
  });

  it("assertWrite fails in read mode", () => {
    assert.throws(() => assertWriteAllowed("read"), (e: unknown) => e instanceof ConnectorError && e.code === "write_not_enabled");
    assert.doesNotThrow(() => assertWriteAllowed("readwrite"));
  });

  it("every connector shares one redirect URI", () => {
    for (const key of ["search-console", "google-analytics", "acme"]) {
      assert.equal(
        connectorRedirectUri(key, "https://consol.app/", {}),
        "https://consol.app/api/connectors/oauth/callback",
      );
    }
    assert.equal(
      connectorRedirectUri("google-analytics", "https://x", { CONNECTOR_OAUTH_REDIRECT_URI: "https://shared/cb" }),
      "https://shared/cb",
    );
    // A per-connector override still pins that connector (and wins).
    assert.equal(
      connectorRedirectUri("search-console", "https://x", {
        SEARCH_CONSOLE_OAUTH_REDIRECT_URI: "https://fixed/cb",
        CONNECTOR_OAUTH_REDIRECT_URI: "https://shared/cb",
      }),
      "https://fixed/cb",
    );
  });

  it("old per-connector callbacks exchange with their own URL", () => {
    assert.equal(
      legacyConnectorRedirectUri("search-console", "https://consol.app/", {}),
      "https://consol.app/api/connectors/search-console/oauth/callback",
    );
    assert.equal(
      legacyConnectorRedirectUri("search-console", "https://x", { SEARCH_CONSOLE_OAUTH_REDIRECT_URI: "https://fixed/cb" }),
      "https://fixed/cb",
    );
  });
});

describe("facts validation", () => {
  const base = {
    name: "Clicks",
    valueType: "count" as const,
    value: 1,
    periodStart: "2026-11-01",
    periodEnd: "2026-11-28",
  };
  it("enforces prefix, key shape, values and periods", () => {
    assert.deepEqual(validateConnectorFacts({ factKeyPrefix: "fk_" }, [{ ...base, key: "fk_clicks" }]), []);
    const problems = validateConnectorFacts({ factKeyPrefix: "fk_" }, [
      { ...base, key: "clicks" },
      { ...base, key: "fk_Bad-Key" },
      { ...base, key: "fk_nan", value: Number.NaN },
      { ...base, key: "fk_range", periodStart: "2026-12-01" },
      { ...base, key: "fk_date", periodEnd: "2026-02-30" },
    ]);
    assert.equal(problems.length, 5);
  });

  it("checks each value against its declared type and names the key", () => {
    const table = (columns: number, rows: number) => ({
      columns: Array.from({ length: columns }, (_, i) => ({
        key: `c${i}`,
        label: `C${i}`,
        type: i === 0 ? ("identifier" as const) : ("count" as const),
      })),
      rows: Array.from({ length: rows }, (_, r) => ({ c0: `row ${r}` })),
    });
    const ok = validateConnectorFacts({ factKeyPrefix: "fk_" }, [
      { ...base, key: "fk_ctr", valueType: "ratio", value: 0.004287 },
      { ...base, key: "fk_pos", valueType: "rank", value: 8.7 },
      { ...base, key: "fk_top", valueType: "table", value: table(5, 10) },
      { ...base, key: "fk_prop", valueType: "identifier", value: "sc-domain:example.com" },
    ]);
    assert.deepEqual(ok, []);

    const cases: Array<[string, Partial<ConnectorFactWrite>]> = [
      ["fk_missing", { valueType: undefined as unknown as "count" }],
      ["fk_ratio", { valueType: "ratio", value: 1.4 }],
      ["fk_count", { valueType: "count", value: 2.5 }],
      ["fk_cols", { valueType: "table", value: table(9, 1) }],
      ["fk_rows", { valueType: "table", value: table(2, 26) }],
      ["fk_cur", { valueType: "currency", value: 10 }],
    ];
    for (const [key, override] of cases) {
      const problems = validateConnectorFacts({ factKeyPrefix: "fk_" }, [
        { ...base, key, ...override } as ConnectorFactWrite,
      ]);
      assert.equal(problems.length, 1, `${key}: ${problems.join(" | ")}`);
      assert.match(problems[0]!, new RegExp(key));
    }
  });
});

describe("sync range and errors", () => {
  it("ends the window at the provider lag", () => {
    assert.deepEqual(
      syncRangeFor({ scheduleCron: "", staleAfterMs: 1, syncWindowDays: 28, expectedDataLagDays: 3 }, NOW),
      { start: "2026-11-07", end: "2026-12-04" },
    );
    assert.deepEqual(syncRangeFor({ scheduleCron: "", staleAfterMs: 1, syncWindowDays: 1 }, NOW), {
      start: "2026-12-07",
      end: "2026-12-07",
    });
  });

  it("uses a connection's chosen window only when the adapter offers it", () => {
    const defaults = {
      scheduleCron: "",
      staleAfterMs: 1,
      syncWindowDays: 28,
      windowOptions: [7, 28, 90],
      expectedDataLagDays: 3,
    };
    assert.deepEqual(syncRangeFor(defaults, NOW, { windowDays: 7 }), {
      start: "2026-11-28",
      end: "2026-12-04",
    });
    assert.deepEqual(syncRangeFor(defaults, NOW, { windowDays: "90" }), {
      start: "2026-09-06",
      end: "2026-12-04",
    });
    assert.equal(syncWindowDaysFor(defaults, { windowDays: 30 }), 28);
    assert.equal(syncWindowDaysFor(defaults, {}), 28);
    assert.equal(
      syncWindowDaysFor({ ...defaults, windowOptions: undefined }, { windowDays: 7 }),
      28,
      "no options → defaults only",
    );
  });

  it("classifies responses and thrown errors", () => {
    assert.equal(connectorErrorFromResponse(new Response("", { status: 401 })).code, "auth");
    const limited = connectorErrorFromResponse(
      new Response("", { status: 429, headers: { "Retry-After": "30" } }),
    );
    assert.equal(limited.code, "rate_limited");
    assert.equal(limited.retryAfterMs, 30_000);
    assert.equal(connectorErrorFromResponse(new Response("", { status: 503 })).code, "transient");
    assert.equal(connectorErrorFromResponse(new Response("", { status: 404 })).code, "permanent");
    assert.equal(toConnectorError(new TypeError("fetch failed")).code, "transient");
    assert.equal(toConnectorError(new Error("boom")).code, "permanent");
  });

  it("uses fixed user-facing wording", () => {
    const run = { runId: "csr_1", retry: false, attempt: 3 };
    assert.equal(userFacingSyncError(new ConnectorError("auth"), run), "Reconnect required");
    assert.equal(userFacingSyncError(new ConnectorError("transient"), run), "Provider unavailable; retried 3×");
    assert.equal(
      userFacingSyncError(new ConnectorError("permanent", { detail: "secret stuff" }), run),
      "Unexpected error (ref csr_1)",
    );
    assert.match(
      userFacingSyncError(new ConnectorError("config"), run),
      /Connector needs setup \(e\.g\. choose a property\)/,
    );
  });
});

describe("provenance tags", () => {
  it("keeps valid tags, drops reserved/invalid keys, caps and redacts values", () => {
    const secret = "ya29.super-secret-token";
    const tags = sanitizeProvenanceTags(
      {
        property: "sc-domain:example.com",
        window_days: "28",
        source: "spoofed",
        run_id: "csr_fake",
        "Bad-Key": "x",
        long: "a".repeat(500),
        leaky: `token ${secret}`,
        nested: { a: 1 } as unknown as string,
      },
      [secret],
    );
    assert.equal(tags.property, "sc-domain:example.com");
    assert.equal(tags.window_days, "28");
    assert.equal(tags.source, undefined);
    assert.equal(tags.run_id, undefined);
    assert.equal(tags["Bad-Key"], undefined);
    assert.equal(tags.nested, undefined);
    assert.equal(tags.long?.length, 200);
    assert.doesNotMatch(tags.leaky ?? "", /super-secret/);
  });
});

describe("stored OAuth scope", () => {
  const gsc = {
    ...adapter,
    factKeyPrefix: "fk_",
    auth: { ...oauth, scopes: { read: ["https://www.googleapis.com/auth/webmasters.readonly"] } },
    test: async () => ({ ok: true as const }),
    sync: async () => ({ facts: [] }),
  };

  it("accepts exactly the requested scope (or none recorded)", () => {
    assert.doesNotThrow(() =>
      assertStoredScopeAllowed(
        { scope: "https://www.googleapis.com/auth/webmasters.readonly", accessMode: "read" },
        gsc,
      ),
    );
    assert.doesNotThrow(() => assertStoredScopeAllowed({ scope: "", accessMode: "read" }, gsc));
  });

  it("refuses legacy grants with extra sign-in scopes → reconnect", () => {
    assert.throws(
      () =>
        assertStoredScopeAllowed(
          {
            scope:
              "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/webmasters.readonly",
            accessMode: "read",
          },
          gsc,
        ),
      (e: unknown) => e instanceof ConnectorError && e.code === "auth",
    );
  });
});

describe("defineConnector", () => {
  it("validates windowOptions", () => {
    const valid = {
      ...adapter,
      factKeyPrefix: "fk_",
      test: async () => ({ ok: true as const }),
      sync: async () => ({ facts: [] }),
    };
    assert.doesNotThrow(() =>
      defineConnector({ ...valid, defaults: { ...valid.defaults, windowOptions: [7, 28] } }),
    );
    assert.throws(() =>
      defineConnector({ ...valid, defaults: { ...valid.defaults, windowOptions: [7, 90] } }),
    );
  });

  it("rejects invalid definitions", () => {
    const valid = {
      ...adapter,
      factKeyPrefix: "fk_",
      test: async () => ({ ok: true as const }),
      sync: async () => ({ facts: [] }),
    };
    assert.doesNotThrow(() => defineConnector(valid));
    assert.throws(() => defineConnector({ ...valid, key: "Bad Key" }));
    assert.throws(() => defineConnector({ ...valid, factKeyPrefix: "fk" }));
    assert.throws(() =>
      defineConnector({ ...valid, defaults: { ...valid.defaults, scheduleCron: "* * * * *" } }),
    );
  });
});
