/**
 * Existing software-delivery processes pick up Pull & run without a new
 * process row. In-memory PGlite; skipped when DATABASE_URL is set.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

describe("software-delivery template sync", { skip }, () => {
  before(async () => {
    const db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("adds Pull & run to a process created before that stage existed", async () => {
    const { sql } = await import("@/lib/db");
    const {
      addProcessFromFlow,
      ensureOrgProcess,
      listStages,
      listStageTransitions,
    } = await import("@/lib/factory");
    const { softwareDeliveryFlow } = await import("@/lib/flows/software-delivery");
    const { createId } = await import("@/lib/id");
    const { parseStageConfig } = await import("@/lib/flows/stage-config");

    const orgId = createId("org");
    await sql(
      `insert into organizations (id, name, slug, created_by) values ($1, $2, $3, $4)`,
      [orgId, "Sync Org", `sync-${orgId.slice(-8)}`, "test"],
    );
    const created = await addProcessFromFlow({
      organizationId: orgId,
      flow: softwareDeliveryFlow,
      createdBy: "test",
    });
    await sql(
      `delete from stages where process_id = $1 and stage_key = 'pull-and-run'`,
      [created.id],
    );
    await sql(
      `delete from stage_transitions where process_id = $1 and from_stage_key = 'pull-and-run'`,
      [created.id],
    );
    await sql(
      `update stage_transitions
       set to_stage_key = 'done'
       where process_id = $1 and from_stage_key = 'merge' and when_label = 'success'`,
      [created.id],
    );

    const synced = await ensureOrgProcess({
      organizationId: orgId,
      templateKey: "software-delivery",
      createdBy: "test",
    });
    assert.equal(synced.id, created.id);

    const stages = await listStages(synced.id);
    assert.deepEqual(
      stages.map((stage) => stage.stage_key).slice(-2),
      ["merge", "pull-and-run"],
    );
    const pull = stages.find((stage) => stage.stage_key === "pull-and-run");
    assert.equal(parseStageConfig(pull?.config).optional, true);
    assert.equal(parseStageConfig(pull?.config).path, "pull-and-run");

    const edges = await listStageTransitions(synced.id);
    assert.equal(
      edges.find(
        (edge) => edge.from_stage_key === "merge" && edge.when_label === "success",
      )?.to_stage_key,
      "pull-and-run",
    );
    assert.ok(
      edges.some(
        (edge) =>
          edge.from_stage_key === "pull-and-run" &&
          edge.when_label === "skip" &&
          edge.to_stage_key === "done",
      ),
    );

    await ensureOrgProcess({
      organizationId: orgId,
      templateKey: "software-delivery",
      createdBy: "test",
    });
    const again = await listStages(synced.id);
    assert.equal(again.filter((stage) => stage.stage_key === "pull-and-run").length, 1);
    const edgeCount = (await listStageTransitions(synced.id)).length;
    assert.equal(edgeCount, edges.length);
  });
});
