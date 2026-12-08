import type { WorkspaceObjective } from "@/lib/workspace/types";

/** How current Fact value is compared to the desired value. */
export type TargetComparator = "gte" | "lte" | "eq";

export type TargetStatus = "active" | "achieved" | "paused" | "archived";

export type WorkspaceTarget = {
  id: string;
  workspaceId: string;
  organizationId: string;
  title: string;
  description: string;
  /** Org-scoped Fact this target measures against (nullable if Fact removed). */
  metricId: string | null;
  /** Denormalized Fact key for display when the metric row is gone. */
  metricKey: string;
  comparator: TargetComparator;
  targetValue: unknown;
  targetValueText: string;
  deadline: string | null;
  status: TargetStatus;
  /** Pending AI draft — null when nothing awaits confirm. */
  proposedObjectives: WorkspaceObjective[] | null;
  proposedRationale: string;
  /** Objective ids last applied from this target. */
  linkedObjectiveIds: string[];
  createdBy: string;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TargetProgress = {
  currentValue: unknown | null;
  currentValueText: string | null;
  metricName: string | null;
  metricUnit: string;
  /** 0–1 when computable for numeric/gte; otherwise null. */
  ratio: number | null;
  achieved: boolean;
  /** Short human label, e.g. "42 / 100 users". */
  summary: string;
};

export type TargetWithProgress = WorkspaceTarget & {
  progress: TargetProgress;
};

export type CreateTargetInput = {
  workspaceId: string;
  organizationId: string;
  title: string;
  description?: string;
  metricId: string;
  comparator?: TargetComparator;
  targetValue: unknown;
  deadline?: string | null;
  actorSub: string;
};

export type UpdateTargetInput = {
  title?: string;
  description?: string;
  metricId?: string;
  comparator?: TargetComparator;
  targetValue?: unknown;
  deadline?: string | null;
  status?: TargetStatus;
  actorSub: string;
};

export type TargetObjectiveProposal = {
  objectives: WorkspaceObjective[];
  rationale: string;
};
