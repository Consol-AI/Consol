import { listFlows } from "@/lib/flows";
import {
  formatFlowDefinitionForPrompt,
  formatRegisteredFlowsForPrompt,
  messageAsksToReviewFlows,
  selectFlowsForReview,
} from "@/lib/flows/catalog-prompt";
import type { FlowDefinition } from "@/lib/flows/types";
import { ATTENTION_LABELS, type AttentionBucket } from "@/lib/issues/attention";
import { MOCK_MODEL_HINT } from "@/lib/models";

const FORGE_FLOW_REVIEW_INSTRUCTIONS = [
  "Registered flow definitions follow. They are loaded from the live catalog — stages, gates, approvers, agents per step, and reject/retry loop-back paths — and stay in sync with that config.",
  "When the user asks to review a flow, whether it is efficient, or to look at the flow steps themselves, answer from these definitions.",
  "Point out bottlenecks: excess human gates, stalled handoffs, unclear failure paths, sequential steps that could run in parallel, and redundant checks.",
  "Do not say you cannot see the flow steps, and do not ask the user to paste a definition.",
  'When they say "development flow", review software-delivery unless they name a different flow.',
].join(" ");

/**
 * System prompt for Forge chat. The flow catalog is appended for every scope
 * so a review of the steps uses the registered definitions.
 */
export function buildForgeSystemPrompt(input: {
  workspaceBrief?: string;
  contextPicture?: string;
  contextLabel: string;
  stageNames?: string[];
  flows?: readonly FlowDefinition[];
}): string {
  const intro = input.workspaceBrief
    ? [
        "You are Forge, the AI coordinator on the Consol product-factory home screen.",
        "Help the user coordinate tasks and decisions across flows, work items, and teammates.",
        "Be concrete and concise. Surface what needs a human decision first, then agent work, then waiting items.",
        "When useful, point to a work item by name and suggest the next decision or handoff.",
        'Users can start work from chat by asking for it, e.g. "implement a footer changelog link in owner/repo". Forge then shows a work proposal they confirm; you never start work yourself.',
        'Users can also ask Forge to document things in the knowledge base, e.g. "document this work item in the knowledge base". Forge then shows a draft entry (create or update) they review and save. You never write to the knowledge base yourself in this reply, and you must never say an entry was saved or updated unless the user confirmed it and a "Saved …" message appears in the conversation.',
        "The Workspace Room builds a shared Context Picture (goals, decisions, requirements, open questions). When the discussion settles something durable, Consol may show a Context Picture update for the user to confirm — you never claim the picture changed until they confirm.",
        "Do not invent work that is not in the workspace brief unless the user asks to draft something new.",
        "The workspace brief lists open work items only. Flow steps live in the registered catalog below, not in that brief.",
        "",
        `Workspace brief:\n${input.workspaceBrief}`,
      ].join("\n")
    : [
        "You are Forge, an AI collaborator inside a product factory workspace.",
        "Help cross-functional teams move work through professional lifecycles.",
        `Current context: ${input.contextLabel}.`,
        input.stageNames?.length
          ? `Lifecycle stages: ${input.stageNames.join(" → ")}.`
          : "",
        "Be concrete, concise, and actionable. Prefer short structured answers.",
      ]
        .filter(Boolean)
        .join("\n");

  const catalog = formatRegisteredFlowsForPrompt(input.flows);
  const picture = input.contextPicture
    ? `\n\n${input.contextPicture}`
    : "";
  return `${intro}${picture}\n\n${FORGE_FLOW_REVIEW_INSTRUCTIONS}\n\n${catalog}`;
}

function mockFlowReview(message: string, flows: readonly FlowDefinition[]): string {
  const selected = selectFlowsForReview(message, flows);
  const catalog =
    selected.length === flows.length
      ? formatRegisteredFlowsForPrompt(flows)
      : selected.map(formatFlowDefinitionForPrompt).join("\n\n");
  const shown = new Set(selected.map((flow) => flow.key));
  const others = flows.filter((flow) => !shown.has(flow.key));
  const otherLine =
    others.length > 0
      ? `Other registered flows: ${others
          .map((flow) => `${flow.name} (\`${flow.key}\`)`)
          .join(", ")}.`
      : "";
  const intro =
    selected.length === 1
      ? `Here's a review of **${selected[0]!.name}** (\`${selected[0]!.key}\`) from the registered flow definition.`
      : "Here's a review of every registered flow, loaded from the live catalog.";
  return [intro, "", catalog, otherLine, "", MOCK_MODEL_HINT].filter(Boolean).join("\n");
}

export function mockAssistantReply(input: {
  userMessage: string;
  contextLabel: string;
  stageNames?: string[];
  workspaceBrief?: string;
  /** Registered flows to review. Defaults to the live catalog. */
  flows?: readonly FlowDefinition[];
}): string {
  if (messageAsksToReviewFlows(input.userMessage)) {
    return mockFlowReview(input.userMessage, input.flows ?? listFlows());
  }

  if (input.workspaceBrief) {
    return [
      `Here's how I'd coordinate **${input.contextLabel}** right now.`,
      "",
      `You said: “${input.userMessage.trim()}”`,
      "",
      input.workspaceBrief,
      "",
      "Suggested next moves:",
      "1. Clear anything in **Needs you** first — approve, decide, or unblock.",
      "2. For agent-owned stages, check the draft and send a redirect if scope drifted.",
      "3. If nothing is open, start a flow from Work or ask me to ship a change.",
      "",
      MOCK_MODEL_HINT,
    ].join("\n");
  }

  const stages = input.stageNames?.length
    ? input.stageNames.join(" → ")
    : "Discover → Define → Deliver";
  return [
    `Here's a practical next move for **${input.contextLabel}**.`,
    "",
    `You said: “${input.userMessage.trim()}”`,
    "",
    "Suggested path:",
    `1. Clarify the outcome for the current stage in this lifecycle (${stages}).`,
    "2. Capture one owner, one due signal, and the evidence needed to move forward.",
    "3. Draft a short brief teammates can comment on, then ask AI to refine acceptance criteria or analysis questions.",
    "",
    MOCK_MODEL_HINT,
  ].join("\n");
}

export function formatWorkspaceBriefForPrompt(brief: {
  attention: {
    title: string;
    stage_name: string;
    process_name: string;
    bucket: AttentionBucket;
  }[];
  needsYou: number;
  failed: number;
  agentsWorking: number;
}): string {
  const attentionLines =
    brief.attention.length === 0
      ? "- No open work items."
      : brief.attention
          .slice(0, 12)
          .map((item) => {
            const bucket = ATTENTION_LABELS[item.bucket].toLowerCase();
            return `- [${bucket}] ${item.title} · ${item.process_name} · ${item.stage_name}`;
          })
          .join("\n");

  return [
    `Open work — ${brief.needsYou} need you, ${brief.failed} failed, ${brief.agentsWorking} with agents:`,
    attentionLines,
  ].join("\n");
}
