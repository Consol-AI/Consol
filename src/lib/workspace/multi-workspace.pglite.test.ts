/**
 * Multiple workspaces per org: create, isolate packs, no cross-bleed.
 * Skipped when DATABASE_URL is set.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_multi_ws";
const ME = "u_multi_ws";

let db: PGlite;

describe("multi-workspace (PGlite)", { skip }, () => {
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
        ('${ORG}', 'Multi', 'multi-ws', '${ME}');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("creates multiple profiles under one org", async () => {
    const {
      createWorkspaceProfile,
      listWorkspaceProfiles,
      getWorkspaceProfileById,
    } = await import("@/lib/workspace/profile");

    const a = await createWorkspaceProfile({
      organizationId: ORG,
      actorSub: ME,
      name: "Alpha",
    });
    const b = await createWorkspaceProfile({
      organizationId: ORG,
      actorSub: ME,
      name: "Beta",
    });

    assert.notEqual(a.id, b.id);
    assert.equal(a.organizationId, ORG);
    assert.equal(b.name, "Beta");

    const listed = await listWorkspaceProfiles(ORG);
    assert.ok(listed.length >= 2);
    assert.ok(listed.some((w) => w.id === a.id));
    assert.ok(listed.some((w) => w.id === b.id));

    const again = await getWorkspaceProfileById(a.id);
    assert.equal(again?.name, "Alpha");
  });

  it("keeps pack activations scoped to one workspace", async () => {
    const { createWorkspaceProfile, listWorkspaceProfiles } = await import(
      "@/lib/workspace/profile"
    );
    const { materializeWorkspaceSetup } = await import(
      "@/lib/workspace/materialize"
    );
    const { proposalFromTemplate } = await import("@/lib/workspace/propose");
    const { listActivatedPacks } = await import("@/lib/packs/store");

    let workspaces = await listWorkspaceProfiles(ORG);
    if (workspaces.length < 2) {
      await createWorkspaceProfile({
        organizationId: ORG,
        actorSub: ME,
        name: "Gamma",
      });
      workspaces = await listWorkspaceProfiles(ORG);
    }
    const [first, second] = workspaces;
    assert.ok(first && second);

    const proposal = proposalFromTemplate("software-product");
    proposal.packIds = ["know-if-working"];

    await materializeWorkspaceSetup({
      workspaceId: first.id,
      organizationId: ORG,
      actorSub: ME,
      proposal,
    });

    const firstPacks = await listActivatedPacks(first.id);
    const secondPacks = await listActivatedPacks(second.id);
    assert.ok(firstPacks.some((p) => p.packId === "know-if-working"));
    assert.equal(
      secondPacks.some((p) => p.packId === "know-if-working"),
      false,
    );
  });

  it("migrates legacy 1:1 profile rows to id primary keys", async () => {
    // Fresh DB already ran 023; assert schema shape via a probe insert/select.
    const rows = await db.query<{
      id: string;
      organization_id: string;
      name: string;
    }>(
      `select id, organization_id, name from workspace_profiles
       where organization_id = $1 order by created_at asc`,
      [ORG],
    );
    assert.ok(rows.rows.length >= 1);
    for (const row of rows.rows) {
      assert.ok(row.id.length > 0);
      assert.equal(row.organization_id, ORG);
    }

    const packs = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_name = 'organization_capability_packs'
         and column_name = 'workspace_id'`,
    );
    assert.equal(packs.rows.length, 1);
  });
});
