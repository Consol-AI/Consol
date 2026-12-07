import type { ConnectorKey } from "@/lib/integrations/catalog";
import type { FactSourceKind } from "@/lib/facts/types";

/** Outcome-first expertise bundle: teammates + flows + playbooks + metrics. */
export type CapabilityPack = {
  id: string;
  /** Plain-language outcome title (shown on Home). */
  outcome: string;
  /** One short supporting sentence. */
  summary: string;
  category: "growth" | "partnerships" | "product" | "insights";
  teammatePresetIds: string[];
  flowKeys: string[];
  knowledgeSeeds: PackKnowledgeSeed[];
  factSeeds: PackFactSeed[];
  requiredConnectors: ConnectorKey[];
  starterPrompts: string[];
  /** Extra listing-site playbooks (e.g. League Sports dogfood). */
  listingKnowledgeSeeds?: PackKnowledgeSeed[];
};

export type PackKnowledgeSeed = {
  /** Stable key used for idempotent upsert via tag `pack-seed:<key>`. */
  key: string;
  title: string;
  body: string;
  tags: string[];
};

export type PackFactSeed = {
  key: string;
  name: string;
  description: string;
  unit: string;
  tags: string[];
  sourceKind: FactSourceKind;
  /** For static seeds only. */
  staticValue?: unknown;
};

export type ActivatedPackRow = {
  packId: string;
  activatedAt: string;
  activatedBy: string;
};

export type PackConnectorStatus = {
  key: ConnectorKey;
  name: string;
  connected: boolean;
  available: boolean;
  href: string;
};

export type PackStatus = {
  pack: CapabilityPack;
  activated: boolean;
  activatedAt: string | null;
  missingConnectors: PackConnectorStatus[];
  blocked: boolean;
};
