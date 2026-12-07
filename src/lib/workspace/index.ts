export {
  emptyWorkspaceProfile,
  getWorkspaceProfile,
  markWorkspaceReady,
  saveWorkspaceProposal,
  updateWorkspaceObjectives,
} from "@/lib/workspace/profile";
export {
  materializeWorkspaceSetup,
  type MaterializeResult,
} from "@/lib/workspace/materialize";
export {
  proposalFromDescriptionHeuristic,
  proposalFromTemplate,
  proposeWorkspaceSetup,
} from "@/lib/workspace/propose";
export {
  getWorkspaceTemplate,
  listWorkspaceTemplates,
  WORKSPACE_TEMPLATES,
} from "@/lib/workspace/templates";
export type * from "@/lib/workspace/types";
