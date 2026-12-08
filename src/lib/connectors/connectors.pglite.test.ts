/**
 * Connector framework end-to-end against real SQL (all migrations) on
 * in-memory PGlite, with a fake API-key connector. Skipped when
 * DATABASE_URL is set so it never touches a real database.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ConnectorError } from "@/lib/connectors/errors";
import { fakeFetch } from "@/lib/connectors/testing";
import type { ConnectorAdapter } from "@/lib/connectors/types";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_conn";
const ME = "u_conn";
const GOOD_KEY = "fake-key-SECRET-1234567890";
const BAD_KEY = "wrong-key-0000000000";

/** What the fake provider does on the next sync. */
let behavior: "ok" | "transient" | "auth" | "leak" = "ok";
let syncCalls = 0;

const fakeAdapter: ConnectorAdapter = {
  key: "fake-source",
  name: "Fake Source",
  factKeyPrefix: "fake_",
  auth: { kind: "api_key", label: "API key" },
  defaults: {
    scheduleCron: "0 6 * * *",
    staleAfterMs: 36 * 60 * 60 * 1000,
    syncWindowDays: 28,
    expectedDataLagDays: 2,
  },
  async test(ctx) {
    const token = await ctx.getAccessToken();
    return token === GOOD_KEY
      ? { ok: true, account: { id: "acct_1", label: "Fake account" } }
      : { ok: false, error: { code: "auth", message: "Reconnect required" } };
  },
  async sync(ctx, { range }) {
    syncCalls += 1;
    const token = await ctx.getAccessToken();
    if (behavior === "transient") {
      throw new ConnectorError("transient", { detail: `503 from upstream (token ${token})` });
    }
    if (behavior === "auth") throw new ConnectorError("auth", { detail: "401" });
    if (behavior === "leak") {
      // A careless adapter echoing the credential in a raw error.
      throw new Error(`GET https://api.fake/x?key=${token} failed; Authorization: Bearer ${token}; raw ${token}`);
    }
    return {
      facts: [
        {
          key: "fake_clicks_28d",
          name: "Clicks (28 days)",
          description: "Total clicks in the window.",
          unit: "clicks",
          valueType: "count",
          value: 4321,
          periodStart: range.start,
          periodEnd: range.end,
        },
      ],
      dataThrough: range.end,
    };
  },
};

let db: PGlite;

async function count(query: string, params: unknown[] = []): Promise<number> {
  return (await db.query<{ n: number }>(query, params)).rows[0]!.n;
}

