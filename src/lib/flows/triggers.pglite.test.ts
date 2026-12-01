/**
 * Flow triggers against the real SQL (all migrations) on an in-memory
 * PGlite: firing, idempotency, skips, org scope, schedule jobs and the
 * public API route. Skipped when DATABASE_URL is set so it never touches a
 * real database.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Job } from "@/lib/jobs/queue";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_t";
const OTHER_ORG = "org_other";
const ME = "u_me";

/** A flow saved by the v1 editor: Start → Spec (agent) → Done. */
const V1_GRAPH = {
  schemaVersion: 1,
  nodes: [
    { id: "start", type: "flow.start", typeVersion: 1, position: { x: 0, y: 0 }, config: { briefLabel: "Brief", briefPlaceholder: "", collectRepo: false } },
    {
      id: "spec",
      type: "stage.agent",
      typeVersion: 1,
      position: { x: 0, y: 0 },
      config: { name: "Spec", agentKey: "forge", rolePrompt: "Write a spec.", allowedTools: [], model: "" },
    },
    { id: "done", type: "flow.done", typeVersion: 1, position: { x: 0, y: 0 }, config: {} },
  ],
  edges: [
    { id: "e1", source: "start", sourcePort: "next", target: "spec", targetPort: "in" },
    { id: "e2", source: "spec", sourcePort: "done", target: "done", targetPort: "in" },
  ],
};

let db: PGlite;

async function count(sqlText: string, params: unknown[] = []): Promise<number> {
  const rows = (await db.query<{ n: number }>(sqlText, params)).rows;
  return Number(rows[0]?.n ?? 0);
}

