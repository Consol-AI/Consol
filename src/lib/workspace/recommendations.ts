import type { ConnectorKey } from "@/lib/integrations/catalog";
import { getConnector } from "@/lib/integrations/catalog";
import { getPack } from "@/lib/packs/registry";
import { getPreset } from "@/lib/teammates/presets";

/** Soft connector hints beyond a pack's hard requirements. */
const PACK_CONNECTOR_HINTS: Record<string, ConnectorKey[]> = {
  "grow-search-traffic": ["search-console"],
  "know-if-working": ["google-analytics"],
  "win-partners": ["gmail"],
  "ship-product-changes": ["github"],
};

export type RecommendedAgent = {
  presetId: string;
  label: string;
  role: string;
  description: string;
};

export type RecommendedConnector = {
  key: ConnectorKey;
  name: string;
  description: string;
  href: string;
  /** True when a selected pack cannot run fully without this connector. */
  required: boolean;
};

/** Agents implied by selected capability packs. */
export function recommendAgentsForPacks(packIds: string[]): RecommendedAgent[] {
  const seen = new Set<string>();
  const out: RecommendedAgent[] = [];
  for (const packId of packIds) {
    const pack = getPack(packId);
    if (!pack) continue;
    for (const presetId of pack.teammatePresetIds) {
      if (seen.has(presetId)) continue;
      const preset = getPreset(presetId);
      if (!preset) continue;
      seen.add(presetId);
      out.push({
        presetId: preset.id,
        label: preset.label,
        role: preset.role,
        description: preset.description,
      });
    }
  }
  return out;
}

/** Connectors implied by selected packs (required + soft hints). */
export function recommendConnectorsForPacks(
  packIds: string[],
): RecommendedConnector[] {
  const required = new Set<ConnectorKey>();
  const hinted = new Set<ConnectorKey>();

  for (const packId of packIds) {
    const pack = getPack(packId);
    if (!pack) continue;
    for (const key of pack.requiredConnectors) required.add(key);
    for (const key of PACK_CONNECTOR_HINTS[packId] ?? []) hinted.add(key);
  }

  const keys = [...new Set([...required, ...hinted])];
  const out: RecommendedConnector[] = [];
  for (const key of keys) {
    const def = getConnector(key);
    if (!def) continue;
    out.push({
      key,
      name: def.name,
      description: def.description,
      href: def.href,
      required: required.has(key),
    });
  }
  return out;
}
