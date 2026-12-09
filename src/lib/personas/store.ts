import { sql } from "@/lib/db";
import { createId } from "@/lib/id";
import type {
  PersonaRequirement,
  PersonaSkill,
  PersonaTask,
  PersonaTaskStatus,
  WorkspacePersona,
} from "./types";

type PersonaRow = {
  id: string;
  workspace_id: string;
  organization_id: string;
  persona_key: string;
  teammate_slug: string;
  name: string;
  role: string;
  brief: string;
  skills: unknown;
  requirements: unknown;
  added_by: string;
  added_at: string | Date;
};

type TaskRow = {
  id: string;
  workspace_persona_id: string;
  workspace_id: string;
  organization_id: string;
  title: string;
  brief: string;
  status: string;
  requested_by: string;
  created_at: string | Date;
  updated_at: string | Date;
};

export class PersonaError extends Error {
  readonly code: "invalid" | "not_found" | "conflict";

  constructor(
    message: string,
    code: "invalid" | "not_found" | "conflict" = "invalid",
  ) {
    super(message);
    this.name = "PersonaError";
    this.code = code;
  }
}

function parseJson(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function parseSkills(raw: unknown): PersonaSkill[] {
  const value = parseJson(raw);
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const row = item as Record<string, unknown>;
      const id = String(row.id ?? "").trim();
      const label = String(row.label ?? "").trim();
      if (!id || !label) return null;
      return {
        id,
        label,
        description: String(row.description ?? ""),
      } satisfies PersonaSkill;
    })
    .filter((s): s is PersonaSkill => Boolean(s));
}

function parseRequirements(raw: unknown): PersonaRequirement[] {
  const value = parseJson(raw);
  if (!Array.isArray(value)) return [];
  const out: PersonaRequirement[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = String(row.id ?? "").trim();
    const label = String(row.label ?? "").trim();
    const kind = String(row.kind ?? "").trim();
    if (!id || !label) continue;
    if (
      kind !== "connector" &&
      kind !== "knowledge" &&
      kind !== "human_gate" &&
      kind !== "context" &&
      kind !== "runtime"
    ) {
      continue;
    }
    const requirement: PersonaRequirement = {
      id,
      kind,
      label,
      description: String(row.description ?? ""),
      severity: row.severity === "hard" ? "hard" : "soft",
    };
    if (row.connectorKey) {
      requirement.connectorKey = String(
        row.connectorKey,
      ) as PersonaRequirement["connectorKey"];
    }
    out.push(requirement);
  }
  return out;
}

function toPersona(row: PersonaRow): WorkspacePersona {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    organizationId: row.organization_id,
    personaKey: row.persona_key,
    teammateSlug: row.teammate_slug,
    name: row.name,
    role: row.role,
    brief: row.brief,
    skills: parseSkills(row.skills),
    requirements: parseRequirements(row.requirements),
    addedBy: row.added_by,
    addedAt: new Date(row.added_at).toISOString(),
  };
}

function toTask(row: TaskRow): PersonaTask {
  return {
    id: row.id,
    workspacePersonaId: row.workspace_persona_id,
    workspaceId: row.workspace_id,
    organizationId: row.organization_id,
    title: row.title,
    brief: row.brief,
    status: row.status as PersonaTaskStatus,
    requestedBy: row.requested_by,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  };
}

export async function listWorkspacePersonas(
  workspaceId: string,
): Promise<WorkspacePersona[]> {
  const rows = await sql<PersonaRow>(
    `select id, workspace_id, organization_id, persona_key, teammate_slug,
            name, role, brief, skills, requirements, added_by, added_at
       from workspace_personas
      where workspace_id = $1
      order by added_at asc`,
    [workspaceId],
  );
  return rows.map(toPersona);
}

export async function getWorkspacePersona(input: {
  workspaceId: string;
  personaKey: string;
}): Promise<WorkspacePersona | null> {
  const rows = await sql<PersonaRow>(
    `select id, workspace_id, organization_id, persona_key, teammate_slug,
            name, role, brief, skills, requirements, added_by, added_at
       from workspace_personas
      where workspace_id = $1
        and persona_key = $2
      limit 1`,
    [input.workspaceId, input.personaKey],
  );
  return rows[0] ? toPersona(rows[0]) : null;
}

export async function getWorkspacePersonaById(
  id: string,
): Promise<WorkspacePersona | null> {
  const rows = await sql<PersonaRow>(
    `select id, workspace_id, organization_id, persona_key, teammate_slug,
            name, role, brief, skills, requirements, added_by, added_at
       from workspace_personas
      where id = $1
      limit 1`,
    [id],
  );
  return rows[0] ? toPersona(rows[0]) : null;
}

