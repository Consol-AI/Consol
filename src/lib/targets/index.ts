export {
  computeTargetProgress,
  isTargetAchieved,
  progressRatio,
} from "@/lib/targets/progress";
export {
  mergeObjectivesForTarget,
  proposeObjectivesHeuristic,
  proposeObjectivesTowardTarget,
} from "@/lib/targets/propose";
export {
  clearTargetObjectiveProposal,
  createTarget,
  getTarget,
  listActiveTargetsForOrg,
  listTargets,
  listTargetsWithProgress,
  markTargetObjectivesApplied,
  saveTargetObjectiveProposal,
  syncTargetStatusFromProgress,
  TargetError,
  updateTarget,
  withProgress,
} from "@/lib/targets/store";
export {
  formatTargetsContext,
  targetsContextFor,
  type TargetsContext,
} from "@/lib/targets/context";
export type * from "@/lib/targets/types";
