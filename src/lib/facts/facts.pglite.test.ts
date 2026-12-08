/**
 * Semantic facts against real SQL (all migrations) on in-memory PGlite.
 * Skipped when DATABASE_URL is set so it never touches a real database.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_facts";
const ME = "u_facts";

let db: PGlite;

describe("semantic facts against Postgres (PGlite)", { skip }, () => {
  before(async () => {
    db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    await db.exec(`
      insert into organizations (id, name, slug, created_by) values
        ('${ORG}', 'Facts', 'facts', '${ME}');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("creates a manual fact, hydrates static/http path, and injects agent context", async () => {
    const {
      createMetric,
      factsContextFor,
      getMetric,
      hydrateMetric,
      listMetrics,
      updateMetric,
    } = await import("@/lib/facts");

    const manual = await createMetric(ORG, {
      key: "Monthly Active Users",
      name: "Monthly active users",
      description: "Unique users with a session in the last 30 days.",
      unit: "users",
      sourceKind: "manual",
      manualValue: 12450,
      actorSub: ME,
    });
    assert.equal(manual.key, "monthly_active_users");
    assert.equal(manual.value, 12450);
    assert.match(manual.valueText ?? "", /12,450/);
    // No type given (programmatic caller): inferred from the value.
    assert.equal(manual.valueType, "number");

    const staticMetric = await createMetric(ORG, {
      key: "plan_tier",
      name: "Plan tier",
      sourceKind: "static",
      sourceConfig: { value: "pro" },
      actorSub: ME,
    });
    assert.equal(staticMetric.value, "pro");

    const listed = await listMetrics(ORG);
    assert.equal(listed.length, 2);

    const ctx = await factsContextFor(ORG);
    assert.match(ctx.text, /Authoritative figures/);
    assert.match(ctx.text, /12,450/);
    assert.match(ctx.text, /plan_tier/);

    // Duplicate key is rejected.
    await assert.rejects(
      () =>
        createMetric(ORG, {
          key: "plan_tier",
          name: "Other",
          sourceKind: "manual",
          actorSub: ME,
        }),
      /already exists/,
    );

    const refreshed = await hydrateMetric(staticMetric.id, { actorSub: ME });
    assert.equal(refreshed.run.status, "ok");
    assert.equal(refreshed.metric.value, "pro");

    const updated = await updateMetric(ORG, manual.id, {
      key: manual.key,
      name: manual.name,
      description: manual.description,
      unit: manual.unit,
      sourceKind: "manual",
      manualValue: 13000,
      actorSub: ME,
    });
    assert.equal(updated.value, 13000);

    const again = await getMetric(ORG, manual.id);
    assert.equal(again?.value, 13000);
  });

  it("validates values against their type on save and on hydrate", async () => {
    const { createMetric, getMetric, hydrateMetric, listMetricRuns, updateMetric } =
      await import("@/lib/facts");

    const ctr = await createMetric(ORG, {
      key: "signup_rate",
      name: "Signup rate",
      sourceKind: "manual",
      valueType: "ratio",
      manualValue: 0.042,
      actorSub: ME,
    });
    assert.equal(ctr.valueType, "ratio");
    assert.equal(ctr.valueText, "0.042 (4.20%)");

    await assert.rejects(
      () =>
        createMetric(ORG, {
          key: "bad_rate",
          name: "Bad rate",
          sourceKind: "manual",
          valueType: "ratio",
          manualValue: 4.2,
          actorSub: ME,
        }),
      /Ratio must be between 0 and 1/,
    );
    await assert.rejects(
      () =>
        createMetric(ORG, {
          key: "bad_static",
          name: "Bad static",
          sourceKind: "static",
          sourceConfig: { value: "pro" },
          valueType: "count",
          actorSub: ME,
        }),
      /Count must be a whole number/,
    );
    await assert.rejects(
      () =>
        createMetric(ORG, {
          key: "revenue",
          name: "Revenue",
          sourceKind: "manual",
          valueType: "currency",
          manualValue: 100,
          actorSub: ME,
        }),
      /currency code/,
    );

    // Changing the type keeps the value only if it still fits.
    await assert.rejects(
      () =>
        updateMetric(ORG, ctr.id, {
          key: ctr.key,
          name: ctr.name,
          sourceKind: "manual",
          valueType: "rank",
          actorSub: ME,
        }),
      /Rank must be a number of 1 or more/,
    );
    const asNumber = await updateMetric(ORG, ctr.id, {
      key: ctr.key,
      name: ctr.name,
      sourceKind: "manual",
      valueType: "number",
      valueOptions: { decimals: 3, direction: "higher_is_better" },
      actorSub: ME,
    });
    assert.equal(asNumber.value, 0.042);
    assert.deepEqual(asNumber.valueOptions, { decimals: 3, direction: "higher_is_better" });
    assert.equal(asNumber.valueText, "0.042");

    // An HTTP value that doesn't fit its type is an error run; the last good
    // value and its text are kept.
    const http = await createMetric(ORG, {
      key: "uptime_ratio",
      name: "Uptime",
      sourceKind: "http",
      sourceConfig: { url: "https://status.example/uptime.json", path: "ratio" },
      valueType: "ratio",
      actorSub: ME,
    });
    const realFetch = globalThis.fetch;
    let body = { ratio: 0.999 };
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(body), { status: 200 })) as typeof fetch;
    try {
      const ok = await hydrateMetric(http.id, { actorSub: ME });
      assert.equal(ok.run.status, "ok");
      assert.equal(ok.run.valueType, "ratio");
      assert.equal(ok.metric.valueText, "0.999 (99.90%)");

      body = { ratio: 99.9 };
      const bad = await hydrateMetric(http.id, { actorSub: ME });
      assert.equal(bad.run.status, "error");
      assert.match(bad.run.error, /Ratio must be between 0 and 1/);
      const after = await getMetric(ORG, http.id);
      assert.equal(after?.value, 0.999);
      assert.equal(after?.valueText, "0.999 (99.90%)");
      assert.match(after?.lastError ?? "", /Kept the previous value/);
      const runs = await listMetricRuns(http.id, 5);
      assert.deepEqual(runs.map((r) => r.status), ["error", "ok"]);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("queues a schedule job when cron is set on an http fact", async () => {
    const { createMetric, deleteMetric } = await import("@/lib/facts");

    const metric = await createMetric(ORG, {
      key: "api_latency_p95",
      name: "API latency p95",
      unit: "ms",
      sourceKind: "http",
      sourceConfig: {
        url: "https://example.com/metrics.json",
        path: "latency.p95",
      },
      scheduleCron: "0 * * * *",
      scheduleTimezone: "UTC",
      actorSub: ME,
    });
    assert.ok(metric.nextRunAt);

    const jobs = (
      await db.query<{ kind: string; dedupe_key: string | null }>(
        `select kind, dedupe_key from jobs where dedupe_key = $1`,
        [`fact:${metric.id}`],
      )
    ).rows;
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]!.kind, "fact.hydrate");

    await deleteMetric(ORG, metric.id);
    const after = (
      await db.query<{ n: number }>(
        `select count(*)::int as n from jobs
         where dedupe_key = $1 and status in ('queued', 'running')`,
        [`fact:${metric.id}`],
      )
    ).rows[0]!;
    assert.equal(after.n, 0);
  });
});

describe("026_fact_value_types migration (PGlite)", { skip }, () => {
  const TYPES_MIGRATION = "026_fact_value_types.sql";

  it("backfills a type for every fact without touching values, text, keys or history", async () => {
    const mdb = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
    const before = files.filter((f) => f < TYPES_MIGRATION);
    for (const file of before) await mdb.exec(await readFile(path.join(dir, file), "utf8"));
    await mdb.exec(
      `insert into organizations (id, name, slug, created_by) values ('org_m', 'M', 'm', 'u');`,
    );

    // Today's 8 Search Console facts + one manual, one static, one http.
    const legacyTop =
      "/guides/best-sports-bars-cape-town — 18 clicks, 3,379 impr, CTR 0.00533, pos 7.6; / — 9 clicks, 120 impr, CTR 0.075, pos 3.3";
    const rows: Array<[string, string, string, unknown, string, Record<string, unknown>?]> = [
      ["gsc_property", "connector", "", "sc-domain:leaguesports.co.za", "identifier"],
      ["gsc_clicks_28d", "connector", "clicks", 213, "count"],
      ["gsc_impressions_28d", "connector", "impressions", 49689, "count"],
      ["gsc_ctr_28d", "connector", "", 0.004287, "ratio"],
      ["gsc_avg_position_28d", "connector", "", 8.704301, "rank"],
      ["gsc_queries_count_28d", "connector", "queries", 2650, "count"],
      ["gsc_pages_count_28d", "connector", "pages", 653, "count"],
      ["gsc_top_pages_28d", "connector", "", legacyTop, "table"],
      ["gsc_top_queries_28d", "connector", "", legacyTop, "table"],
      ["ga4_avg_session_duration_28d", "connector", "seconds", 87.5, "duration", { durationUnit: "seconds" }],
      ["ga4_engagement_rate_28d", "connector", "", 0.58, "ratio"],
      ["mrr", "manual", "USD", 12400, "number"],
      ["plan_tier", "static", "", null, "text"],
      ["api_payload", "http", "", { tier: "pro" }, "json"],
      ["pending_http", "http", "", null, "json"],
      ["seeded_sessions", "manual", "sessions", null, "number"],
      ["blank_note", "manual", "", null, "text"],
      ["is_live", "manual", "", true, "boolean"],
    ];
    for (const [i, [key, kind, unit, value]] of rows.entries()) {
      const config = key === "plan_tier" ? { value: "pro" } : {};
      await mdb.query(
        `insert into semantic_metrics (id, organization_id, key, name, unit, source_kind,
           source_config, value, value_text, created_by)
         values ($1, 'org_m', $2, $2, $3, $4, $5::jsonb, $6::jsonb, $7, 'u')`,
        [
          `smt_m${i}`,
          key,
          unit,
          kind,
          JSON.stringify(config),
          value === null ? null : JSON.stringify(value),
          value === null ? null : `text ${i}`,
        ],
      );
      await mdb.query(
        `insert into semantic_metric_runs (id, metric_id, status, value, value_text, hydrated_by)
         values ($1, $2, 'ok', $3::jsonb, $4, 'u')`,
        [`smr_m${i}`, `smt_m${i}`, value === null ? null : JSON.stringify(value), `run ${i}`],
      );
    }

    const snapshot = async () => ({
      metrics: (
        await mdb.query(
          `select id, key, value::text as value, value_text from semantic_metrics order by id`,
        )
      ).rows,
      runs: (
        await mdb.query(
          `select id, value::text as value, value_text, status from semantic_metric_runs order by id`,
        )
      ).rows,
    });
    const beforeSnapshot = await snapshot();

    for (const file of files.filter((f) => f >= TYPES_MIGRATION)) {
      await mdb.exec(await readFile(path.join(dir, file), "utf8"));
    }

    assert.deepEqual(await snapshot(), beforeSnapshot, "values, text, keys and runs unchanged");

    const typed = (
      await mdb.query<{ key: string; value_type: string; value_options: Record<string, unknown> }>(
        `select key, value_type, value_options from semantic_metrics`,
      )
    ).rows;
    const byKey = new Map(typed.map((r) => [r.key, r]));
    for (const [key, , , , type, options] of rows) {
      assert.equal(byKey.get(key)?.value_type, type, key);
      assert.deepEqual(byKey.get(key)?.value_options, options ?? {}, key);
    }
    const runTypes = (
      await mdb.query<{ n: number }>(
        `select count(*)::int as n from semantic_metric_runs where value_type is not null`,
      )
    ).rows[0]!;
    assert.equal(runTypes.n, 0, "old runs stay untyped");

    // The check constraint and not-null are enforced.
    await assert.rejects(() =>
      mdb.query(`update semantic_metrics set value_type = 'blob' where key = 'mrr'`),
    );
    await assert.rejects(() =>
      mdb.query(`update semantic_metrics set value_type = null where key = 'mrr'`),
    );
    await mdb.close();
  });
});
