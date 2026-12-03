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
