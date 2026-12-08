/**
 * Workspace targets against real SQL (all migrations) on in-memory PGlite.
 * Skipped when DATABASE_URL is set so it never touches a real database.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_targets";
const ME = "u_targets";
const WSP = "wsp_targets";

let db: PGlite;

describe("workspace targets against Postgres (PGlite)", { skip }, () => {
  before(async () => {
    db = new PGlite();
    const dir = path.join(process.cwd(), "migrations");
    for (const file of (await readdir(dir))
      .filter((f) => f.endsWith(".sql"))
      .sort()) {
      await db.exec(await readFile(path.join(dir, file), "utf8"));
    }
    await db.exec(`
      insert into organizations (id, name, slug, created_by) values
        ('${ORG}', 'Targets', 'targets', '${ME}');
      insert into workspace_profiles (id, organization_id, name, setup_status)
        values ('${WSP}', '${ORG}', 'Primary', 'ready');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("creates a target, tracks progress, proposes and applies objectives", async () => {
    const { createMetric } = await import("@/lib/facts");
    const {
      createTarget,
      listTargetsWithProgress,
      mergeObjectivesForTarget,
      proposeObjectivesTowardTarget,
      saveTargetObjectiveProposal,
      markTargetObjectivesApplied,
      targetsContextFor,
      syncTargetStatusFromProgress,
      withProgress,
    } = await import("@/lib/targets");
    const { updateWorkspaceObjectives, getWorkspaceProfileById } =
      await import("@/lib/workspace");

    const metric = await createMetric(ORG, {
      key: "monthly_active_users",
      name: "Monthly active users",
      unit: "users",
      sourceKind: "manual",
      valueType: "count",
      manualValue: 40,
      actorSub: ME,
    });

    const target = await createTarget({
      workspaceId: WSP,
      organizationId: ORG,
      title: "Get to 100 users",
      description: "Prove demand",
      metricId: metric.id,
      comparator: "gte",
      targetValue: 100,
      actorSub: ME,
    });
    assert.equal(target.metricKey, "monthly_active_users");

    const listed = await listTargetsWithProgress(WSP);
    assert.equal(listed.length, 1);
    assert.equal(listed[0]!.progress.ratio, 0.4);
    assert.equal(listed[0]!.progress.achieved, false);

    const ctx = await targetsContextFor(ORG);
    assert.match(ctx.text, /Measurable targets/);
    assert.match(ctx.text, /Get to 100 users/);

    const proposal = await proposeObjectivesTowardTarget({
      target,
      existingObjectives: [],
    });
    assert.ok(proposal.objectives.length >= 2);

    await saveTargetObjectiveProposal({
      organizationId: ORG,
      targetId: target.id,
      objectives: proposal.objectives,
      rationale: proposal.rationale,
      actorSub: ME,
    });

    const merged = mergeObjectivesForTarget({
      existing: [],
      linkedObjectiveIds: [],
      proposed: proposal.objectives,
    });
    await updateWorkspaceObjectives({
      workspaceId: WSP,
      organizationId: ORG,
      actorSub: ME,
      objectives: merged,
    });
    await markTargetObjectivesApplied({
      organizationId: ORG,
      targetId: target.id,
      objectiveIds: proposal.objectives.map((o) => o.id),
      actorSub: ME,
    });

    const profile = await getWorkspaceProfileById(WSP);
    assert.ok((profile?.objectives.length ?? 0) >= 2);

    // Crossing the threshold flips status to achieved.
    const { updateMetric } = await import("@/lib/facts");
    await updateMetric(ORG, metric.id, {
      key: metric.key,
      name: metric.name,
      description: metric.description,
      unit: metric.unit,
      sourceKind: "manual",
      valueType: "count",
      manualValue: 120,
      actorSub: ME,
    });
    const progressed = await withProgress(target);
    assert.equal(progressed.progress.achieved, true);
    const synced = await syncTargetStatusFromProgress(target, ME);
    assert.equal(synced.status, "achieved");
  });
});
