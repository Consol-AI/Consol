import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getConnector,
  listConnectorsByCategory,
} from "@/lib/integrations/catalog";

describe("connector catalog", () => {
  it("lists GitHub and leaves coding-agents out of Connectors", () => {
    const groups = listConnectorsByCategory();
    const keys = groups.flatMap((g) => g.connectors.map((c) => c.key));
    assert.ok(!groups.some((g) => g.category.key === "coding-agents"));
    assert.ok(keys.includes("github"));
    assert.equal(getConnector("github")?.available, true);
  });
});
