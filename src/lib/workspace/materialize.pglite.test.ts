/**
 * Workspace setup materialize against PGlite. Skipped when DATABASE_URL is set.
 */
import assert from "node:assert/strict";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_ws";
const ME = "u_ws";
const WS = "wsp_ws_main";

let db: PGlite;

async function clearTeammate(slug: string) {
  await rm(path.join(process.cwd(), "agents", slug), {
    recursive: true,
    force: true,
  }).catch(() => {});
  try {
    const { listTeammates } = await import("@/lib/teammates/registry");
    const { promises: fs } = await import("node:fs");
    const registryPath = path.join(process.cwd(), "data", "teammates.json");
    const all = await listTeammates();
    await fs.writeFile(
      registryPath,
      `${JSON.stringify(
        all.filter((t) => t.slug !== slug),
        null,
        2,
      )}\n`,
    );
  } catch {
    /* ignore */
  }
}

describe("workspace materialize (PGlite)", { skip }, () => {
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
        ('${ORG}', 'WS', 'ws', '${ME}');
      insert into workspace_profiles (id, organization_id, name, setup_status)
        values ('${WS}', '${ORG}', 'Main', 'none');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
    await clearTeammate("data-analyst");
    await clearTeammate("engineer");
  });

  after(async () => {
    await clearTeammate("data-analyst");
    await clearTeammate("engineer");
  });

  it("marks workspace ready and activates selected packs", async () => {
    const { proposalFromTemplate } = await import("@/lib/workspace/propose");
    const { materializeWorkspaceSetup } = await import(
      "@/lib/workspace/materialize"
    );
    const { getWorkspaceProfileById } = await import(
      "@/lib/workspace/profile"
    );
    const { listActivatedPacks } = await import("@/lib/packs/store");
    const { knowledgeBaseForOrg } = await import("@/lib/knowledge");

    const proposal = proposalFromTemplate("software-product");
    assert.deepEqual(proposal.packIds.sort(), [
      "know-if-working",
      "ship-product-changes",
    ]);

    const result = await materializeWorkspaceSetup({
      workspaceId: WS,
      organizationId: ORG,
      actorSub: ME,
      proposal,
    });
    assert.equal(result.profile.setupStatus, "ready");
    assert.equal(result.activatedPackIds.length, 2);
    assert.ok(result.enabledConnectors.some((c) => c.key === "github"));
    assert.ok(
      result.enabledConnectors.some((c) => c.key === "google-analytics"),
    );

    const profile = await getWorkspaceProfileById(WS);
    assert.equal(profile?.setupStatus, "ready");
    assert.equal(profile?.templateKey, "software-product");
    assert.ok((profile?.objectives.length ?? 0) >= 1);

    const activated = await listActivatedPacks(WS);
    assert.ok(activated.some((r) => r.packId === "ship-product-changes"));
    assert.ok(activated.some((r) => r.packId === "know-if-working"));

    const { listWorkspaceConnectors } = await import(
      "@/lib/workspace/connectors"
    );
    const connectors = await listWorkspaceConnectors(WS);
    assert.ok(connectors.some((c) => c.key === "github"));

    const notes = await knowledgeBaseForOrg(ORG).list({ tags: ["pack"] });
    assert.ok(notes.length >= 1);
  });

  it("listing materialize seeds leaguesports playbooks", async () => {
    const { proposalFromTemplate } = await import("@/lib/workspace/propose");
    const { materializeWorkspaceSetup } = await import(
      "@/lib/workspace/materialize"
    );
    const { knowledgeBaseForOrg } = await import("@/lib/knowledge");

    // Only activate growth to keep the test light; listing seeds still apply.
    const proposal = proposalFromTemplate("listing-marketplace");
    proposal.packIds = ["grow-search-traffic"];

    await clearTeammate("growth-seo");
    await materializeWorkspaceSetup({
      workspaceId: WS,
      organizationId: ORG,
      actorSub: ME,
      proposal,
    });
    await clearTeammate("growth-seo");

    const listing = await knowledgeBaseForOrg(ORG).list({
      tags: ["leaguesports"],
    });
    assert.ok(listing.length >= 1);
  });
});
