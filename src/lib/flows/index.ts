import { aiMeetingFlow } from "@/lib/flows/ai-meeting";
import { contentSeoFlow } from "@/lib/flows/content-seo";
import { dataAnalysisFlow, designFlow } from "@/lib/flows/legacy-linear";
import { partnerOutreachFlow } from "@/lib/flows/partner-outreach";
import { productManagementFlow } from "@/lib/flows/product-management";
import { softwareDeliveryFlow } from "@/lib/flows/software-delivery";
import { weeklyPerformanceFlow } from "@/lib/flows/weekly-performance";
import type { FlowDefinition } from "@/lib/flows/types";

export const FLOW_DEFINITIONS: FlowDefinition[] = [
  productManagementFlow,
  softwareDeliveryFlow,
  aiMeetingFlow,
  designFlow,
  dataAnalysisFlow,
  contentSeoFlow,
  partnerOutreachFlow,
  weeklyPerformanceFlow,
];

export function getFlow(key: string): FlowDefinition | undefined {
  return FLOW_DEFINITIONS.find((flow) => flow.key === key);
}

export function listFlows(): FlowDefinition[] {
  return FLOW_DEFINITIONS;
}

export type {
  AgentStage,
  FlowDefinition,
  FlowInputField,
  FlowStage,
  HttpStage,
  HumanStage,
  NormalizedTransition,
  ScriptStage,
  StageType,
  TransitionEdge,
} from "@/lib/flows/types";
export {
  formatFlowInputsBlock,
  normalizeTransitions,
  validateFlowInputs,
} from "@/lib/flows/types";