describe("connector framework against Postgres (PGlite)", { skip }, () => {
  before(async () => {
    process.env.CONNECTOR_TOKEN_SECRET = "test-connector-secret";
    db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    await db.exec(`
      insert into organizations (id, name, slug, created_by) values
        ('${ORG}', 'Connectors', 'connectors', '${ME}');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
    const { registerConnector } = await import("@/lib/connectors/registry");
    registerConnector(fakeAdapter);
  });

  it("connect → test → sync → health → disconnect", async () => {
    const { connectApiKey, syncConnectorNow, disconnectConnector, testConnector } =
      await import("@/lib/connectors/lifecycle");
    const { runConnectorSync } = await import("@/lib/connectors/sync");
    const { getConnectorConnection } = await import("@/lib/connectors/connections");
    const { getOneConnectorHealth } = await import("@/lib/connectors/health");
    const { knowledgeContextFor } = await import("@/lib/knowledge");

    // A failing test() stores nothing.
    const bad = await connectApiKey({ organizationId: ORG, key: "fake-source", secret: BAD_KEY, actorSub: ME });
    assert.equal(bad.ok, false);
    assert.equal(await count(`select count(*)::int as n from organization_connections`), 0);

    const ok = await connectApiKey({ organizationId: ORG, key: "fake-source", secret: GOOD_KEY, actorSub: ME });
    assert.deepEqual(ok, { ok: true, account: "Fake account" });

    const raw = (
      await db.query<{ access_token_enc: string; auth_kind: string; access_mode: string; schedule_cron: string }>(
        `select access_token_enc, auth_kind, access_mode, schedule_cron from organization_connections`,
      )
    ).rows[0]!;
    assert.equal(raw.auth_kind, "api_key");
    assert.equal(raw.access_mode, "read");
    assert.equal(raw.schedule_cron, "0 6 * * *");
    assert.ok(raw.access_token_enc.startsWith("v1."), "stored encrypted");
    assert.ok(!raw.access_token_enc.includes(GOOD_KEY));

    const connection = (await getConnectorConnection(ORG, "fake-source"))!;
    assert.ok(!JSON.stringify(connection).includes("access_token_enc"));
    assert.ok(connection.nextSyncAt, "schedule set");

    // Connect queued a scheduled job and an immediate sync job.
    const jobs = (
      await db.query<{ dedupe_key: string; status: string }>(
        `select dedupe_key, status from jobs where kind = 'connector.sync' order by created_at`,
      )
    ).rows;
    assert.deepEqual(
      jobs.map((j) => j.dedupe_key).sort(),
      [`connector-schedule:${connection.id}`, `connector-sync:${connection.id}`],
    );

    assert.equal((await testConnector(ORG, "fake-source")).ok, true);

    // "Sync now" is not blocked by the queued scheduled job.
    await db.query(`update jobs set status = 'succeeded' where dedupe_key = $1`, [
      `connector-sync:${connection.id}`,
    ]);
    const now = await syncConnectorNow(ORG, "fake-source");
    assert.deepEqual(now, { ok: true, queued: true });

    const before = await getOneConnectorHealth(ORG, "fake-source");
    assert.equal(before?.state, "stale", "never synced yet");

    behavior = "ok";
    const outcome = await runConnectorSync({ connectionId: connection.id, trigger: "manual" });
    assert.equal(outcome.status, "succeeded");

    const fact = (
      await db.query<{
        source_kind: string;
        connector_key: string;
        connection_id: string;
        period_start: unknown;
        period_end: unknown;
        provenance: Record<string, string>;
        value: unknown;
        as_of: unknown;
      }>(`select * from semantic_metrics where key = 'fake_clicks_28d'`)
    ).rows[0]!;
    assert.equal(fact.source_kind, "connector");
    assert.equal(fact.connector_key, "fake-source");
    assert.equal(fact.connection_id, connection.id);
    assert.ok(fact.as_of);
    assert.equal(fact.provenance.source, "Fake Source");
    assert.equal(fact.provenance.connector, "fake-source");
    assert.ok(fact.provenance.synced_at);
    assert.ok(fact.provenance.period_start && fact.provenance.period_end);
    assert.equal(outcome.status === "succeeded" && fact.provenance.run_id, outcome.status === "succeeded" && outcome.runId);
    assert.equal(
      await count(`select count(*)::int as n from semantic_metric_runs where connector_key = 'fake-source' and period_start is not null`),
      1,
    );
    const run = (
      await db.query<{ status: string; facts_written: number }>(
        `select status, facts_written from connector_sync_runs where connection_id = $1`,
        [connection.id],
      )
    ).rows[0]!;
    assert.deepEqual(run, { status: "succeeded", facts_written: 1 });

    const health = await getOneConnectorHealth(ORG, "fake-source");
    assert.equal(health?.state, "connected");
    assert.ok(health?.dataThrough);

    const ctx = await knowledgeContextFor(ORG, ["clicks"]);
    assert.match(ctx.text, /4,321 clicks/);
    assert.match(ctx.text, /Period:\*\* \d{4}-\d{2}-\d{2} – \d{4}-\d{2}-\d{2}/);
    assert.match(ctx.text, /Source:\*\* Fake Source \(synced /);
    assert.match(ctx.text, /## Data sources/);
    assert.match(ctx.text, /Fake Source — connected/);

    // Connector facts are read-only through the facts store.
    const { updateMetric, getMetric } = await import("@/lib/facts");
    const id = (await db.query<{ id: string }>(`select id from semantic_metrics where key = 'fake_clicks_28d'`)).rows[0]!.id;
    await assert.rejects(
      () => updateMetric(ORG, id, { key: "fake_clicks_28d", name: "x", sourceKind: "manual", actorSub: ME }),
      /synced by a connector/,
    );

    // Overlapping runs: a running row blocks a second run.
    await db.query(
      `insert into connector_sync_runs (id, connection_id, organization_id, connector_key, trigger, status)
       values ('csr_lock', $1, $2, 'fake-source', 'schedule', 'running')`,
      [connection.id, ORG],
    );
    const calls = syncCalls;
    const overlapped = await runConnectorSync({ connectionId: connection.id, trigger: "manual" });
    assert.deepEqual(overlapped, { status: "skipped", reason: "already_running" });
    assert.equal(syncCalls, calls, "adapter not called");
    await db.query(`delete from connector_sync_runs where id = 'csr_lock'`);

    // Disconnect: credentials gone, schedule cancelled, facts kept + labelled.
    assert.equal(await disconnectConnector(ORG, "fake-source"), true);
    assert.equal(await count(`select count(*)::int as n from organization_connections`), 0);
    assert.equal(
      await count(`select count(*)::int as n from jobs where kind = 'connector.sync' and status = 'queued'`),
      0,
    );
    const kept = await getMetric(ORG, id);
    assert.equal(kept?.connectorKey, "fake-source");
    assert.equal(kept?.connectionId, null);
    assert.equal(kept?.provenance.source, "Fake Source");
    assert.ok(kept?.periodStart);
    assert.equal((await getOneConnectorHealth(ORG, "fake-source"))?.state, "not_connected");
  });

  it("retries transient failures, not auth; never leaks credentials", async () => {
    const { connectApiKey } = await import("@/lib/connectors/lifecycle");
    const { getConnectorConnection } = await import("@/lib/connectors/connections");
    const { getOneConnectorHealth } = await import("@/lib/connectors/health");
    const { handleConnectorSyncJob } = await import("@/lib/connectors/job");
    const { claimJobs, failJob, completeJob } = await import("@/lib/jobs/queue");

    await connectApiKey({ organizationId: ORG, key: "fake-source", secret: GOOD_KEY, actorSub: ME });
    const connection = (await getConnectorConnection(ORG, "fake-source"))!;

    // Drive the connect-triggered job through the real queue + handler.
    async function runQueued(): Promise<"threw" | "done"> {
      const [job] = await claimJobs({ workerId: "test", limit: 1, leaseMs: 60_000 });
      assert.ok(job, "a sync job is due");
      const normalized = typeof job.payload === "string" ? { ...job, payload: JSON.parse(job.payload) } : job;
      try {
        await handleConnectorSyncJob(normalized, { signal: new AbortController().signal });
        await completeJob(job.id);
        return "done";
      } catch (error) {
        await failJob(normalized, error instanceof Error ? error.message : String(error));
        return "threw";
      }
    }

    behavior = "transient";
    assert.equal(await runQueued(), "threw", "attempt 1 retries");
    let row = (await getConnectorConnection(ORG, "fake-source"))!;
    assert.equal(row.consecutiveFailures, 0, "pending retry isn't counted");
    assert.equal(row.lastErrorCode, "transient");

    await db.query(`update jobs set run_at = now() where status = 'queued' and dedupe_key like 'connector-sync:%'`);
    assert.equal(await runQueued(), "threw", "attempt 2 retries");
    await db.query(`update jobs set run_at = now() where status = 'queued' and dedupe_key like 'connector-sync:%'`);
    assert.equal(await runQueued(), "done", "attempt 3 gives up");
    row = (await getConnectorConnection(ORG, "fake-source"))!;
    assert.equal(row.consecutiveFailures, 1);
    assert.equal(row.lastError, "Provider unavailable; retried 3×");
    assert.equal(
      await count(`select count(*)::int as n from connector_sync_runs where connection_id = $1 and status = 'failed'`, [connection.id]),
      3,
    );

    // auth: recorded once, no retry, health error.
    const { runConnectorSync } = await import("@/lib/connectors/sync");
    behavior = "auth";
    const auth = await runConnectorSync({ connectionId: connection.id, trigger: "manual", attempt: 1, maxAttempts: 3 });
    assert.equal(auth.status, "failed");
    assert.equal(auth.status === "failed" && auth.retry, false);
    const health = await getOneConnectorHealth(ORG, "fake-source");
    assert.equal(health?.state, "error");
    assert.equal(health?.error?.message, "Reconnect required");

    // Leak test: an adapter echoing the key in its error.
    behavior = "leak";
    await runConnectorSync({ connectionId: connection.id, trigger: "manual", attempt: 3, maxAttempts: 3 });
    const { syncConnectorNow } = await import("@/lib/connectors/lifecycle");
    await syncConnectorNow(ORG, "fake-source");
    await db.query(`update jobs set run_at = now() where status = 'queued' and dedupe_key like 'connector-sync:%'`);
    await runQueued();

    for (const table of ["jobs", "messages", "connector_sync_runs", "semantic_metrics", "semantic_metric_runs"]) {
      const hits = await count(
        `select count(*)::int as n from ${table} t where t::text like '%' || $1 || '%'`,
        [GOOD_KEY],
      );
      assert.equal(hits, 0, `${table} must not contain the credential`);
    }
    const conn = await count(
      `select count(*)::int as n from organization_connections t
       where (t.last_error || t.account_login || t.config::text) like '%' || $1 || '%'`,
      [GOOD_KEY],
    );
    assert.equal(conn, 0);
    const lastRun = (
      await db.query<{ error: string }>(
        `select error from connector_sync_runs where connection_id = $1 order by started_at desc limit 1`,
        [connection.id],
      )
    ).rows[0]!;
    assert.match(lastRun.error, /Unexpected error \(ref csr_/);
  });

  it("Search Console: settings → on-demand + scheduled sync → tagged facts; health errors; no leaks", async () => {
    const { saveConnectorCredentials } = await import("@/lib/connectors/credentials");
    const { searchConsoleConnector, WEBMASTERS_READONLY_SCOPE } = await import(
      "@/lib/connectors/adapters/search-console/adapter"
    );
    const { getConnectorSettings, updateConnectorConfig, disconnectConnector } = await import(
      "@/lib/connectors/lifecycle"
    );
    const { runConnectorSync } = await import("@/lib/connectors/sync");
    const { getConnectorConnection } = await import("@/lib/connectors/connections");
    const { getOneConnectorHealth } = await import("@/lib/connectors/health");
    const { handleConnectorSyncJob } = await import("@/lib/connectors/job");
    type Job = import("@/lib/jobs/queue").Job;

    const GSC_TOKEN = "ya29.gsc-SECRET-access-0987654321";
    const GSC_REFRESH = "1//gsc-refresh-SECRET-abcdefgh";
    const PROPERTY = "sc-domain:example.com";
    let sitesStatus = 200;
    let sites = [{ siteUrl: PROPERTY, permissionLevel: "siteFullUser" }];
    const gscFetch = fakeFetch([
      {
        match: /\/webmasters\/v3\/sites$/,
        get status() {
          return sitesStatus;
        },
        json: () => ({ siteEntry: sites }),
      },
      {
        match: "/searchAnalytics/query",
        method: "POST",
        json: (_url: string, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body)) as { dimensions?: string[] };
          if (!body.dimensions) {
            return { rows: [{ clicks: 321, impressions: 9876, ctr: 0.0325, position: 8.4 }] };
          }
          return {
            rows: [
              { keys: [body.dimensions[0] === "query" ? "padel courts" : "https://example.com/"], clicks: 40, impressions: 900, ctr: 0.0444, position: 5.2 },
            ],
          };
        },
      },
    ]);

    // An existing (pre-framework) row: no schedule and no config yet.
    await saveConnectorCredentials({
      adapter: searchConsoleConnector,
      organizationId: ORG,
      actorSub: ME,
      account: { id: "search-console", label: "Google account · 1 Search Console property" },
      secret: GSC_TOKEN,
      refreshToken: GSC_REFRESH,
      expiresAt: new Date(Date.now() + 3_600_000),
      scope: WEBMASTERS_READONLY_SCOPE,
      accessMode: "read",
    });
    let conn = (await getConnectorConnection(ORG, "search-console"))!;
    assert.equal(conn.scheduleCron, null);

    // No property chosen yet.
    const unset = await runConnectorSync({ connectionId: conn.id, trigger: "manual", fetchImpl: gscFetch });
    assert.equal(unset.status === "failed" && unset.code, "config");
    let health = await getOneConnectorHealth(ORG, "search-console");
    assert.equal(health?.state, "error");
    assert.equal(health?.error?.message, "Choose a Search Console property");

    // Settings: properties from sites.list; unknown property rejected.
    const settings = await getConnectorSettings(ORG, "search-console", { fetchImpl: gscFetch });
    assert.ok(settings?.ok);
    if (settings?.ok) {
      assert.deepEqual(settings.fields.find((f) => f.name === "property")?.options.map((o) => o.value), [PROPERTY]);
    }
    const rejected = await updateConnectorConfig({
      organizationId: ORG,
      key: "search-console",
      input: { property: "sc-domain:not-mine.example", windowDays: "28" },
      fetchImpl: gscFetch,
    });
    assert.equal(rejected.ok, false);
    assert.equal(!rejected.ok && rejected.code, "config");

    const saved = await updateConnectorConfig({
      organizationId: ORG,
      key: "search-console",
      input: { property: PROPERTY, windowDays: "7" },
      fetchImpl: gscFetch,
    });
    assert.deepEqual(saved, { ok: true });
    conn = (await getConnectorConnection(ORG, "search-console"))!;
    assert.equal(conn.config.property, PROPERTY);
    assert.equal(conn.config.windowDays, 7);
    assert.equal(conn.scheduleCron, "0 6 * * *", "saving settings turns on the daily schedule");
    assert.equal(conn.scheduleTimezone, "UTC");
    assert.ok(conn.nextSyncAt);
    const queued = (
      await db.query<{ dedupe_key: string }>(
        `select dedupe_key from jobs where kind = 'connector.sync' and status = 'queued' and dedupe_key like '%' || $1`,
        [conn.id],
      )
    ).rows.map((r) => r.dedupe_key);
    assert.deepEqual(queued.sort(), [`connector-schedule:${conn.id}`, `connector-sync:${conn.id}`]);

    // On-demand sync.
    const manual = await runConnectorSync({ connectionId: conn.id, trigger: "manual", fetchImpl: gscFetch });
    assert.equal(manual.status, "succeeded");
    const facts = (
      await db.query<{ key: string; value: unknown; provenance: Record<string, string>; period_start: unknown; period_end: unknown }>(
        `select key, value, provenance, period_start, period_end from semantic_metrics
         where connector_key = 'search-console' order by key`,
      )
    ).rows;
    assert.ok(facts.some((f) => f.key === "gsc_clicks_7d"));
    const clicks = facts.find((f) => f.key === "gsc_clicks_7d")!;
    assert.equal(Number(clicks.value), 321);
    const run = (
      await db.query<{ range_start: unknown; range_end: unknown }>(
        `select range_start, range_end from connector_sync_runs where id = $1`,
        [manual.status === "succeeded" ? manual.runId : ""],
      )
    ).rows[0]!;
    for (const fact of facts) {
      assert.ok(fact.key.startsWith("gsc_"));
      assert.equal(fact.provenance.source, "Google Search Console");
      assert.equal(fact.provenance.connector, "search-console");
      assert.equal(fact.provenance.property, PROPERTY);
      assert.equal(fact.provenance.window_days, "7");
      assert.ok(fact.provenance.synced_at);
      assert.equal(fact.provenance.run_id, manual.status === "succeeded" ? manual.runId : "");
      assert.equal(String(fact.period_start), String(run.range_start));
      assert.equal(String(fact.period_end), String(run.range_end));
    }
    health = await getOneConnectorHealth(ORG, "search-console");
    assert.equal(health?.state, "connected");
    assert.ok(health?.lastSyncAt && health.lastSuccessAt && health.dataThrough);

    // Scheduled sync through the real job handler (global fetch → fake).
    const realFetch = globalThis.fetch;
    globalThis.fetch = gscFetch as typeof fetch;
    try {
      const job = {
        payload: { connectionId: conn.id, trigger: "schedule", occurrence: conn.nextSyncAt },
        attempts: 1,
        max_attempts: 3,
      } as unknown as Job;
      const outcome = await handleConnectorSyncJob(job, { signal: new AbortController().signal } as never);
      assert.equal(outcome.type, "reschedule", "schedule requeues itself");
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(
      await count(
        `select count(*)::int as n from connector_sync_runs where connection_id = $1 and trigger = 'schedule' and status = 'succeeded'`,
        [conn.id],
      ),
      1,
    );

    // Lost property access.
    sites = [];
    const lost = await runConnectorSync({ connectionId: conn.id, trigger: "manual", fetchImpl: gscFetch });
    assert.equal(lost.status === "failed" && lost.code, "config");
    health = await getOneConnectorHealth(ORG, "search-console");
    assert.equal(health?.state, "error");
    assert.equal(health?.error?.message, "No access to the selected property");

    // Expired / revoked auth.
    sites = [{ siteUrl: PROPERTY, permissionLevel: "siteFullUser" }];
    sitesStatus = 401;
    const expired = await runConnectorSync({ connectionId: conn.id, trigger: "manual", fetchImpl: gscFetch });
    assert.equal(expired.status === "failed" && expired.code, "auth");
    health = await getOneConnectorHealth(ORG, "search-console");
    assert.equal(health?.error?.message, "Reconnect required");

    // A legacy grant with extra sign-in scopes must reconnect.
    sitesStatus = 200;
    await db.query(`update organization_connections set scope = $2 where id = $1`, [
      conn.id,
      `openid https://www.googleapis.com/auth/userinfo.email ${WEBMASTERS_READONLY_SCOPE}`,
    ]);
    const legacy = await runConnectorSync({ connectionId: conn.id, trigger: "manual", fetchImpl: gscFetch });
    assert.equal(legacy.status === "failed" && legacy.code, "auth");

    // No credential anywhere it shouldn't be.
    for (const secret of [GSC_TOKEN, GSC_REFRESH]) {
      for (const table of ["jobs", "messages", "connector_sync_runs", "semantic_metrics", "semantic_metric_runs"]) {
        const hits = await count(
          `select count(*)::int as n from ${table} t where t::text like '%' || $1 || '%'`,
          [secret],
        );
        assert.equal(hits, 0, `${table} must not contain the GSC credential`);
      }
      const inConn = await count(
        `select count(*)::int as n from organization_connections t
         where (t.last_error || t.account_login || t.config::text || t.access_token_enc || t.refresh_token_enc) like '%' || $1 || '%'`,
        [secret],
      );
      assert.equal(inConn, 0);
    }

    // Disconnect through the framework (revoke goes to the fake).
    assert.equal(await disconnectConnector(ORG, "search-console", { fetchImpl: gscFetch }), true);
    assert.equal((await getOneConnectorHealth(ORG, "search-console"))?.state, "not_connected");
  });
});
