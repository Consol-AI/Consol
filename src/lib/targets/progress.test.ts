import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeTargetProgress,
  isTargetAchieved,
  progressRatio,
} from "@/lib/targets/progress";
import type { WorkspaceTarget } from "@/lib/targets/types";
import type { SemanticMetric } from "@/lib/facts/types";

function target(
  overrides: Partial<WorkspaceTarget> = {},
): WorkspaceTarget {
  return {
    id: "tgt_1",
    workspaceId: "wsp_1",
    organizationId: "org_1",
    title: "Get to 100 users",
    description: "",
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
    ...overrides,
  };
}

function metric(
  value: unknown,
  overrides: Partial<SemanticMetric> = {},
): SemanticMetric {
  return {
    id: "smt_1",
    organizationId: "org_1",
    key: "monthly_active_users",
    name: "Monthly active users",
    description: "",
    unit: "users",
    tags: [],
    sourceKind: "manual",
    sourceConfig: {},
    valueType: "count",
    valueOptions: {},
    scheduleCron: null,
    scheduleTimezone: "UTC",
    enabled: true,
    value,
    valueText: String(value),
    asOf: null,
    hydratedAt: null,
    hydratedBy: null,
    provenance: {},
    lastError: "",
    nextRunAt: null,
    connectorKey: null,
    connectionId: null,
    periodStart: null,
    periodEnd: null,
    createdBy: "u_1",
    updatedBy: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe("target progress", () => {
  it("detects gte / lte / eq achievement", () => {
    assert.equal(isTargetAchieved("gte", 100, 100), true);
    assert.equal(isTargetAchieved("gte", 99, 100), false);
    assert.equal(isTargetAchieved("lte", 5, 10), true);
    assert.equal(isTargetAchieved("lte", 11, 10), false);
    assert.equal(isTargetAchieved("eq", 42, 42), true);
    assert.equal(isTargetAchieved("eq", 41, 42), false);
  });

  it("computes ratio for gte toward a positive target", () => {
    assert.equal(progressRatio("gte", 40, 100), 0.4);
    assert.equal(progressRatio("gte", 150, 100), 1);
    assert.equal(progressRatio("lte", 5, 10), 1);
  });

  it("builds a progress summary from the Fact without duplicating units", () => {
    const progress = computeTargetProgress(
      target({ targetValueText: "100 users" }),
      metric(42, { valueText: "42 users" }),
    );
    assert.equal(progress.achieved, false);
    assert.equal(progress.ratio, 0.42);
    assert.equal(progress.summary, "42 users → ≥ 100 users");
    assert.doesNotMatch(progress.summary, /users users/);
  });

  it("marks achieved when threshold is met", () => {
    const progress = computeTargetProgress(target(), metric(120));
    assert.equal(progress.achieved, true);
    assert.equal(progress.ratio, 1);
  });
});
