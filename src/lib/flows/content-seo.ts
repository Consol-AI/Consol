import type { FlowDefinition } from "@/lib/flows/types";

/** Content / SEO pipeline: research → draft → human review → publish checklist. */
export const contentSeoFlow: FlowDefinition = {
  key: "content-seo",
  name: "Content / SEO",
  domain: "growth",
  description:
    "Research intent, draft content, get a human review, then run a publish checklist — for teams who are not SEO experts.",
  entry: "research",
  inputs: [
    {
      key: "title",
      label: "Title",
      type: "string",
      required: true,
      placeholder: "Name this content bet",
    },
    {
      key: "brief",
      label: "Brief",
      type: "text",
      required: true,
      placeholder: "Audience, intent, and what success looks like",
    },
    {
      key: "target_query",
      label: "Target query",
      type: "string",
      required: false,
      placeholder: "Primary search intent (optional)",
    },
  ],
  stages: [
    {
      id: "research",
      type: "agent",
      name: "Research",
      description: "Audience, intent, and inventory-aware angles.",
      agentKey: "scout",
      rolePrompt:
        "You are the Research agent for SEO/content. Clarify audience and search intent, propose one primary angle grounded in real product or listing inventory, and list evidence still needed. Do not invent traffic numbers.",
      allowedTools: ["read_work_item", "search_context", "list_stages"],
    },
    {
      id: "draft",
      type: "agent",
      name: "Draft",
      description: "Outline and first draft.",
      agentKey: "forge",
      rolePrompt:
        "You are the Draft agent for SEO/content. Produce a concrete outline and first draft. One page, one primary intent. Flag claims that need human verification.",
      allowedTools: ["read_work_item", "update_brief", "list_stages"],
    },
    {
      id: "review",
      type: "human",
      name: "Human review",
      description: "Accuracy, brand voice, and publish readiness.",
      responsible: "Operator",
      approves: "Draft is accurate and ready for the publish checklist",
    },
    {
      id: "publish",
      type: "agent",
      name: "Publish checklist",
      description: "Title, meta, links, sitemap, measurement.",
      agentKey: "forge",
      rolePrompt:
        "You are the Publish checklist agent. Produce a concrete checklist: title/meta, internal links, sitemap/indexing notes, and which Fact to update after publish. Do not claim the page is live unless the brief says so.",
      allowedTools: ["read_work_item", "update_brief", "list_stages"],
    },
  ],
  transitions: {
    research: "draft",
    draft: "review",
    review: [
      { next: "publish", when: "approve" },
      { next: "draft", when: "reject" },
    ],
    publish: "done",
  },
};
