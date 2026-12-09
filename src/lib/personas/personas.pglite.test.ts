/**
 * Project personas + tasks against real SQL (all migrations) on PGlite.
 */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const skip = Boolean(process.env.DATABASE_URL?.trim());

const ORG = "org_persona";
const ME = "u_persona";
const WS = "wsp_persona";

let db: PGlite;

describe("workspace personas (PGlite)", { skip }, () => {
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
        ('${ORG}', 'Personas', 'personas', '${ME}');
      insert into workspace_profiles (id, organization_id, name, setup_status)
        values ('${WS}', '${ORG}', 'WP Project', 'ready');
    `);
    (globalThis as { __consolPglite?: Promise<PGlite> }).__consolPglite =
      Promise.resolve(db);
  });

  it("stores skillsets and requirements when adding a persona", async () => {
    const { insertWorkspacePersona, listWorkspacePersonas } = await import(
      "@/lib/personas/store"
    );
    const { getPersonaDefinition } = await import("@/lib/personas/catalog");
    const def = getPersonaDefinition("wordpress-developer");
    assert.ok(def);

    const persona = await insertWorkspacePersona({
      workspaceId: WS,
      organizationId: ORG,
      personaKey: def.key,
      teammateSlug: "wordpress-developer",
      name: def.label,
      role: def.role,
      brief: def.briefTemplate,
      skills: def.skills,
      requirements: def.requirements,
      actorSub: ME,
    });

    assert.equal(persona.personaKey, "wordpress-developer");
    assert.ok(persona.skills.some((s) => s.id === "gutenberg"));
    assert.ok(
      persona.requirements.some((r) => r.connectorKey === "github"),
    );

    const listed = await listWorkspacePersonas(WS);
    assert.equal(listed.length, 1);
  });

  it("creates a task and formats a skill-aware prompt", async () => {
    const {
      createPersonaTask,
      formatPersonaTaskMessage,
      getWorkspacePersona,
    } = await import("@/lib/personas/store");
    const { checkPersonaReadiness } = await import("@/lib/personas/readiness");

    const persona = await getWorkspacePersona({
      workspaceId: WS,
      personaKey: "wordpress-developer",
    });
    assert.ok(persona);

    const readiness = await checkPersonaReadiness(persona, {
      attachedConnectors: [],
      contextSatisfied: false,
    });
    assert.equal(readiness.ready, false);
    assert.ok(
      readiness.hardUnmet.some((c) => c.requirement.connectorKey === "github"),
    );

    const withGithub = await checkPersonaReadiness(persona, {
      attachedConnectors: ["github"],
      contextSatisfied: true,
    });
    assert.equal(withGithub.ready, true);

    const task = await createPersonaTask({
      persona,
      title: "Child theme hero",
      brief: "Staging at staging.example.com, WP 6.7, PHP 8.2",
      actorSub: ME,
    });
    assert.equal(task.title, "Child theme hero");

    const message = formatPersonaTaskMessage({
      persona,
      title: task.title,
      brief: task.brief,
    });
    assert.match(message, /Theme development/);
    assert.match(message, /GitHub on the project/);
    assert.match(message, /Child theme hero/);
  });
});
