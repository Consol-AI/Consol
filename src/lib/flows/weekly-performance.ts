import type { FlowDefinition } from "@/lib/flows/types";

/** Weekly performance digest: gather facts → analyze → insight → decide. */
export const weeklyPerformanceFlow: FlowDefinition = {
  key: "weekly-performance",
  name: "Weekly performance",
  domain: "insights",
  description:
    "Gather authoritative metrics, analyze what moved, surface one insight, and decide the next pack of work.",
  entry: "gather",
  inputs: [
    {
      key: "title",
      label: "Title",
      type: "string",
      required: true,
      placeholder: "Weekly performance — date or period",
    },
    {
      key: "brief",
      label: "Brief",
      type: "text",
      required: true,
      placeholder: "What decision should this week's numbers inform?",
    },
  ],
  stages: [
    {
      id: "gather",
      type: "agent",
      name: "Gather facts",
      description: "Pull or request authoritative metrics.",
      agentKey: "scout",
      rolePrompt:
        "You are the Gather facts agent. List which Facts are present, which are missing, and what the operator should hydrate. Never invent metric values.",
      allowedTools: ["read_work_item", "search_context", "list_stages"],
    },
    {
      id: "analyze",
      type: "agent",
      name: "Analyze",
      description: "What moved, stalled, or is unknown.",
      agentKey: "forge",
      rolePrompt:
        "You are the Analyze agent. Using only available Facts and the brief, explain what moved, what stalled, and what is still unknown. Separate evidence from inference.",
      allowedTools: ["read_work_item", "update_brief", "list_stages"],
    },
    {
      id: "insight",
      type: "agent",
      name: "Insight",
      description: "One clear read for the operator.",
      agentKey: "forge",
      rolePrompt:
        "You are the Insight agent. Lead with one clear paragraph the founder can act on. Then list up to three supporting points and caveats.",
      allowedTools: ["read_work_item", "update_brief", "list_stages"],
    },
    {
      id: "decide",
      type: "human",
      name: "Decide next work",
      description: "Pick the next Capability Pack focus.",
      responsible: "Operator",
      approves: "Next focus is chosen (SEO, outreach, ship, or investigate)",
    },
  ],
  transitions: {
    gather: "analyze",
    analyze: "insight",
    insight: "decide",
    decide: [
      { next: "done", when: "approve" },
      { next: "gather", when: "reject" },
    ],
  },
};
