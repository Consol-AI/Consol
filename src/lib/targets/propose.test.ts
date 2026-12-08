import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  mergeObjectivesForTarget,
  proposeObjectivesHeuristic,
} from "@/lib/targets/propose";
import type { WorkspaceTarget } from "@/lib/targets/types";
import type { WorkspaceObjective } from "@/lib/workspace/types";

const target: WorkspaceTarget = {
  id: "tgt_1",
  workspaceId: "wsp_1",
  organizationId: "org_1",
  title: "Get to 100 users",
  description: "North star",
  metricId: "smt_1",
  metricKey: "monthly_active_users",
  comparator: "gte",
  targetValue: 100,
  targetValueText: "100",
  deadline: null,
  status: "active",
  proposedObjectives: null,
  proposedRationale: "",
  linkedObjectiveIds: [],
  createdBy: "u_1",
  updatedBy: null,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe("propose objectives toward target", () => {
  it("heuristic returns concrete objectives for the metric", () => {
    const proposal = proposeObjectivesHeuristic(
      target,
      [],
      "42 → ≥ 100 users",
    );
    assert.ok(proposal.objectives.length >= 2);
    assert.ok(
      proposal.objectives.some((o) =>
        /monthly_active_users|100 users|Get to 100/i.test(o.title),
      ),
    );
    assert.match(proposal.rationale, /42/);
  });

  it("merge replaces linked objectives and keeps unrelated ones", () => {
    const existing: WorkspaceObjective[] = [
      {
        id: "obj_old",
        title: "Ship product changes",
        successSignal: "Merged PRs",
        priority: 1,
      },
      {
        id: "obj_keep",
        title: "Know if it is working",
        successSignal: "Weekly digest",
        priority: 2,
      },
    ];
    const proposed: WorkspaceObjective[] = [
      {
        id: "obj_new",
        title: "Grow users toward 100",
        successSignal: "MAU rising",
        priority: 1,
      },
    ];
    const merged = mergeObjectivesForTarget({
      existing,
      linkedObjectiveIds: ["obj_old"],
      proposed,
    });
    assert.equal(merged[0]?.id, "obj_new");
    assert.ok(merged.some((o) => o.id === "obj_keep"));
    assert.ok(!merged.some((o) => o.id === "obj_old"));
  });
});
