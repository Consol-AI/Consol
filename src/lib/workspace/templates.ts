import type { WorkspaceTemplate } from "@/lib/workspace/types";

export const WORKSPACE_TEMPLATES: WorkspaceTemplate[] = [
  {
    key: "listing-marketplace",
    name: "Listing / local marketplace",
    blurb:
      "Directory or discovery sites (venues, services, local supply) — outreach, SEO, and performance.",
    description:
      "A sports discovery / listing marketplace such as League Sports: grow inventory through venue outreach, publish suburb × sport content, ship product changes, and read weekly performance.",
    defaultObjectives: [
      {
        title: "Grow qualified search traffic",
        successSignal: "Organic sessions and venue-page CTR trending up week over week",
        priority: 1,
      },
      {
        title: "Expand verified venue / partner supply",
        successSignal: "Partners contacted and claims/listings won each month",
        priority: 2,
      },
      {
        title: "Know what to ship next",
        successSignal: "Weekly digest drives a clear next pack focus",
        priority: 3,
      },
    ],
    defaultPackIds: [
      "grow-search-traffic",
      "win-partners",
      "ship-product-changes",
      "know-if-working",
    ],
    includeListingSeeds: true,
  },
  {
    key: "software-product",
    name: "Software product",
    blurb:
      "Product teams shipping features with gated delivery and a weekly read on whether it is working.",
    description:
      "A software product workspace: ship changes through software delivery with human gates, and run a weekly performance digest from Facts.",
    defaultObjectives: [
      {
        title: "Ship valuable product changes",
        successSignal: "PRs merged with clear acceptance and healthy CI",
        priority: 1,
      },
      {
        title: "Stay honest about outcomes",
        successSignal: "Weekly facts inform the next bet — no invented metrics",
        priority: 2,
      },
    ],
    defaultPackIds: ["ship-product-changes", "know-if-working"],
    includeListingSeeds: false,
  },
  {
    key: "blank",
    name: "Blank / custom",
    blurb: "Describe your business; Consol proposes packs and objectives for you to confirm.",
    description: "",
    defaultObjectives: [],
    defaultPackIds: [],
    includeListingSeeds: false,
  },
];

export function listWorkspaceTemplates(): WorkspaceTemplate[] {
  return WORKSPACE_TEMPLATES;
}

export function getWorkspaceTemplate(
  key: string,
): WorkspaceTemplate | undefined {
  return WORKSPACE_TEMPLATES.find((t) => t.key === key);
}
