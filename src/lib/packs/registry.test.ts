import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getFlow } from "@/lib/flows";
import { getPack, listPacks, packSeedTag } from "@/lib/packs/registry";
import { getPreset } from "@/lib/teammates/presets";

describe("capability pack registry", () => {
  it("lists the four Phase-1 outcomes", () => {
    const ids = listPacks().map((p) => p.id);
    assert.deepEqual(ids, [
      "grow-search-traffic",
      "win-partners",
      "ship-product-changes",
      "know-if-working",
    ]);
  });

  it("binds every pack to real presets and flows", () => {
    for (const pack of listPacks()) {
      for (const presetId of pack.teammatePresetIds) {
        assert.ok(getPreset(presetId), `${pack.id} missing preset ${presetId}`);
      }
      for (const flowKey of pack.flowKeys) {
        assert.ok(getFlow(flowKey), `${pack.id} missing flow ${flowKey}`);
      }
      assert.ok(pack.knowledgeSeeds.length > 0, `${pack.id} needs playbooks`);
      assert.ok(pack.factSeeds.length > 0, `${pack.id} needs fact seeds`);
      assert.ok(pack.starterPrompts.length > 0, `${pack.id} needs starter`);
    }
  });

  it("includes League Sports–shaped listing seeds on growth and outreach", () => {
    const growth = getPack("grow-search-traffic");
    const partners = getPack("win-partners");
    assert.ok(growth?.listingKnowledgeSeeds?.some((s) => s.tags.includes("leaguesports")));
    assert.ok(partners?.listingKnowledgeSeeds?.some((s) => s.tags.includes("leaguesports")));
  });

  it("requires gmail for outreach and github for ship", () => {
    assert.deepEqual(getPack("win-partners")?.requiredConnectors, ["gmail"]);
    assert.deepEqual(getPack("ship-product-changes")?.requiredConnectors, [
      "github",
    ]);
  });

  it("builds stable seed tags", () => {
    assert.equal(
      packSeedTag("seo-content-playbook"),
      "pack-seed-seo-content-playbook",
    );
  });
});
