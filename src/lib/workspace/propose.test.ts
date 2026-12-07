import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  proposalFromDescriptionHeuristic,
  proposalFromTemplate,
} from "@/lib/workspace/propose";
import { listWorkspaceTemplates } from "@/lib/workspace/templates";

describe("workspace templates", () => {
  it("ships listing, software, and blank templates", () => {
    const keys = listWorkspaceTemplates().map((t) => t.key);
    assert.deepEqual(keys, [
      "listing-marketplace",
      "software-product",
      "blank",
    ]);
  });

  it("listing template includes all four packs and listing seeds", () => {
    const proposal = proposalFromTemplate("listing-marketplace");
    assert.ok(proposal.packIds.includes("grow-search-traffic"));
    assert.ok(proposal.packIds.includes("win-partners"));
    assert.ok(proposal.packIds.includes("ship-product-changes"));
    assert.ok(proposal.packIds.includes("know-if-working"));
    assert.ok(proposal.objectives.length >= 2);
  });
});

describe("proposalFromDescriptionHeuristic", () => {
  it("detects listing / League Sports shaped businesses", () => {
    const proposal = proposalFromDescriptionHeuristic(
      "League Sports is a South Africa sports discovery listing site for venues to watch and play padel.",
    );
    assert.equal(proposal.templateKey, "listing-marketplace");
    assert.ok(proposal.packIds.includes("grow-search-traffic"));
    assert.ok(proposal.packIds.includes("win-partners"));
  });

  it("defaults software product language toward ship + insights", () => {
    const proposal = proposalFromDescriptionHeuristic(
      "We ship a SaaS product and need engineering help plus weekly metrics.",
    );
    assert.ok(proposal.packIds.includes("ship-product-changes"));
    assert.ok(proposal.packIds.includes("know-if-working"));
  });
});