describe("flow triggers against Postgres (PGlite)", { skip }, () => {
  before(async () => {
    db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    const def = JSON.stringify(V1_GRAPH).replace(/'/g, "''");
    await db.exec(`
      insert into organizations (id, name, slug, created_by) values
        ('${ORG}', 'T', 't', '${ME}'), ('${OTHER_ORG}', 'O', 'o', 'x');
      insert into custom_flows (id, organization_id, name, status, current_version_id, created_by) values
        ('cfl_live', '${ORG}', 'Live flow', 'active', 'cfv_live', '${ME}'),
        ('cfl_draft', '${ORG}', 'Draft flow', 'draft', 'cfv_draft', '${ME}'),
        ('cfl_gone', '${ORG}', 'Deleted flow', 'active', 'cfv_gone', '${ME}');
      insert into custom_flow_versions (id, flow_id, version_number, definition, status, created_by) values
        ('cfv_live', 'cfl_live', 1, '${def}'::jsonb, 'active', '${ME}'),
        ('cfv_draft', 'cfl_draft', 1, '${def}'::jsonb, 'draft', '${ME}'),
        ('cfv_gone', 'cfl_gone', 1, '${def}'::jsonb, 'active', '${ME}');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("starts a v1 custom flow at its first step, with trigger origin, and only once per key", async () => {
    const { createTrigger, fireTrigger, getTrigger } = await import("@/lib/flows/triggers");
    const { triggerTokenMatches } = await import("@/lib/flows/trigger-kinds");
    const { trigger, token } = await createTrigger({
      organizationId: ORG,
      actorSub: ME,
      flowKey: "custom:cfl_live",
      kind: "api",
      name: "Support desk",
      config: {},
    });
    assert.ok(token);
    assert.equal(triggerTokenMatches(token!, trigger.secretHash), true);

    const first = await fireTrigger(
      trigger,
      { title: "Printer on fire", brief: "Third floor" },
      { externalId: "idem:abc" },
    );
    assert.equal(first.status, "started");
    assert.ok(first.workItemId);

    const item = (
      await db.query<{ origin: Record<string, string>; stage_key: string; created_by: string }>(
        `select wi.origin, s.stage_key, wi.created_by from work_items wi
         join stages s on s.id = wi.stage_id where wi.id = $1`,
        [first.workItemId],
      )
    ).rows[0]!;
    assert.equal(item.stage_key, "spec");
    assert.equal(item.created_by, `trigger:${trigger.id}`);
    assert.equal(item.origin.source, "trigger");
    assert.equal(item.origin.trigger_id, trigger.id);
    assert.equal(
      await count(
        `select count(*)::int as n from jobs where work_item_id = $1 and kind = 'stage.execute' and status = 'queued'`,
        [first.workItemId],
      ),
      1,
      "the first step is queued",
    );

    const again = await fireTrigger(trigger, { title: "Different", brief: "x" }, { externalId: "idem:abc" });
    assert.equal(again.duplicate, true);
    assert.equal(again.workItemId, first.workItemId);
    assert.equal(await count(`select count(*)::int as n from work_items`), 1);

    assert.ok((await getTrigger(ORG, trigger.id))?.lastFiredAt);
    assert.equal(await getTrigger(OTHER_ORG, trigger.id), null, "org scoped");
  });

  it("rejects invalid inputs and skips draft or deleted flows, recording why", async () => {
    const { createTrigger, fireTrigger, listFlowTriggers } = await import("@/lib/flows/triggers");
    const make = (flowKey: string) =>
      createTrigger({ organizationId: ORG, actorSub: ME, flowKey, kind: "api", name: "", config: {} });

    const live = (await make("custom:cfl_live")).trigger;
    const invalid = await fireTrigger(live, { title: "No brief" });
    assert.equal(invalid.status, "rejected");
    assert.equal(invalid.field, "brief");

    const draft = (await make("custom:cfl_draft")).trigger;
    const skipped = await fireTrigger(draft, { title: "T", brief: "B" });
    assert.equal(skipped.status, "skipped");
    assert.match(skipped.error, /draft/);

    const gone = (await make("custom:cfl_gone")).trigger;
    await db.exec(`update custom_flows set deleted_at = now() where id = 'cfl_gone'`);
    const deleted = await fireTrigger(gone, { title: "T", brief: "B" });
    assert.equal(deleted.status, "skipped");
    assert.match(deleted.error, /deleted/);

    const listed = await listFlowTriggers(ORG, "custom:cfl_draft");
    assert.equal(listed[0]!.events[0]!.status, "skipped");
    assert.equal(listed[0]!.lastError, skipped.error);
    assert.equal("secretHash" in listed[0]!, false, "no hash sent to clients");
    assert.deepEqual(await listFlowTriggers(OTHER_ORG, "custom:cfl_draft"), []);
  });

  it("refuses unknown kinds, foreign flows and invalid schedules", async () => {
    const { createTrigger } = await import("@/lib/flows/triggers");
    const base = { organizationId: ORG, actorSub: ME, name: "x" };
    await assert.rejects(createTrigger({ ...base, flowKey: "custom:cfl_live", kind: "email", config: {} }), /Unknown trigger type/);
    await assert.rejects(
      createTrigger({ ...base, organizationId: OTHER_ORG, flowKey: "custom:cfl_live", kind: "api", config: {} }),
      /Flow not found/,
    );
    await assert.rejects(
      createTrigger({ ...base, flowKey: "custom:cfl_live", kind: "schedule", config: { cron: "* * * * *", inputs: { title: "x" } } }),
      /5 minutes/,
    );
  });

  it("keeps exactly one queued job per schedule through edits, restarts and deletes", async () => {
    const { createTrigger, updateTrigger, deleteTrigger, reconcileScheduleTriggers } =
      await import("@/lib/flows/triggers");
    const queued = (id: string) =>
      count(
        `select count(*)::int as n from jobs where dedupe_key = $1 and status = 'queued'`,
        [`trigger:${id}`],
      );

    const { trigger } = await createTrigger({
      organizationId: ORG,
      actorSub: ME,
      flowKey: "custom:cfl_live",
      kind: "schedule",
      name: "Daily",
      config: { cron: "0 9 * * *", timezone: "UTC", inputs: { title: "Daily {{date}}", brief: "Check" } },
    });
    assert.ok(trigger.nextRunAt);
    assert.equal(await queued(trigger.id), 1);

    await reconcileScheduleTriggers();
    assert.equal(await queued(trigger.id), 1, "a worker restart doesn't duplicate");

    const edited = await updateTrigger({
      organizationId: ORG,
      id: trigger.id,
      config: { cron: "30 18 * * *", timezone: "UTC", inputs: { title: "Evening" } },
    });
    assert.match(edited.nextRunAt!, /T18:30:00/);
    assert.equal(await queued(trigger.id), 1, "the edit replaced the job");

    const paused = await updateTrigger({ organizationId: ORG, id: trigger.id, enabled: false });
    assert.equal(paused.nextRunAt, null);
    assert.equal(await queued(trigger.id), 0);
    await reconcileScheduleTriggers();
    assert.equal(await queued(trigger.id), 0, "disabled schedules stay off");

    await updateTrigger({ organizationId: ORG, id: trigger.id, enabled: true });
    assert.equal(await queued(trigger.id), 1);

    // Lost job (e.g. wiped queue): reconcile restores it.
    await db.exec(`delete from jobs where dedupe_key = 'trigger:${trigger.id}'`);
    await reconcileScheduleTriggers();
    assert.equal(await queued(trigger.id), 1);

    assert.equal(await deleteTrigger({ organizationId: ORG, id: trigger.id }), true);
    assert.equal(await queued(trigger.id), 0);
    await reconcileScheduleTriggers();
    assert.equal(await queued(trigger.id), 0);
  });

  it("fires a due occurrence once and schedules the next", async () => {
    const { createTrigger, getTrigger } = await import("@/lib/flows/triggers");
    const { JOB_HANDLERS } = await import("@/lib/jobs/handlers");
    const { trigger } = await createTrigger({
      organizationId: ORG,
      actorSub: ME,
      flowKey: "custom:cfl_live",
      kind: "schedule",
      name: "Nightly",
      config: { cron: "0 2 * * *", timezone: "UTC", inputs: { title: "Nightly {{date}}", brief: "Sweep" } },
    });
    const occurrence = trigger.nextRunAt!;
    const job = {
      id: "job_test",
      kind: "trigger.schedule",
      payload: { triggerId: trigger.id, occurrence },
    } as unknown as Job;
    const ctx = { signal: new AbortController().signal };

    const outcome = await JOB_HANDLERS["trigger.schedule"](job, ctx);
    assert.equal(outcome.type, "reschedule");
    const nextOccurrence = String(
      (outcome as { payload?: Record<string, unknown> }).payload?.occurrence,
    );
    assert.ok(new Date(nextOccurrence) > new Date(occurrence));
    assert.equal((await getTrigger(ORG, trigger.id))!.nextRunAt, nextOccurrence);

    const items = await db.query<{ title: string }>(
      `select title from work_items where origin->>'trigger_id' = $1`,
      [trigger.id],
    );
    assert.deepEqual(items.rows.map((r) => r.title), [`Nightly ${occurrence.slice(0, 10)}`]);

    // A retry of the same occurrence (crash before reschedule) starts nothing.
    await JOB_HANDLERS["trigger.schedule"](job, ctx);
    const { fireTrigger } = await import("@/lib/flows/triggers");
    const replay = await fireTrigger(trigger, { title: "x", brief: "y" }, { externalId: `schedule:${occurrence}` });
    assert.equal(replay.duplicate, true);
    assert.equal(
      await count(`select count(*)::int as n from work_items where origin->>'trigger_id' = $1`, [trigger.id]),
      1,
    );
  });

  it("serves POST /api/triggers/:id/run with token auth, 422s and idempotency", async () => {
    const { createTrigger, updateTrigger } = await import("@/lib/flows/triggers");
    const { POST } = await import("@/app/api/triggers/[id]/run/route");
    const { trigger, token } = await createTrigger({
      organizationId: ORG,
      actorSub: ME,
      flowKey: "custom:cfl_live",
      kind: "api",
      name: "CI",
      config: {},
    });
    const call = (id: string, init: { token?: string | null; body?: unknown; key?: string }) => {
      const headers: Record<string, string> = { "content-type": "application/json" };
      if (init.token) headers.authorization = `Bearer ${init.token}`;
      if (init.key) headers["idempotency-key"] = init.key;
      return POST(
        new Request(`http://consol.test/api/triggers/${id}/run`, {
          method: "POST",
          headers,
          body: JSON.stringify(init.body ?? {}),
        }),
        { params: Promise.resolve({ id }) },
      );
    };
    const inputs = { inputs: { title: "From CI", brief: "Build broke" } };

    for (const [id, auth] of [
      [trigger.id, null],
      [trigger.id, "ctr_wrong"],
      ["ftr_doesnotexist", token],
      ["../../etc", token],
    ] as const) {
      const res = await call(id, { token: auth, body: inputs });
      assert.equal(res.status, 401, `${id} ${auth}`);
      assert.deepEqual(await res.json(), { error: "unauthorized" });
    }

    const bad = await call(trigger.id, { token, body: { inputs: { title: "x" } } });
    assert.equal(bad.status, 422);
    assert.equal((await bad.json()).field, "brief");

    const ok = await call(trigger.id, { token, body: inputs, key: "build-42" });
    assert.equal(ok.status, 202);
    const body = (await ok.json()) as { workItemId: string; url: string };
    assert.equal(body.url, `http://consol.test/app/work/${body.workItemId}`);

    const repeat = await call(trigger.id, { token, body: inputs, key: "build-42" });
    assert.equal(repeat.status, 202);
    assert.equal(((await repeat.json()) as { workItemId: string }).workItemId, body.workItemId);
    assert.equal(
      await count(`select count(*)::int as n from work_items where origin->>'trigger_id' = $1`, [trigger.id]),
      1,
    );

    await updateTrigger({ organizationId: ORG, id: trigger.id, enabled: false });
    assert.equal((await call(trigger.id, { token, body: inputs })).status, 401, "disabled looks like a bad token");
  });
});
