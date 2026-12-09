import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  recommendAgentsForPacks,
  recommendConnectorsForPacks,
} from "@/lib/workspace/recommendations";

describe("workspace recommendations", () => {
  it("recommends agents from selected packs", () => {
    const agents = recommendAgentsForPacks([
      "ship-product-changes",
      "know-if-working",
    ]);
    const ids = agents.map((a) => a.presetId).sort();
    assert.deepEqual(ids, ["data-analyst", "engineer"]);
  });

  it("dedupes agents across packs", () => {
    const agents = recommendAgentsForPacks([
      "ship-product-changes",
      "ship-product-changes",
    ]);
    assert.equal(agents.length, 1);
    assert.equal(agents[0]?.presetId, "engineer");
  });

  it("recommends required and hinted connectors", () => {
    const connectors = recommendConnectorsForPacks([
      "ship-product-changes",
      "grow-search-traffic",
      "win-partners",
    ]);
    const keys = connectors.map((c) => c.key).sort();
    assert.ok(keys.includes("github"));
    assert.ok(keys.includes("gmail"));
    assert.ok(keys.includes("search-console"));
    assert.equal(
      connectors.find((c) => c.key === "github")?.required,
      true,
    );
    assert.equal(
      connectors.find((c) => c.key === "search-console")?.required,
      false,
    );
  });
});
