import { sql } from "@/lib/db";
import { createId } from "@/lib/id";
import type {
  WorkspaceObjective,
  WorkspaceProfile,
  WorkspaceSetupProposal,
  WorkspaceSetupStatus,
} from "@/lib/workspace/types";

type Row = {
  id: string;
  organization_id: string;
  name: string;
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
    id: row.id,
    organizationId: row.organization_id,
    name: row.name?.trim() || "Workspace",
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

function defaultNameFromDescription(description: string): string {
  const line = description
    .split(/\n/)
    .map((s) => s.trim())
    .find(Boolean);
  if (!line) return "Workspace";
  return line.slice(0, 60);
}

/** Default empty profile when no row exists yet (tests / pre-create). */
export function emptyWorkspaceProfile(
  organizationId: string,
  id = "",
): WorkspaceProfile {
  return {
    id,
    organizationId,
    name: "Workspace",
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

export async function getWorkspaceProfileById(
  workspaceId: string,
): Promise<WorkspaceProfile | null> {
  const [row] = await sql<Row>(
    `select * from workspace_profiles where id = $1`,
    [workspaceId],
  );
  return row ? toProfile(row) : null;
}

export async function listWorkspaceProfiles(
  organizationId: string,
): Promise<WorkspaceProfile[]> {
  const rows = await sql<Row>(
    `select * from workspace_profiles
     where organization_id = $1
     order by created_at asc, id asc`,
    [organizationId],
  );
  return rows.map(toProfile);
}

export async function createWorkspaceProfile(input: {
  organizationId: string;
  actorSub: string;
  name?: string;
}): Promise<WorkspaceProfile> {
  const id = createId("wsp");
  const name = (input.name?.trim() || "Workspace").slice(0, 80);
  const [row] = await sql<Row>(
    `insert into workspace_profiles (
       id, organization_id, name, description, objectives,
       setup_status, updated_by
     ) values ($1, $2, $3, '', '[]'::jsonb, 'none', $4)
     returning *`,
    [id, input.organizationId, name, input.actorSub],
  );
  return toProfile(row!);
}

export async function renameWorkspaceProfile(input: {
  workspaceId: string;
  actorSub: string;
  name: string;
}): Promise<WorkspaceProfile> {
  const name = input.name.trim().slice(0, 80) || "Workspace";
  const [row] = await sql<Row>(
    `update workspace_profiles
     set name = $1, updated_by = $2, updated_at = now()
     where id = $3
     returning *`,
    [name, input.actorSub, input.workspaceId],
  );
  if (!row) throw new Error("Workspace not found");
  return toProfile(row);
}

/**
 * @deprecated Prefer getWorkspaceProfileById / resolveActiveWorkspace.
 * Kept for call sites that still pass organizationId during migration —
 * returns the earliest workspace for the org, or an empty virtual profile.
 */
export async function getWorkspaceProfile(
  organizationId: string,
): Promise<WorkspaceProfile> {
  const [row] = await sql<Row>(
    `select * from workspace_profiles
     where organization_id = $1
     order by created_at asc, id asc
     limit 1`,
    [organizationId],
  );
  return row ? toProfile(row) : emptyWorkspaceProfile(organizationId);
}

export async function saveWorkspaceProposal(input: {
  workspaceId: string;
  organizationId: string;
  actorSub: string;
  proposal: WorkspaceSetupProposal;
}): Promise<WorkspaceProfile> {
  const name = defaultNameFromDescription(input.proposal.description);
  const [row] = await sql<Row>(
    `update workspace_profiles set
       name = case
         when name = 'Workspace' or name = '' then $1
         else name
       end,
       description = $2,
       objectives = $3::jsonb,
       template_key = $4,
       setup_status = 'proposed',
       proposed_materials = $5::jsonb,
       updated_by = $6,
       updated_at = now()
     where id = $7 and organization_id = $8
     returning *`,
    [
      name,
      input.proposal.description,
      JSON.stringify(input.proposal.objectives),
      input.proposal.templateKey,
      JSON.stringify(input.proposal),
      input.actorSub,
      input.workspaceId,
      input.organizationId,
    ],
  );
  if (!row) throw new Error("Workspace not found");
  return toProfile(row);
}

export async function markWorkspaceReady(input: {
  workspaceId: string;
  organizationId: string;
  actorSub: string;
  description: string;
  objectives: WorkspaceObjective[];
  templateKey: string | null;
  name?: string;
}): Promise<WorkspaceProfile> {
  const name =
    input.name?.trim() ||
    defaultNameFromDescription(input.description) ||
    "Workspace";
  const [row] = await sql<Row>(
    `update workspace_profiles set
       name = case
         when name = 'Workspace' or name = '' then $1
         else name
       end,
       description = $2,
       objectives = $3::jsonb,
       template_key = $4,
       setup_status = 'ready',
       proposed_materials = null,
       updated_by = $5,
       updated_at = now()
     where id = $6 and organization_id = $7
     returning *`,
    [
      name.slice(0, 80),
      input.description,
      JSON.stringify(input.objectives),
      input.templateKey,
      input.actorSub,
      input.workspaceId,
      input.organizationId,
    ],
  );
  if (!row) throw new Error("Workspace not found");
  return toProfile(row);
}

export async function updateWorkspaceObjectives(input: {
  workspaceId: string;
  organizationId: string;
  actorSub: string;
  description?: string;
  objectives: WorkspaceObjective[];
}): Promise<WorkspaceProfile> {
  const current = await getWorkspaceProfileById(input.workspaceId);
  if (!current || current.organizationId !== input.organizationId) {
    throw new Error("Workspace not found");
  }
  const description =
    input.description !== undefined ? input.description : current.description;
  const [row] = await sql<Row>(
    `update workspace_profiles set
       description = $1,
       objectives = $2::jsonb,
       updated_by = $3,
       updated_at = now()
     where id = $4 and organization_id = $5
     returning *`,
    [
      description,
      JSON.stringify(input.objectives),
      input.actorSub,
      input.workspaceId,
      input.organizationId,
    ],
  );
  return toProfile(row!);
}
