import type { FlowDefinition } from "@/lib/flows/types";

/**
 * AI meeting loop: propose a meeting with discussion topics and time slots →
 * human confirms or meets now → discuss → go ahead or keep working (loop).
 * Humans can also start at the meet stage via /app/meetings/new.
 */
export const aiMeetingFlow: FlowDefinition = {
  key: "ai-meeting",
  name: "AI meeting",
  domain: "product",
  description:
    "AI sets up a meeting with you to discuss specific topics, or you start one now — then keep working from feedback until go-ahead.",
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
      name: "Set up meeting",
      description:
        "Propose a meeting: why meet, which topics to discuss, and suggested times.",
      agentKey: "forge",
      rolePrompt: `You are setting up an AI meeting with the human. Your job is to propose a focused check-in — not to dump a long status report.

Write a short human-readable note (why you want to meet, what you'll cover), then end with a fenced meeting-proposal JSON block the app will parse:

\`\`\`meeting-proposal
{
  "title": "Short meeting title",
  "reason": "One or two sentences on why this meeting is needed now",
  "durationMinutes": 25,
  "topics": [
    { "title": "Topic name", "detail": "What you want to discuss or decide" }
  ],
  "suggestedSlots": [
    { "start": "ISO-8601 start", "end": "ISO-8601 end", "label": "Friendly label" }
  ]
}
\`\`\`

Rules:
- 2–5 concrete discussion topics (decisions, risks, open questions) — not vague "status updates".
- Prefer suggestedSlots in the next 1–3 business days, 15–45 minutes, ISO-8601 with timezone (Z or offset). If you are unsure of the human's timezone, still pick reasonable UTC morning/afternoon slots and label them clearly.
- If this is a return visit after feedback, say what changed and which topics still need discussion.
- Do not ask for go-ahead in prose — the meeting UI handles Go ahead vs Keep working.`,
      allowedTools: ["read_work_item", "update_brief", "list_stages", "search_context"],
    },
    {
      id: "meet",
      type: "human",
      kind: "meeting",
      name: "Discuss topics",
      description:
        "Confirm or join the AI-proposed meeting, walk the topics, then go ahead or send the AI back to work.",
      responsible: "You",
      approves: "Go ahead — the discussed topics are settled enough to finish this loop",
      agenda: "Confirm time or meet now, discuss topics, decide go-ahead vs keep working",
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
