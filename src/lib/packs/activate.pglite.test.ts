/**
 * Activate pack against real SQL (all migrations) on in-memory PGlite.
 * Skipped when DATABASE_URL is set so it never touches a real database.
 */
import assert from "node:assert/strict";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_packs";
const ME = "u_packs";
const WS = "wsp_packs_main";
const SLUG = "growth-seo";

let db: PGlite;

describe("activate capability pack (PGlite)", { skip }, () => {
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
        ('${ORG}', 'Packs', 'packs', '${ME}');
      insert into workspace_profiles (id, organization_id, name, setup_status)
        values ('wsp_packs_main', '${ORG}', 'Main', 'none');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
    await rm(path.join(process.cwd(), "agents", SLUG), {
      recursive: true,
      force: true,
    }).catch(() => {});
    try {
      const { listTeammates } = await import("@/lib/teammates/registry");
      const { promises: fs } = await import("node:fs");
      const registryPath = path.join(process.cwd(), "data", "teammates.json");
      const all = await listTeammates();
      const next = all.filter((t) => t.slug !== SLUG);
      await fs.writeFile(registryPath, `${JSON.stringify(next, null, 2)}\n`);
    } catch {
      /* ignore */
    }
  });

  after(async () => {
    await rm(path.join(process.cwd(), "agents", SLUG), {
      recursive: true,
      force: true,
    }).catch(() => {});
    // Drop the teammate registry row this test may have written.
    try {
      const { listTeammates } = await import("@/lib/teammates/registry");
      const { promises: fs } = await import("node:fs");
      const registryPath = path.join(process.cwd(), "data", "teammates.json");
      const all = await listTeammates();
      const next = all.filter((t) => t.slug !== SLUG);
      await fs.writeFile(registryPath, `${JSON.stringify(next, null, 2)}\n`);
    } catch {
      /* ignore */
    }
  });

  it("seeds knowledge, facts, teammate, and records activation", async () => {
    const { activatePack } = await import("@/lib/packs/activate");
    const { listActivatedPacks } = await import("@/lib/packs/store");
    const { knowledgeBaseForOrg } = await import("@/lib/knowledge");
    const { listMetrics } = await import("@/lib/facts");
    const { getTeammateBySlug } = await import("@/lib/teammates/registry");
    const { packSeedTag } = await import("@/lib/packs/registry");

    const first = await activatePack({
      organizationId: ORG,
      workspaceId: WS,
      packId: "grow-search-traffic",
      actorSub: ME,
    });
    assert.equal(first.alreadyActivated, false);
    assert.ok(first.sessionHref.includes("/app/sessions/new?q="));
    assert.ok(first.seededKnowledgeKeys.includes("seo-content-playbook"));
    assert.ok(first.seededFactKeys.includes("organic_sessions_7d"));
    assert.deepEqual(first.createdTeammateSlugs, [SLUG]);

    const teammate = await getTeammateBySlug(SLUG);
    assert.equal(teammate?.presetId, "growth-seo");

    const notes = await knowledgeBaseForOrg(ORG).list({
      tags: [packSeedTag("seo-content-playbook")],
    });
    assert.equal(notes.length, 1);

    const listing = await knowledgeBaseForOrg(ORG).list({
      tags: ["leaguesports"],
    });
    assert.ok(listing.length >= 1);

    const metrics = await listMetrics(ORG);
    assert.ok(metrics.some((m) => m.key === "organic_sessions_7d"));

    const activated = await listActivatedPacks(WS);
    assert.ok(activated.some((row) => row.packId === "grow-search-traffic"));

    const second = await activatePack({
      organizationId: ORG,
      workspaceId: WS,
      packId: "grow-search-traffic",
      actorSub: ME,
    });
    assert.equal(second.alreadyActivated, true);
    assert.deepEqual(second.createdTeammateSlugs, []);
    assert.deepEqual(second.seededFactKeys, []);
  });

  it("marks win-partners blocked without gmail in status", async () => {
    const { listPackStatuses } = await import("@/lib/packs/status");
    const statuses = await listPackStatuses(ORG, WS);
    const partners = statuses.find((s) => s.pack.id === "win-partners");
    assert.ok(partners);
    assert.equal(partners!.blocked, true);
    assert.ok(partners!.missingConnectors.some((c) => c.key === "gmail"));
  });
});
