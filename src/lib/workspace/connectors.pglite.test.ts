/**
 * Project-scoped connectors against real SQL (all migrations) on PGlite.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_wconn";
const ME = "u_wconn";
const WS = "wsp_wconn";

let db: PGlite;

describe("workspace connectors (PGlite)", { skip }, () => {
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
        ('${ORG}', 'WC', 'wc', '${ME}');
      insert into workspace_profiles (id, organization_id, name, setup_status)
        values ('${WS}', '${ORG}', 'Project', 'ready');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("enables, lists, and disables project connectors", async () => {
    const {
      disableWorkspaceConnector,
      enableWorkspaceConnector,
      listWorkspaceConnectors,
    } = await import("@/lib/workspace/connectors");

    const enabled = await enableWorkspaceConnector({
      workspaceId: WS,
      organizationId: ORG,
      connectorKey: "github",
      actorSub: ME,
    });
    assert.equal(enabled?.key, "github");

    const listed = await listWorkspaceConnectors(WS);
    assert.ok(listed.some((c) => c.key === "github"));

    await disableWorkspaceConnector({
      workspaceId: WS,
      connectorKey: "github",
    });
    const after = await listWorkspaceConnectors(WS);
    assert.equal(
      after.some((c) => c.key === "github"),
      false,
    );
  });
});
