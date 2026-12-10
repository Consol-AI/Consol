/** Client-safe types for the living Context Picture beside the Workspace Room. */

export type ContextPictureDecision = {
  text: string;
  /** ISO timestamp when recorded, if known. */
  at?: string;
};

export type ContextPictureContent = {
  goals: string[];
  decisions: ContextPictureDecision[];
  requirements: string[];
  openQuestions: string[];
  /** Freeform notes Forge or humans keep alongside structured sections. */
  notes: string;
};

export type ContextPictureView = {
  organization_id: string;
  content: ContextPictureContent;
  revision: number;
  updated_by: string | null;
  updated_at: string;
};

/** Diff Forge proposes; nothing applies until the user confirms. */
export type ContextPicturePatch = {
  addGoals?: string[];
  addDecisions?: string[];
  addRequirements?: string[];
  addOpenQuestions?: string[];
  /** Exact-match strings to drop from openQuestions when resolved. */
  resolveOpenQuestions?: string[];
  setNotes?: string;
};

export type ContextPictureProposalState =
  | "proposed"
  | "confirmed"
  | "dismissed"
  | "superseded";

export type ContextPictureProposalView = {
  id: string;
  message_id: string | null;
  patch: ContextPicturePatch;
  base_revision: number;
  state: ContextPictureProposalState;
  created_at: string;
};

export function emptyPictureContent(): ContextPictureContent {
  return {
    goals: [],
    decisions: [],
    requirements: [],
    openQuestions: [],
    notes: "",
  };
}

export function isPictureEmpty(content: ContextPictureContent): boolean {
  return (
    content.goals.length === 0 &&
    content.decisions.length === 0 &&
    content.requirements.length === 0 &&
    content.openQuestions.length === 0 &&
    !content.notes.trim()
  );
}

/** True when the patch would change at least one section. */
export function patchHasChanges(patch: ContextPicturePatch): boolean {
  return Boolean(
    patch.addGoals?.length ||
      patch.addDecisions?.length ||
      patch.addRequirements?.length ||
      patch.addOpenQuestions?.length ||
      patch.resolveOpenQuestions?.length ||
      (typeof patch.setNotes === "string" && patch.setNotes.trim()),
  );
}
