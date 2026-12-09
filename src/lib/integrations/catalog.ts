export type ConnectorKey =
  | "github"
  | "gitlab"
  | "cursor"
  | "linear"
  | "jira"
  | "slack"
  | "discord"
  | "gmail"
  | "search-console"
  | "google-analytics"
  | "google-calendar";

export type ConnectorCategoryKey =
  | "source-control"
  | "coding-agents"
  | "project-management"
  | "communication"
  | "email"
  | "analytics"
  | "calendar";

export type ConnectorCategory = {
  key: ConnectorCategoryKey;
  name: string;
  description: string;
};

export type ConnectorDefinition = {
  key: ConnectorKey;
  name: string;
  /** One sentence on what the connection lets flows do. */
  description: string;
  category: ConnectorCategoryKey;
  /** When false, shown as coming soon. */
  available: boolean;
  href: string;
  /** What flows can do once connected. */
  capabilities: string[];
  /**
   * When false, the connector is configured elsewhere (e.g. Cursor on the
   * Models page) and is left out of the Connectors catalog.
   */
  listed?: boolean;
};

/** Display order of the catalog sections. */
export const CONNECTOR_CATEGORIES: ConnectorCategory[] = [
  {
    key: "source-control",
    name: "Source control",
    description: "Repositories, branches and pull requests.",
  },
  {
    key: "coding-agents",
    name: "Coding agents",
    description: "Agents that implement approved work in your repositories.",
  },
  {
    key: "project-management",
    name: "Project management",
    description: "Keep issues and status in step with your flows.",
  },
  {
    key: "communication",
    name: "Communication",
    description: "Let the team know when a flow needs them.",
  },
  {
    key: "email",
    name: "Email",
    description: "Draft and send outreach after a human approves.",
  },
  {
    key: "analytics",
    name: "Analytics",
    description: "Search performance and measurement for growth packs.",
  },
  {
    key: "calendar",
    name: "Calendar",
    description: "Availability and scheduled check-ins with the team.",
  },
];

export const CONNECTOR_DEFINITIONS: ConnectorDefinition[] = [
  {
    key: "github",
    name: "GitHub",
    description:
      "Open, review and merge pull requests from your delivery flows.",
    category: "source-control",
    available: true,
    href: "/app/connectors/github",
    capabilities: ["Draft pull requests", "Status checks", "Merges"],
  },
  {
    key: "gitlab",
    name: "GitLab",
    description: "Open merge requests against GitLab projects.",
    category: "source-control",
    available: false,
    href: "/app/connectors/gitlab",
    capabilities: ["Merge requests", "Pipelines"],
  },
  {
    key: "cursor",
    name: "Cursor",
    description:
      "Launch Cursor Cloud Agents to implement approved specs and open pull requests.",
    category: "coding-agents",
    available: true,
    href: "/app/models#cursor",
    capabilities: ["Cloud Agents", "Pull requests"],
    listed: false,
  },
  {
    key: "linear",
    name: "Linear",
    description: "Sync issues and status for product and engineering handoffs.",
    category: "project-management",
    available: false,
    href: "/app/connectors/linear",
    capabilities: ["Create issues", "Mirror status"],
  },
  {
    key: "jira",
    name: "Jira",
    description: "Create and update Jira issues as work moves through a flow.",
    category: "project-management",
    available: false,
    href: "/app/connectors/jira",
    capabilities: ["Create issues", "Mirror status"],
  },
  {
    key: "slack",
    name: "Slack",
    description:
      "Notify channels when an approval is waiting or a stage completes.",
    category: "communication",
    available: false,
    href: "/app/connectors/slack",
    capabilities: ["Stage notifications", "Approval reminders"],
  },
  {
    key: "discord",
    name: "Discord",
    description:
      "Talk to Forge from Discord with /consol — ask questions, draft work, open sessions in Consol.",
    category: "communication",
    available: true,
    href: "/app/connectors/discord",
    capabilities: [
      "Slash command /consol",
      "Forge chat replies",
      "Work & knowledge proposals (confirm in Consol)",
    ],
  },
  {
    key: "gmail",
    name: "Gmail",
    description:
      "Send approved partner outreach from your workspace mailbox.",
    category: "email",
    available: false,
    href: "/app/connectors/gmail",
    capabilities: ["Approve-and-send outreach", "Reply logging"],
  },
  {
    key: "search-console",
    name: "Google Search Console",
    description:
      "Read-only clicks, impressions, CTR, position, top queries and pages for one property, saved as Facts.",
    category: "analytics",
    available: true,
    href: "/app/connectors/search-console",
    capabilities: ["Search analytics → Facts", "Daily sync", "Read-only"],
  },
  {
    key: "google-analytics",
    name: "Google Analytics",
    description:
      "Read-only GA4 sessions, users, engagement, key events, top channels and landing pages for one property, saved as Facts.",
    category: "analytics",
    available: true,
    href: "/app/connectors/google-analytics",
    capabilities: ["GA4 reports → Facts", "Daily sync", "Read-only"],
  },
  {
    key: "google-calendar",
    name: "Google Calendar",
    description:
      "Read event counts, busy hours and upcoming events for one calendar as Facts. Optional write access can create events for AI meetings.",
    category: "calendar",
    available: true,
    href: "/app/connectors/google-calendar",
    capabilities: [
      "Calendar events → Facts",
      "Daily sync",
      "Optional event create (write access)",
    ],
  },
];

export function listConnectors(): ConnectorDefinition[] {
  return CONNECTOR_DEFINITIONS;
}

export function getConnector(key: string): ConnectorDefinition | undefined {
  return CONNECTOR_DEFINITIONS.find((c) => c.key === key);
}

/**
 * Connectors grouped by category, in display order; empty groups omitted.
 * Defaults to the connectors listed on the Connectors page.
 */
export function listConnectorsByCategory(
  connectors: ConnectorDefinition[] = CONNECTOR_DEFINITIONS.filter(
    (c) => c.listed !== false,
  ),
): { category: ConnectorCategory; connectors: ConnectorDefinition[] }[] {
  return CONNECTOR_CATEGORIES.map((category) => ({
    category,
    connectors: connectors.filter((c) => c.category === category.key),
  })).filter((group) => group.connectors.length > 0);
}
