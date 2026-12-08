import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getConnector,
  listConnectorsByCategory,
} from "@/lib/integrations/catalog";

describe("connector catalog", () => {
  it("leaves Cursor and the coding-agents group out of the Connectors listing", () => {
    const groups = listConnectorsByCategory();
    const keys = groups.flatMap((g) => g.connectors.map((c) => c.key));
    assert.ok(!keys.includes("cursor"));
    assert.ok(!groups.some((g) => g.category.key === "coding-agents"));
    assert.ok(keys.includes("github"));
  });

  it("points Cursor at the Models page", () => {
    assert.equal(getConnector("cursor")?.href, "/app/models#cursor");
  });
});
