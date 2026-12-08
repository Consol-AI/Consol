import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getSpaceLeaf,
  leafActive,
  resolveSpaceLocation,
  SPACE_FOLDERS,
  SPACE_LEAVES,
} from "@/lib/workspace/space-nav";

describe("space-nav", () => {
  it("keeps every folder child in the leaf catalog", () => {
    for (const folder of SPACE_FOLDERS) {
      for (const child of folder.children) {
        assert.equal(getSpaceLeaf(child).folderId, folder.id);
      }
    }
  });

  it("resolves Delivery / Work from /app/work paths", () => {
    const loc = resolveSpaceLocation("/app/work/abc");
    assert.equal(loc?.leaf.id, "work");
    assert.equal(loc?.folder?.id, "delivery");
  });

  it("matches overview under /app/workspace/setup", () => {
    const overview = getSpaceLeaf("overview");
    assert.equal(leafActive("/app/workspace/setup", overview), true);
    assert.ok(SPACE_LEAVES.some((leaf) => leaf.id === "overview"));
  });
});
