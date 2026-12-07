import type { FlowDefinition } from "@/lib/flows/types";

export const softwareDeliveryFlow: FlowDefinition = {
  key: "software-delivery",
  name: "Software delivery",
  domain: "engineering",
  description:
    "Spec, approve, coding agent build, validate checks, approve, and merge — with reject loops back to build. After merge, optionally pull and run the local Consol checkout.",
  entry: "spec",
  inputs: [
    {
      key: "title",
      label: "Title",
      type: "string",
      required: true,
      placeholder: "What are we shipping?",
    },
    {
      key: "goal",
      label: "Goal",
      type: "text",
      required: true,
      placeholder: "User-facing outcome and why it matters",
    },
    {
      key: "repo",
      label: "Repository",
      type: "string",
      required: false,
      placeholder: "owner/repo — blank uses this checkout's GitHub origin",
    },
    {
      key: "acceptance",
      label: "Acceptance notes",
      type: "text",
      required: true,
      placeholder: "How we know this is done",
    },
  ],
  stages: [
    {
      id: "spec",
      type: "agent",
      name: "Spec",
      description: "Technical approach and acceptance criteria.",
      agentKey: "forge",
      rolePrompt:
        "You are the Spec agent for software delivery. Produce a concise technical approach, acceptance criteria, and open questions. Do not write implementation code yet.",
      allowedTools: ["read_work_item", "update_brief", "list_stages"],
    },
    {
      id: "spec-approve",
      type: "human",
      name: "Approve spec",
      description: "Human gate before coding starts.",
      responsible: "Product / engineering lead",
      approves: "Spec is clear enough to build",
    },
    {
      id: "build",
      type: "script",
      name: "Build",
      description:
        "The build agent implements the change and opens a pull request.",
      path: "coding-agent",
      agent: "auto",
    },
    {
      id: "validate",
      type: "script",
      name: "Validate",
      description: "GitHub Checks on the pull request head.",
      path: "validate-pr-checks",
    },
    {
      id: "ship-approve",
      type: "human",
      name: "Approve ship",
      description: "Final human gate before merge.",
      responsible: "Release owner",
      approves: "Ready to merge the pull request",
    },
    {
      id: "merge",
      type: "script",
      name: "Merge",
      description: "Merge the linked GitHub pull request.",
      path: "merge-pr",
    },
    {
      id: "pull-and-run",
      type: "script",
      name: "Pull & run",
      description:
        "Optional. Fast-forward the local Consol checkout, install dependencies if a lockfile changed, restart or start Consol, and smoke-check that Home loads and Forge responds. Skip to finish the work item without running it.",
      path: "pull-and-run",
      optional: true,
    },
  ],
  transitions: {
    spec: "spec-approve",
    "spec-approve": [
      { next: "build", when: "approve" },
      { next: "spec", when: "reject" },
    ],
    build: [
      { next: "validate", when: "success" },
      { next: "build", when: "failure" },
    ],
    validate: [
      { next: "ship-approve", when: "success" },
      { next: "build", when: "failure" },
    ],
    "ship-approve": [
      { next: "merge", when: "approve" },
      { next: "build", when: "reject" },
    ],
    merge: [
      { next: "pull-and-run", when: "success" },
      { next: "ship-approve", when: "failure" },
    ],
    "pull-and-run": [
      { next: "done", when: "success" },
      { next: "done", when: "skip" },
      { next: "pull-and-run", when: "failure" },
    ],
  },
};
