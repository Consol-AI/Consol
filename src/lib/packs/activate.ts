import { createMetric, FactError, listMetrics } from "@/lib/facts";
import { getFlow } from "@/lib/flows";
import { knowledgeBaseForOrg, NOTES_SOURCE_ID } from "@/lib/knowledge";
import { getPack, packSeedTag } from "@/lib/packs/registry";
import {
  isPackActivated,
  recordPackActivation,
} from "@/lib/packs/store";
import type { CapabilityPack, PackKnowledgeSeed } from "@/lib/packs/types";
import { getPreset, slugifyName } from "@/lib/teammates/presets";
import {
  createTeammateRecord,
  getTeammateBySlug,
  listTeammates,
} from "@/lib/teammates/registry";
import { scaffoldTeammateAgent } from "@/lib/teammates/scaffold";
import type { CreateTeammateInput } from "@/lib/teammates/types";
import { workspaceRoomHref } from "@/lib/sessions/suggestions";

export type ActivatePackResult = {
  pack: CapabilityPack;
  createdTeammateSlugs: string[];
  seededKnowledgeKeys: string[];
  seededFactKeys: string[];
  flowKeys: string[];
  /** Session URL with the pack starter prompt. */
  sessionHref: string;
  alreadyActivated: boolean;
};

function knowledgeSeedsFor(pack: CapabilityPack): PackKnowledgeSeed[] {
  return [...pack.knowledgeSeeds, ...(pack.listingKnowledgeSeeds ?? [])];
}

async function ensureTeammateFromPreset(
  presetId: string,
): Promise<{ slug: string; created: boolean }> {
  const preset = getPreset(presetId);
  if (!preset) throw new Error(`Unknown teammate preset: ${presetId}`);

  const baseSlug = slugifyName(preset.label) || presetId;
  const existing = await getTeammateBySlug(baseSlug);
  if (existing) return { slug: existing.slug, created: false };

  // Avoid collisions with differently named teammates.
  const all = await listTeammates();
  let slug = baseSlug;
  let n = 2;
  while (all.some((t) => t.slug === slug)) {
    slug = `${baseSlug}-${n}`;
    n += 1;
  }

  const input: CreateTeammateInput = {
    name: preset.label,
    slug,
    presetId: preset.id,
    role: preset.role,
    brief: preset.briefTemplate,
    modelId: preset.model.id,
    modelParams: preset.model.params,
    tools: preset.tools,
  };
  await scaffoldTeammateAgent(input);
  await createTeammateRecord(input);
  return { slug, created: true };
}

async function ensureKnowledgeSeed(
  organizationId: string,
  actorSub: string,
  seed: PackKnowledgeSeed,
): Promise<boolean> {
  const kb = knowledgeBaseForOrg(organizationId);
  const tag = packSeedTag(seed.key);
  const existing = (await kb.list({ tags: [tag] }))[0];
  const tags = [...new Set([...seed.tags, tag, "pack"])];
  if (existing) {
    await kb.write(NOTES_SOURCE_ID, {
      localId: existing.localId,
      title: seed.title,
      body: seed.body,
      tags,
      actorSub,
      provenance: {
        requestedBy: actorSub,
        requestedAt: new Date().toISOString(),
        origin: { type: "capability-pack", seed_key: seed.key },
      },
    });
    return false;
  }
  await kb.write(NOTES_SOURCE_ID, {
    title: seed.title,
    body: seed.body,
    tags,
    actorSub,
    provenance: {
      requestedBy: actorSub,
      requestedAt: new Date().toISOString(),
      origin: { type: "capability-pack", seed_key: seed.key },
    },
  });
  return true;
}

async function ensureFactSeed(
  organizationId: string,
  actorSub: string,
  pack: CapabilityPack,
  seed: CapabilityPack["factSeeds"][number],
): Promise<boolean> {
  const metrics = await listMetrics(organizationId);
  if (metrics.some((m) => m.key === seed.key)) return false;
  try {
    await createMetric(organizationId, {
      key: seed.key,
      name: seed.name,
      description: seed.description,
      unit: seed.unit,
      tags: [...seed.tags, `pack:${pack.id}`],
      sourceKind: seed.sourceKind,
      sourceConfig:
        seed.sourceKind === "static"
          ? { value: seed.staticValue ?? null }
          : {},
      enabled: true,
      actorSub,
    });
    return true;
  } catch (error) {
    if (error instanceof FactError && /already exists|unique|duplicate/i.test(error.message)) {
      return false;
    }
    throw error;
  }
}

/**
 * Activate a capability pack for the workspace: teammates, knowledge,
 * facts, and a Forge session starter. Idempotent on re-activation.
 */
export async function activatePack(input: {
  organizationId: string;
  /** Workspace that owns this activation (no cross-workspace bleed). */
  workspaceId: string;
  packId: string;
  actorSub: string;
  /** When true, also seed listing-site (League Sports–shaped) playbooks. */
  includeListingSeeds?: boolean;
}): Promise<ActivatePackResult> {
  const pack = getPack(input.packId);
  if (!pack) throw new Error(`Unknown capability pack: ${input.packId}`);

  for (const flowKey of pack.flowKeys) {
    if (!getFlow(flowKey)) {
      throw new Error(`Pack ${pack.id} references missing flow: ${flowKey}`);
    }
  }

  const alreadyActivated = await isPackActivated(
    input.workspaceId,
    pack.id,
  );

  const createdTeammateSlugs: string[] = [];
  for (const presetId of pack.teammatePresetIds) {
    const { slug, created } = await ensureTeammateFromPreset(presetId);
    if (created) createdTeammateSlugs.push(slug);
  }

  const seededKnowledgeKeys: string[] = [];
  // Listing-site (League Sports–shaped) playbooks ship with growth/outreach
  // unless explicitly disabled.
  const includeListing = input.includeListingSeeds !== false;
  const seeds = knowledgeSeedsFor(pack).filter(
    (seed) => includeListing || !seed.tags.includes("listing-site"),
  );
  for (const seed of seeds) {
    const created = await ensureKnowledgeSeed(
      input.organizationId,
      input.actorSub,
      seed,
    );
    if (created) seededKnowledgeKeys.push(seed.key);
  }

  const seededFactKeys: string[] = [];
  for (const seed of pack.factSeeds) {
    const created = await ensureFactSeed(
      input.organizationId,
      input.actorSub,
      pack,
      seed,
    );
    if (created) seededFactKeys.push(seed.key);
  }

  await recordPackActivation({
    organizationId: input.organizationId,
    workspaceId: input.workspaceId,
    packId: pack.id,
    actorSub: input.actorSub,
  });

  const starter =
    pack.starterPrompts[0] ??
    `Help me with: ${pack.outcome}`;

  return {
    pack,
    createdTeammateSlugs,
    seededKnowledgeKeys,
    seededFactKeys,
    flowKeys: pack.flowKeys,
    sessionHref: workspaceRoomHref(starter),
    alreadyActivated,
  };
}
