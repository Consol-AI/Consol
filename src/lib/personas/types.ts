import type { ConnectorKey } from "@/lib/integrations/catalog";

/** What a persona is good at — concrete craft capabilities. */
export type PersonaSkill = {
  id: string;
  label: string;
  /** One line on when to use this skill. */
  description: string;
};

/**
 * What a persona needs before it can do real work on a project.
 * Requirements are checked against project connectors / setup state.
 */
export type PersonaRequirementKind =
  | "connector"
  | "knowledge"
  | "human_gate"
  | "context"
  | "runtime";

export type PersonaRequirement = {
  id: string;
  kind: PersonaRequirementKind;
  label: string;
  description: string;
  /** When kind is connector, the catalog key that must be attached. */
  connectorKey?: ConnectorKey;
  /** Soft = warn; hard = block task start until met. */
  severity: "hard" | "soft";
};

export type PersonaCategory =
  | "engineering"
  | "design"
  | "growth"
  | "data"
  | "ops";

/** Catalog definition — source of truth for skillsets and requirements. */
export type PersonaDefinition = {
  key: string;
  label: string;
  role: string;
  category: PersonaCategory;
  summary: string;
  skills: PersonaSkill[];
  requirements: PersonaRequirement[];
  /** Prompt material for the scaffolded teammate. */
  briefTemplate: string;
  instructions: string;
  starterPrompt: string;
  /** Suggested first tasks when the persona joins a project. */
  exampleTasks: string[];
  tools: string[];
  modelId: string;
};

export type PersonaTaskStatus = "open" | "in_progress" | "done" | "cancelled";

export type WorkspacePersona = {
  id: string;
  workspaceId: string;
  organizationId: string;
  personaKey: string;
  teammateSlug: string;
  name: string;
  role: string;
  brief: string;
  skills: PersonaSkill[];
  requirements: PersonaRequirement[];
  addedBy: string;
  addedAt: string;
};

export type PersonaTask = {
  id: string;
  workspacePersonaId: string;
  workspaceId: string;
  organizationId: string;
  title: string;
  brief: string;
  status: PersonaTaskStatus;
  requestedBy: string;
  createdAt: string;
  updatedAt: string;
};

export type RequirementCheck = {
  requirement: PersonaRequirement;
  met: boolean;
  /** How to satisfy it when unmet. */
  actionHref?: string;
  actionLabel?: string;
};

export type PersonaReadiness = {
  persona: WorkspacePersona;
  checks: RequirementCheck[];
  hardUnmet: RequirementCheck[];
  softUnmet: RequirementCheck[];
  ready: boolean;
};
