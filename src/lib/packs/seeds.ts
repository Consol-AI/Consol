import type { PackFactSeed, PackKnowledgeSeed } from "@/lib/packs/types";

export const SEO_KNOWLEDGE: PackKnowledgeSeed[] = [
  {
    key: "seo-content-playbook",
    title: "SEO content playbook",
    body: `## Goal
Grow qualified search traffic without inventing keywords or shipping thin pages.

## How Consol helps
You do not need to be an SEO expert. Follow the **Content / SEO** flow:
1. **Research** — pick one audience + intent (city × topic, problem, or comparison).
2. **Draft** — outline and first draft grounded in real inventory / product facts.
3. **Human review** — check accuracy, claims, and brand voice before publish.
4. **Publish checklist** — title, meta, internal links, sitemap, and measurement.

## Rules of thumb
- One page, one primary intent.
- Prefer pages that map to real listings, features, or guides you can keep fresh.
- Cite Facts for traffic numbers; never invent impressions or rankings.
- Tag drafts with the target query and the success metric.

## When you are stuck
Ask Forge: "What should we publish next to grow search traffic?" and confirm the proposed work.
`,
    tags: ["pack", "seo", "playbook", "pinned"],
  },
];

export const OUTREACH_KNOWLEDGE: PackKnowledgeSeed[] = [
  {
    key: "partner-outreach-playbook",
    title: "Partner outreach playbook",
    body: `## Goal
Win partners or suppliers (venues, clubs, merchants) with respectful, accurate outreach.

## How Consol helps
Follow the **Partner outreach** flow:
1. **Research targets** — who fits, why now, what we offer them.
2. **Draft outreach** — short, specific, one ask.
3. **Approve send** — a person must approve before anything goes out.
4. **Log outcome** — reply, claim, decline, or follow-up date.

## Rules of thumb
- Never send without a human gate.
- Personalize with a concrete reason (local fixture, sport coverage, suburb gap).
- Keep a single thread of truth in Knowledge for templates and objections.
`,
    tags: ["pack", "outreach", "playbook", "pinned"],
  },
];

export const PERFORMANCE_KNOWLEDGE: PackKnowledgeSeed[] = [
  {
    key: "weekly-performance-playbook",
    title: "Weekly performance playbook",
    body: `## Goal
Know whether the business is working — and what to do next — without drowning in dashboards.

## How Consol helps
Run the **Weekly performance** flow each week:
1. **Gather facts** — hydrate or enter authoritative metrics.
2. **Analyze** — what moved, what stalled, what is missing.
3. **Insight** — one clear read for the founder/operator.
4. **Decide** — pick the next Capability Pack work (SEO, outreach, or ship).

## Rules of thumb
- Lead with the decision the numbers inform.
- Separate evidence (Facts) from inference.
- If a metric is missing, propose adding it — do not invent a value.
`,
    tags: ["pack", "insights", "playbook", "pinned"],
  },
];

export const SHIP_KNOWLEDGE: PackKnowledgeSeed[] = [
  {
    key: "ship-product-playbook",
    title: "Ship product changes playbook",
    body: `## Goal
Turn a product idea into a reviewed change without needing to run engineering yourself.

## How Consol helps
Use **Software delivery**: Spec → human approve → build → validate CI → ship approve → merge.
Forge can propose this flow from plain language ("implement …").

## Rules of thumb
- Confirm the work proposal before anything runs.
- Keep changes small and reviewable.
- Human gates stay in front of coding and merge.
`,
    tags: ["pack", "product", "playbook", "pinned"],
  },
];

/** Listing-site / League Sports–shaped seeds for growth + outreach packs. */
export const LISTING_SITE_KNOWLEDGE: PackKnowledgeSeed[] = [
  {
    key: "listing-seo-suburb-guides",
    title: "Listing site: suburb × sport SEO",
    body: `## Context
For a sports discovery / listing site (e.g. League Sports in South Africa), search growth comes from **city/suburb × sport** landing pages and local guides — not generic sports news.

## Priority content
- "Best [sport] [venues|courts|bars] in [suburb/city]"
- "Where to watch [fixture/league] in [city]"
- Venue claim / partnership pages that convert supply

## Inventory-aware drafting
- Only recommend venues that exist in the directory.
- Flag events that show "No venues listed" and queue outreach or matching work.
- Refresh amenities (screens, parking, booking links) before big weekends.

## Measurement
Track organic sessions, venue detail CTR, and claim/outreach conversion via Facts — do not invent GSC numbers.
`,
    tags: ["pack", "seo", "listing-site", "leaguesports"],
  },
  {
    key: "listing-venue-outreach",
    title: "Listing site: venue outreach",
    body: `## Context
Supply growth for a listing site means verified venues (sports bars, padel clubs, golf, five-a-side) that keep hours, sports, and contact details current.

## Target selection
- Gaps by suburb × sport where search landings exist but inventory is thin
- Venues with weak contact CTAs (missing WhatsApp / website / claim)
- Partners for featured guides around major fixtures

## Outreach tone
- Founder-to-venue, local, concrete benefit (more discovery, claim control, link-outs)
- One ask: claim listing or confirm screens/sports for an upcoming event
- Always human-approve before send

## After reply
Log claim started, listing updated, or follow-up date. Queue SEO refresh if a new suburb cluster fills in.
`,
    tags: ["pack", "outreach", "listing-site", "leaguesports"],
  },
];

export const SEO_FACTS: PackFactSeed[] = [
  {
    key: "organic_sessions_7d",
    name: "Organic sessions (7d)",
    description:
      "Sessions from organic search in the last 7 days. Enter manually or hydrate from analytics HTTP later.",
    unit: "sessions",
    tags: ["pack", "seo", "traffic"],
    sourceKind: "manual",
  },
  {
    key: "search_impressions_7d",
    name: "Search impressions (7d)",
    description:
      "Search Console impressions for the last 7 days. Do not invent; leave empty until measured.",
    unit: "impressions",
    tags: ["pack", "seo", "gsc"],
    sourceKind: "manual",
  },
];

export const OUTREACH_FACTS: PackFactSeed[] = [
  {
    key: "partners_contacted_30d",
    name: "Partners contacted (30d)",
    description: "Outreach messages approved and sent in the last 30 days.",
    unit: "contacts",
    tags: ["pack", "outreach"],
    sourceKind: "manual",
  },
  {
    key: "partners_won_30d",
    name: "Partners won (30d)",
    description: "Claims, listings confirmed, or partnership yeses in 30 days.",
    unit: "partners",
    tags: ["pack", "outreach"],
    sourceKind: "manual",
  },
];

export const PERFORMANCE_FACTS: PackFactSeed[] = [
  {
    key: "weekly_active_users",
    name: "Weekly active users",
    description: "Unique users in the last 7 days.",
    unit: "users",
    tags: ["pack", "insights"],
    sourceKind: "manual",
  },
  {
    key: "primary_conversion_7d",
    name: "Primary conversion (7d)",
    description:
      "The workspace's main conversion (claims, bookings link-outs, signups) for the week.",
    unit: "conversions",
    tags: ["pack", "insights"],
    sourceKind: "manual",
  },
];

export const SHIP_FACTS: PackFactSeed[] = [
  {
    key: "prs_merged_7d",
    name: "PRs merged (7d)",
    description: "Pull requests merged in the last 7 days.",
    unit: "prs",
    tags: ["pack", "product"],
    sourceKind: "manual",
  },
];