export async function insertWorkspacePersona(input: {
  workspaceId: string;
  organizationId: string;
  personaKey: string;
  teammateSlug: string;
  name: string;
  role: string;
  brief: string;
  skills: PersonaSkill[];
  requirements: PersonaRequirement[];
  actorSub: string;
}): Promise<WorkspacePersona> {
  const existing = await getWorkspacePersona({
    workspaceId: input.workspaceId,
    personaKey: input.personaKey,
  });
  if (existing) {
    throw new PersonaError(
      `Persona already on this project: ${input.personaKey}`,
      "conflict",
    );
  }

  const id = createId("wper");
  await sql(
    `insert into workspace_personas (
       id, workspace_id, organization_id, persona_key, teammate_slug,
       name, role, brief, skills, requirements, added_by
     ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11)`,
    [
      id,
      input.workspaceId,
      input.organizationId,
      input.personaKey,
      input.teammateSlug,
      input.name,
      input.role,
      input.brief,
      JSON.stringify(input.skills),
      JSON.stringify(input.requirements),
      input.actorSub,
    ],
  );

  const created = await getWorkspacePersonaById(id);
  if (!created) throw new PersonaError("Failed to create persona", "invalid");
  return created;
}

export async function removeWorkspacePersona(input: {
  workspaceId: string;
  personaKey: string;
}): Promise<void> {
  await sql(
    `delete from workspace_personas
      where workspace_id = $1
        and persona_key = $2`,
    [input.workspaceId, input.personaKey],
  );
}

export async function listPersonaTasks(
  workspacePersonaId: string,
): Promise<PersonaTask[]> {
  const rows = await sql<TaskRow>(
    `select id, workspace_persona_id, workspace_id, organization_id,
            title, brief, status, requested_by, created_at, updated_at
       from persona_tasks
      where workspace_persona_id = $1
      order by created_at desc`,
    [workspacePersonaId],
  );
  return rows.map(toTask);
}

export async function getPersonaTask(
  taskId: string,
): Promise<PersonaTask | null> {
  const rows = await sql<TaskRow>(
    `select id, workspace_persona_id, workspace_id, organization_id,
            title, brief, status, requested_by, created_at, updated_at
       from persona_tasks
      where id = $1
      limit 1`,
    [taskId],
  );
  return rows[0] ? toTask(rows[0]) : null;
}

export async function createPersonaTask(input: {
  persona: WorkspacePersona;
  title: string;
  brief: string;
  actorSub: string;
}): Promise<PersonaTask> {
  const title = input.title.trim().slice(0, 200);
  if (!title) throw new PersonaError("Task title is required");

  const id = createId("ptask");
  await sql(
    `insert into persona_tasks (
       id, workspace_persona_id, workspace_id, organization_id,
       title, brief, status, requested_by
     ) values ($1,$2,$3,$4,$5,$6,'open',$7)`,
    [
      id,
      input.persona.id,
      input.persona.workspaceId,
      input.persona.organizationId,
      title,
      input.brief.trim().slice(0, 8000),
      input.actorSub,
    ],
  );

  const rows = await sql<TaskRow>(
    `select id, workspace_persona_id, workspace_id, organization_id,
            title, brief, status, requested_by, created_at, updated_at
       from persona_tasks where id = $1`,
    [id],
  );
  if (!rows[0]) throw new PersonaError("Failed to create task");
  return toTask(rows[0]);
}

export async function updatePersonaTaskStatus(input: {
  taskId: string;
  status: PersonaTaskStatus;
}): Promise<PersonaTask | null> {
  const rows = await sql<TaskRow>(
    `update persona_tasks
        set status = $2, updated_at = now()
      where id = $1
      returning id, workspace_persona_id, workspace_id, organization_id,
                title, brief, status, requested_by, created_at, updated_at`,
    [input.taskId, input.status],
  );
  return rows[0] ? toTask(rows[0]) : null;
}

/** Build the message sent to the teammate runtime for a task. */
export function formatPersonaTaskMessage(input: {
  persona: WorkspacePersona;
  title: string;
  brief: string;
}): string {
  const skills = input.persona.skills
    .map((s) => `- ${s.label}: ${s.description}`)
    .join("\n");
  const requirements = input.persona.requirements
    .map(
      (r) =>
        `- [${r.severity}] ${r.label} (${r.kind}): ${r.description}`,
    )
    .join("\n");

  return [
    `## Task for ${input.persona.name}`,
    "",
    `**Title:** ${input.title.trim()}`,
    "",
    input.brief.trim() || "_No additional brief._",
    "",
    "### Your skillsets for this project",
    skills || "_None listed._",
    "",
    "### Requirements you must respect",
    requirements || "_None listed._",
    "",
    "Produce a concrete plan and first deliverable. Call out any unmet requirements before acting.",
  ].join("\n");
}
