import type { CodingAgentRepo } from "@/lib/coding-agents/types";
import type { ModelUsage } from "@/lib/models/types";

export type AgentToolName =
  | "read_work_item"
  | "update_brief"
  | "list_stages"
  | "search_context";

export type AgentDefinition = {
  key: string;
  name: string;
  role: string;
  rolePrompt: string;
  allowedTools: AgentToolName[];
};

export type AgentInvokeInput = {
  agentKey: string;
  /** Optional stage override for the system prompt. */
  rolePrompt?: string;
  allowedTools?: AgentToolName[];
  workItemTitle: string;
  workItemBody: string;
  /** Structured start-form context from the work item. */
  workItemInputs?: Record<string, string>;
  stageName: string;
  userHint?: string;
  /** Changes a reviewer requested on the previous draft at a human gate. */
  reviewerFeedback?: string;
  /** Workspace whose knowledge base notes are added to the prompt. */
  organizationId?: string;
  /** Model ref "gateway:<provider/model>"; default CONSOL_MODEL / Gateway default. */
  model?: string;
  /** Aborts the model call / agent turn (flow stopped). */
  signal?: AbortSignal;
  /** Repo the agent may read (checked out at the base branch for the call). */
  repo?: CodingAgentRepo | null;
};

export type AgentInvokeResult = {
  agentKey: string;
  agentName: string;
  content: string;
  toolsUsed: AgentToolName[];
  mock: boolean;
  /** Knowledge base document ids included in the prompt. */
  knowledgeIds?: string[];
  /**
   * Token usage of the model call(s), when a provider reported it. Absent for
   * mock replies and for teammate runtimes that don't report usage.
   */
  usage?: ModelUsage;
};
