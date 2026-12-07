import type { FlowDefinition } from "@/lib/flows/types";

/** Partner outreach: research → draft → human approve send → log outcome. */
export const partnerOutreachFlow: FlowDefinition = {
  key: "partner-outreach",
  name: "Partner outreach",
  domain: "partnerships",
  description:
    "Find targets, draft outreach, require human approval before send, then log the outcome.",
  entry: "research",
  inputs: [
    {
      key: "title",
      label: "Title",
      type: "string",
      required: true,
      placeholder: "Name this outreach effort",
    },
    {
      key: "brief",
      label: "Brief",
      type: "text",
      required: true,
      placeholder: "Who to win, why now, and what we offer",
    },
    {
      key: "channel",
      label: "Channel",
      type: "select",
      required: false,
      options: [
        { value: "email", label: "Email" },
        { value: "whatsapp", label: "WhatsApp" },
        { value: "other", label: "Other" },
      ],
    },
  ],
  stages: [
    {
      id: "research",
      type: "agent",
      name: "Research targets",
      description: "Fit, timing, and personalization hooks.",
      agentKey: "scout",
      rolePrompt:
        "You are the Research targets agent for partner outreach. Propose a short target list with why-each-fits and one personalization hook. Prefer gaps in coverage over spray-and-pray.",
      allowedTools: ["read_work_item", "search_context", "list_stages"],
    },
    {
      id: "draft",
      type: "agent",
      name: "Draft outreach",
      description: "Short, specific message with one ask.",
      agentKey: "forge",
      rolePrompt:
        "You are the Draft outreach agent. Write a short, specific message with one clear ask. Do not send anything. Note what still needs human confirmation.",
      allowedTools: ["read_work_item", "update_brief", "list_stages"],
    },
    {
      id: "approve_send",
      type: "human",
      name: "Approve send",
      description: "A person must approve before anything goes out.",
      responsible: "Operator",
      approves: "Outreach may be sent as drafted (or after edits noted in feedback)",
    },
    {
      id: "log_outcome",
      type: "agent",
      name: "Log outcome",
      description: "Reply, claim, decline, or follow-up date.",
      agentKey: "forge",
      rolePrompt:
        "You are the Log outcome agent. Summarize what was sent (if anything), capture reply/claim/decline/follow-up, and suggest the next outreach or SEO step. Remind the operator to update partner Facts.",
      allowedTools: ["read_work_item", "update_brief", "list_stages"],
    },
  ],
  transitions: {
    research: "draft",
    draft: "approve_send",
    approve_send: [
      { next: "log_outcome", when: "approve" },
      { next: "draft", when: "reject" },
    ],
    log_outcome: "done",
  },
};
