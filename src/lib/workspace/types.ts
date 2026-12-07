/** Workspace setup lifecycle. */
export type WorkspaceSetupStatus = "none" | "proposed" | "ready";

export type WorkspaceObjective = {
  id: string;
  title: string;
  /** How we will know this objective is working. */
  successSignal: string;
  priority: number;
};

/** Draft of what Confirm will materialize (packs, objectives, copy). */
export type WorkspaceSetupProposal = {
  description: string;
  objectives: WorkspaceObjective[];
  packIds: string[];
  templateKey: string | null;
  /** Short note for the review UI. */
  rationale: string;
};

export type WorkspaceProfile = {
  id: string;
  organizationId: string;
  /** Display name in the switcher. */
  name: string;
  description: string;
  objectives: WorkspaceObjective[];
  templateKey: string | null;
  setupStatus: WorkspaceSetupStatus;
  proposedMaterials: WorkspaceSetupProposal | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type WorkspaceTemplate = {
  key: string;
  name: string;
  /** One sentence: who this is for. */
  blurb: string;
  description: string;
  defaultObjectives: Omit<WorkspaceObjective, "id">[];
  defaultPackIds: string[];
  /** When true, pack activation includes listing-site / League Sports seeds. */
  includeListingSeeds: boolean;
};
