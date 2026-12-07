import { sql } from "@/lib/db";
import { createId } from "@/lib/id";
import type {
  WorkspaceObjective,
  WorkspaceProfile,
  WorkspaceSetupProposal,
  WorkspaceSetupStatus,
} from "@/lib/workspace/types";

type Row = {
  organization_id: string;
  description: string;
  objectives: unknown;
  template_key: string | null;
  setup_status: string;
  proposed_materials: unknown;
  updated_by: string | null;
  created_at: string | Date;
  updated_at: string | Date;
};

function parseObjectives(raw: unknown): WorkspaceObjective[] {
  const value = typeof raw === "string" ? safeJson(raw) : raw;
  if (!Array.isArray(value)) return [];
  const out: WorkspaceObjective[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const title = String(row.title ?? "").trim();
    if (!title) continue;
    out.push({
      id: String(row.id ?? createId("obj")),
      title: title.slice(0, 200),
      successSignal: String(row.successSignal ?? row.success_signal ?? "").slice(
        0,
        400,
      ),
      priority: Number(row.priority) || out.length + 1,
    });
  }
  return out.sort((a, b) => a.priority - b.priority);
}

function safeJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function parseProposal(raw: unknown): WorkspaceSetupProposal | null {
  const value = typeof raw === "string" ? safeJson(raw) : raw;
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const packIds = Array.isArray(row.packIds)
    ? row.packIds.map(String).filter(Boolean)
    : [];
  return {
    description: String(row.description ?? "").slice(0, 4000),
    objectives: parseObjectives(row.objectives),
    packIds,
    templateKey:
      typeof row.templateKey === "string" && row.templateKey
        ? row.templateKey
        : null,
    rationale: String(row.rationale ?? "").slice(0, 1000),
  };
}

function toProfile(row: Row): WorkspaceProfile {
  const status = row.setup_status;
  const setupStatus: WorkspaceSetupStatus =
    status === "proposed" || status === "ready" ? status : "none";
  return {
    organizationId: row.organization_id,
    description: row.description ?? "",
    objectives: parseObjectives(row.objectives),
    templateKey: row.template_key,
    setupStatus,
    proposedMaterials: parseProposal(row.proposed_materials),
    updatedBy: row.updated_by,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

/** Default empty profile when no row exists yet. */
export function emptyWorkspaceProfile(
  organizationId: string,
): WorkspaceProfile {
  return {
    organizationId,
    description: "",
    objectives: [],
    templateKey: null,
    setupStatus: "none",
    proposedMaterials: null,
    updatedBy: null,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };
}

export async function getWorkspaceProfile(
  organizationId: string,
): Promise<WorkspaceProfile> {
  const [row] = await sql<Row>(
    `select * from workspace_profiles where organization_id = $1`,
    [organizationId],
  );
  return row ? toProfile(row) : emptyWorkspaceProfile(organizationId);
}

export async function saveWorkspaceProposal(input: {
  organizationId: string;
  actorSub: string;
  proposal: WorkspaceSetupProposal;
}): Promise<WorkspaceProfile> {
  const [row] = await sql<Row>(
    `insert into workspace_profiles (
       organization_id, description, objectives, template_key,
       setup_status, proposed_materials, updated_by
     ) values ($1, $2, $3::jsonb, $4, 'proposed', $5::jsonb, $6)
     on conflict (organization_id) do update set
       description = excluded.description,
       objectives = excluded.objectives,
       template_key = excluded.template_key,
       setup_status = 'proposed',
       proposed_materials = excluded.proposed_materials,
       updated_by = excluded.updated_by,
       updated_at = now()
     returning *`,
    [
      input.organizationId,
      input.proposal.description,
      JSON.stringify(input.proposal.objectives),
      input.proposal.templateKey,
      JSON.stringify(input.proposal),
      input.actorSub,
    ],
  );
  return toProfile(row!);
}

export async function markWorkspaceReady(input: {
  organizationId: string;
  actorSub: string;
  description: string;
  objectives: WorkspaceObjective[];
  templateKey: string | null;
}): Promise<WorkspaceProfile> {
  const [row] = await sql<Row>(
    `insert into workspace_profiles (
       organization_id, description, objectives, template_key,
       setup_status, proposed_materials, updated_by
     ) values ($1, $2, $3::jsonb, $4, 'ready', null, $5)
     on conflict (organization_id) do update set
       description = excluded.description,
       objectives = excluded.objectives,
       template_key = excluded.template_key,
       setup_status = 'ready',
       proposed_materials = null,
       updated_by = excluded.updated_by,
       updated_at = now()
     returning *`,
    [
      input.organizationId,
      input.description,
      JSON.stringify(input.objectives),
      input.templateKey,
      input.actorSub,
    ],
  );
  return toProfile(row!);
}

export async function updateWorkspaceObjectives(input: {
  organizationId: string;
  actorSub: string;
  description?: string;
  objectives: WorkspaceObjective[];
}): Promise<WorkspaceProfile> {
  const current = await getWorkspaceProfile(input.organizationId);
  const description =
    input.description !== undefined ? input.description : current.description;
  const [row] = await sql<Row>(
    `insert into workspace_profiles (
       organization_id, description, objectives, template_key,
       setup_status, proposed_materials, updated_by
     ) values ($1, $2, $3::jsonb, $4, $5, $6::jsonb, $7)
     on conflict (organization_id) do update set
       description = excluded.description,
       objectives = excluded.objectives,
       updated_by = excluded.updated_by,
       updated_at = now()
     returning *`,
    [
      input.organizationId,
      description,
      JSON.stringify(input.objectives),
      current.templateKey,
      current.setupStatus === "none" ? "none" : current.setupStatus,
      current.proposedMaterials
        ? JSON.stringify(current.proposedMaterials)
        : null,
      input.actorSub,
    ],
  );
  return toProfile(row!);
}
