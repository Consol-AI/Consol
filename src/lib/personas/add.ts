import {
  createTeammateRecord,
  getTeammateBySlug,
  listTeammates,
} from "@/lib/teammates/registry";
import { scaffoldTeammateAgent } from "@/lib/teammates/scaffold";
import type { CreateTeammateInput } from "@/lib/teammates/types";
import { getPersonaDefinition, slugifyPersonaName } from "./catalog";
import { insertWorkspacePersona, PersonaError } from "./store";
import type { WorkspacePersona } from "./types";

async function ensureTeammateForPersona(input: {
  personaKey: string;
  name: string;
  role: string;
  brief: string;
  tools: string[];
  modelId: string;
}): Promise<{ slug: string; created: boolean }> {
  const baseSlug = slugifyPersonaName(input.name) || input.personaKey;
  const existing = await getTeammateBySlug(baseSlug);
  if (existing) return { slug: existing.slug, created: false };

  const all = await listTeammates();
  let slug = baseSlug;
  let n = 2;
  while (all.some((t) => t.slug === slug)) {
    slug = `${baseSlug}-${n}`;
    n += 1;
  }

  const teammateInput: CreateTeammateInput = {
    name: input.name,
    slug,
    presetId: input.personaKey,
    role: input.role,
    brief: input.brief,
    modelId: input.modelId,
    modelParams: [
      { id: "reasoning_effort", value: "high" },
      { id: "fast", value: "true" },
    ],
    tools: input.tools,
  };

  // Scaffold uses preset instructions when presetId is known; write a
  // synthetic path via brief + role. Instructions live in the persona catalog
  // and are baked into bot/instructions.md through getPreset when registered.
  await scaffoldTeammateAgent(teammateInput);
  await createTeammateRecord(teammateInput);
  return { slug, created: true };
}

/**
 * Add a catalog persona to a project: scaffold the teammate if needed,
 * snapshot skills/requirements onto the project membership.
 */
export async function addPersonaToProject(input: {
  workspaceId: string;
  organizationId: string;
  personaKey: string;
  actorSub: string;
}): Promise<{ persona: WorkspacePersona; teammateCreated: boolean }> {
  const def = getPersonaDefinition(input.personaKey);
  if (!def) {
    throw new PersonaError(`Unknown persona: ${input.personaKey}`, "not_found");
  }

  const { slug, created } = await ensureTeammateForPersona({
    personaKey: def.key,
    name: def.label,
    role: def.role,
    brief: def.briefTemplate,
    tools: def.tools,
    modelId: def.modelId,
  });

  const persona = await insertWorkspacePersona({
    workspaceId: input.workspaceId,
    organizationId: input.organizationId,
    personaKey: def.key,
    teammateSlug: slug,
    name: def.label,
    role: def.role,
    brief: def.briefTemplate,
    skills: def.skills,
    requirements: def.requirements,
    actorSub: input.actorSub,
  });

  return { persona, teammateCreated: created };
}
