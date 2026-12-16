"use server";

import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import {
  addPersonaToProject,
  createPersonaTask,
  getWorkspacePersona,
  PersonaError,
  removeWorkspacePersona,
} from "@/lib/personas";
import { checkPersonaReadiness } from "@/lib/personas/readiness";
import { resolveActiveWorkspace } from "@/lib/workspace";

export type PersonaActionState = {
  error?: string;
};

function isRedirectError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "digest" in error &&
      String((error as { digest?: string }).digest).startsWith("NEXT_REDIRECT"),
  );
}

async function activeProject() {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });
  if (!active.id) {
    throw new PersonaError("Create a project first.", "invalid");
  }
  return { viewer, org, active };
}

/** Add a catalog persona (with its skillsets + requirements) to the project. */
export async function addPersonaToProjectAction(
  _prev: PersonaActionState,
  formData: FormData,
): Promise<PersonaActionState> {
  try {
    const { viewer, org, active } = await activeProject();
    const personaKey = String(formData.get("personaKey") ?? "").trim();
    if (!personaKey) return { error: "Pick a persona." };

    const { persona } = await addPersonaToProject({
      workspaceId: active.id,
      organizationId: org.id,
      personaKey,
      actorSub: viewer.sub,
    });

    redirect(`/app/personas/${persona.personaKey}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof PersonaError) return { error: error.message };
    try {
      await requireViewer();
    } catch {
      return { error: "Sign in required. Set CONSOL_DEMO_AUTH=1 locally." };
    }
    return {
      error: error instanceof Error ? error.message : "Could not add persona.",
    };
  }
}

export async function removePersonaFromProjectAction(
  _prev: PersonaActionState,
  formData: FormData,
): Promise<PersonaActionState> {
  try {
    const { active } = await activeProject();
    const personaKey = String(formData.get("personaKey") ?? "").trim();
    if (!personaKey) return { error: "Missing persona." };
    await removeWorkspacePersona({
      workspaceId: active.id,
      personaKey,
    });
    redirect("/app/personas");
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof PersonaError) return { error: error.message };
    return {
      error:
        error instanceof Error ? error.message : "Could not remove persona.",
    };
  }
}

/**
 * Request a task from a project persona. Hard unmet connector requirements
 * block start; supplying a brief satisfies hard context/knowledge checks.
 */
export async function requestPersonaTaskAction(
  _prev: PersonaActionState,
  formData: FormData,
): Promise<PersonaActionState> {
  try {
    const { viewer, active } = await activeProject();
    const personaKey = String(formData.get("personaKey") ?? "").trim();
    const title = String(formData.get("title") ?? "").trim();
    const brief = String(formData.get("brief") ?? "").trim();

    if (!personaKey) return { error: "Missing persona." };
    if (!title) return { error: "Task title is required." };

    const persona = await getWorkspacePersona({
      workspaceId: active.id,
      personaKey,
    });
    if (!persona) return { error: "Add this persona to the project first." };

    const readiness = await checkPersonaReadiness(persona, {
      contextSatisfied: brief.length > 0 || title.length > 0,
    });
    const blocking = readiness.hardUnmet.filter(
      (c) => c.requirement.kind === "connector",
    );
    if (blocking.length > 0) {
      const labels = blocking.map((c) => c.requirement.label).join(", ");
      return {
        error: `Meet required setup first: ${labels}.`,
      };
    }

    const task = await createPersonaTask({
      persona,
      title,
      brief,
      actorSub: viewer.sub,
    });

    redirect(
      `/app/teammates/${persona.teammateSlug}?task=${encodeURIComponent(task.id)}`,
    );
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof PersonaError) return { error: error.message };
    return {
      error: error instanceof Error ? error.message : "Could not create task.",
    };
  }
}
