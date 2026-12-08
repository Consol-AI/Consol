import type { FlowDefinition } from "@/lib/flows/types";

/**
 * AI meeting loop: prepare a briefing → meet with a person → keep working on
 * feedback until they give the go-ahead. Approve ends the flow; reject sends
 * work back to prepare (with feedback), which returns to the meeting.
 */
export const aiMeetingFlow: FlowDefinition = {
  key: "ai-meeting",
  name: "AI meeting",
  domain: "product",
  description:
    "AI prepares a briefing, meets with you to present progress and gather feedback, then keeps working until you give the go-ahead.",
  entry: "prepare",
  inputs: [
    {
      key: "title",
      label: "Title",
      type: "string",
      required: true,
      placeholder: "What is this check-in about?",
    },
    {
      key: "goal",
      label: "Goal",
      type: "text",
      required: true,
      placeholder: "What should be true when you give the go-ahead?",
    },
    {
      key: "context",
      label: "Context",
      type: "text",
      required: false,
      placeholder: "Links, constraints, prior decisions — anything the AI should know",
    },
  ],
  stages: [
    {
      id: "prepare",
      type: "agent",
      name: "Prepare briefing",
      description:
        "Draft or revise the meeting agenda and presentation from the brief and any meeting feedback.",
      agentKey: "forge",
      rolePrompt: `You are preparing an AI meeting briefing. Produce a scannable presentation the human will review in the meeting. Use this structure:

## Agenda
(3–5 bullets for the meeting)

## Progress
What has been done or proposed so far, grounded in the work item brief, prior notes, and any meeting feedback.

## Decisions needed
Concrete choices the human must make (or confirm).

## Open questions
What you still need from them.

## Recommendation
Your suggested next step, and whether you think they should go ahead or ask you to keep working.

If this is a return visit after feedback, address every piece of feedback explicitly under Progress (or a short "What I changed" section). Do not ask them to approve in this message — the meeting stage handles go-ahead vs keep working. Keep the whole briefing concise.`,
      allowedTools: ["read_work_item", "update_brief", "list_stages", "search_context"],
    },
    {
      id: "meet",
      type: "human",
      kind: "meeting",
      name: "Review meeting",
      description:
        "AI presents the briefing. Give the go-ahead, or send feedback so it keeps working.",
      responsible: "You",
      approves: "Go ahead — the work is ready enough to finish this loop",
      agenda:
        "Present progress, gather feedback, decide go-ahead vs keep working",
    },
  ],
  transitions: {
    prepare: "meet",
    meet: [
      { next: "done", when: "approve" },
      { next: "prepare", when: "reject" },
    ],
  },
};
