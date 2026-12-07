import {
  LISTING_SITE_KNOWLEDGE,
  OUTREACH_FACTS,
  OUTREACH_KNOWLEDGE,
  PERFORMANCE_FACTS,
  PERFORMANCE_KNOWLEDGE,
  SEO_FACTS,
  SEO_KNOWLEDGE,
  SHIP_FACTS,
  SHIP_KNOWLEDGE,
} from "@/lib/packs/seeds";
import type { CapabilityPack } from "@/lib/packs/types";

export const CAPABILITY_PACKS: CapabilityPack[] = [
  {
    id: "grow-search-traffic",
    outcome: "Grow search traffic",
    summary:
      "Publish inventory-aware content and guides — without needing to be an SEO expert.",
    category: "growth",
    teammatePresetIds: ["growth-seo"],
    flowKeys: ["content-seo"],
    knowledgeSeeds: SEO_KNOWLEDGE,
    listingKnowledgeSeeds: LISTING_SITE_KNOWLEDGE.filter((s) =>
      s.tags.includes("seo"),
    ),
    factSeeds: SEO_FACTS,
    requiredConnectors: [],
    starterPrompts: [
      "Help me grow search traffic: propose the next content bet I should confirm.",
      "What should we publish next for my listing site suburbs?",
    ],
  },
  {
    id: "win-partners",
    outcome: "Win partners / suppliers",
    summary:
      "Find high-fit venues or partners, draft outreach, and only send after you approve.",
    category: "partnerships",
    teammatePresetIds: ["outreach"],
    flowKeys: ["partner-outreach"],
    knowledgeSeeds: OUTREACH_KNOWLEDGE,
    listingKnowledgeSeeds: LISTING_SITE_KNOWLEDGE.filter((s) =>
      s.tags.includes("outreach"),
    ),
    factSeeds: OUTREACH_FACTS,
    requiredConnectors: ["gmail"],
    starterPrompts: [
      "Help me win partners: research targets and draft outreach I can approve.",
      "Draft venue outreach for suburbs where we have thin inventory.",
    ],
  },
  {
    id: "ship-product-changes",
    outcome: "Ship product changes",
    summary:
      "Turn a plain-language idea into a gated software delivery path with AI coding help.",
    category: "product",
    teammatePresetIds: ["engineer"],
    flowKeys: ["software-delivery"],
    knowledgeSeeds: SHIP_KNOWLEDGE,
    factSeeds: SHIP_FACTS,
    requiredConnectors: ["github"],
    starterPrompts: [
      "Help me ship a product change: propose software delivery work I can confirm.",
    ],
  },
  {
    id: "know-if-working",
    outcome: "Know if it's working",
    summary:
      "Run a weekly performance digest from Facts — evidence first, then decide next work.",
    category: "insights",
    teammatePresetIds: ["data-analyst"],
    flowKeys: ["weekly-performance"],
    knowledgeSeeds: PERFORMANCE_KNOWLEDGE,
    factSeeds: PERFORMANCE_FACTS,
    requiredConnectors: [],
    starterPrompts: [
      "What do the numbers say this week, and what should we do next?",
    ],
  },
];

export function listPacks(): CapabilityPack[] {
  return CAPABILITY_PACKS;
}

export function getPack(id: string): CapabilityPack | undefined {
  return CAPABILITY_PACKS.find((pack) => pack.id === id);
}

/** Tag used on knowledge notes so activation can upsert by seed key. */
export function packSeedTag(seedKey: string): string {
  // Keep characters that survive knowledge `normalizeTags` (no colons).
  return `pack-seed-${seedKey}`;
}
