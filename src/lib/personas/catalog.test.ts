import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getPersonaDefinition,
  listPersonaDefinitions,
} from "@/lib/personas/catalog";
import { getPreset } from "@/lib/teammates/presets";

describe("persona catalog", () => {
  it("includes a WordPress developer with skills and requirements", () => {
    const wp = getPersonaDefinition("wordpress-developer");
    assert.ok(wp);
    assert.equal(wp.role, "WordPress Developer");
    assert.ok(wp.skills.some((s) => s.id === "theme-dev"));
    assert.ok(wp.skills.some((s) => s.id === "plugin-dev"));
    assert.ok(
      wp.requirements.some(
        (r) => r.kind === "connector" && r.connectorKey === "github",
      ),
    );
    assert.ok(wp.requirements.some((r) => r.kind === "human_gate"));
    assert.ok(wp.requirements.some((r) => r.id === "site-context"));
  });

  it("exposes every persona with non-empty skillsets and requirements", () => {
    for (const persona of listPersonaDefinitions()) {
      assert.ok(persona.skills.length > 0, `${persona.key} needs skills`);
      assert.ok(
        persona.requirements.length > 0,
        `${persona.key} needs requirements`,
      );
      assert.ok(persona.exampleTasks.length > 0, `${persona.key} needs tasks`);
    }
  });

  it("is reachable as a teammate preset for scaffolding", () => {
    const preset = getPreset("wordpress-developer");
    assert.ok(preset);
    assert.match(preset.instructions, /WordPress/i);
  });
});
