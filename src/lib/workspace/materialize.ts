import { activatePack } from "@/lib/packs/activate";
import { getPack } from "@/lib/packs/registry";
import { enableRecommendedConnectors } from "@/lib/workspace/connectors";
import { getWorkspaceTemplate } from "@/lib/workspace/templates";
import { markWorkspaceReady } from "@/lib/workspace/profile";
import type {
  WorkspaceObjective,
  WorkspaceProfile,
  WorkspaceSetupProposal,
} from "@/lib/workspace/types";
import type { RecommendedConnector } from "@/lib/workspace/recommendations";

export type MaterializeResult = {
  profile: WorkspaceProfile;
  activatedPackIds: string[];
  createdTeammateSlugs: string[];
  enabledConnectors: RecommendedConnector[];
};

/**
 * Confirm a setup proposal: activate selected packs, attach recommended
 * project connectors, mark workspace ready.
 * Idempotent pack activation; always writes the ready profile.
 */
export async function materializeWorkspaceSetup(input: {
  workspaceId: string;
  organizationId: string;
  actorSub: string;
  proposal: WorkspaceSetupProposal;
}): Promise<MaterializeResult> {
  const packIds = input.proposal.packIds.filter((id) => Boolean(getPack(id)));
  const template = input.proposal.templateKey
    ? getWorkspaceTemplate(input.proposal.templateKey)
    : undefined;
  const includeListingSeeds = template?.includeListingSeeds ?? false;

  const activatedPackIds: string[] = [];
  const createdTeammateSlugs: string[] = [];

  for (const packId of packIds) {
    const result = await activatePack({
      organizationId: input.organizationId,
      workspaceId: input.workspaceId,
      packId,
      actorSub: input.actorSub,
      includeListingSeeds,
    });
    activatedPackIds.push(packId);
    createdTeammateSlugs.push(...result.createdTeammateSlugs);
  }

  const enabledConnectors = await enableRecommendedConnectors({
    workspaceId: input.workspaceId,
    organizationId: input.organizationId,
    actorSub: input.actorSub,
    packIds,
  });

  const objectives: WorkspaceObjective[] = input.proposal.objectives.map(
    (o, i) => ({
      ...o,
      priority: o.priority || i + 1,
    }),
  );

  const profile = await markWorkspaceReady({
    workspaceId: input.workspaceId,
    organizationId: input.organizationId,
    actorSub: input.actorSub,
    description: input.proposal.description,
    objectives,
    templateKey: input.proposal.templateKey,
  });

  return {
    profile,
    activatedPackIds,
    createdTeammateSlugs: [...new Set(createdTeammateSlugs)],
    enabledConnectors,
  };
}
