"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { createId } from "@/lib/id";
import { getPack, listPacks } from "@/lib/packs/registry";
import {
  createWorkspaceProfile,
  disableWorkspaceConnector,
  enableWorkspaceConnector,
  getWorkspaceProfileById,
  listWorkspaceProfiles,
  materializeWorkspaceSetup,
  proposeWorkspaceSetup,
  resolveActiveWorkspace,
  saveWorkspaceProposal,
  writeActiveWorkspaceId,
} from "@/lib/workspace";
import type {
  WorkspaceObjective,
  WorkspaceSetupProposal,
} from "@/lib/workspace/types";

export type WorkspaceActionState = {
  error?: string;
  proposal?: WorkspaceSetupProposal;
};

function isRedirectError(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      "digest" in error &&
      String((error as { digest?: string }).digest).startsWith("NEXT_REDIRECT"),
  );
}

function parseObjectives(formData: FormData): WorkspaceObjective[] {
  const raw = String(formData.get("objectivesJson") ?? "").trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item, i) => {
        if (!item || typeof item !== "object") return null;
        const row = item as Record<string, unknown>;
        const title = String(row.title ?? "").trim();
        if (!title) return null;
        return {
          id: String(row.id ?? createId("obj")),
          title: title.slice(0, 200),
          successSignal: String(row.successSignal ?? "").slice(0, 400),
          priority: Number(row.priority) || i + 1,
        } satisfies WorkspaceObjective;
      })
      .filter((o): o is WorkspaceObjective => Boolean(o));
  } catch {
    return [];
  }
}

function parsePackIds(formData: FormData): string[] {
  const selected = formData.getAll("packId").map(String);
  if (selected.length > 0) {
    return selected.filter((id) => Boolean(getPack(id)));
  }
  const raw = String(formData.get("packIdsJson") ?? "").trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.map(String).filter((id) => Boolean(getPack(id)))
      : [];
  } catch {
    return [];
  }
}

/** Step 1: template or description → store proposal for review. */
export async function proposeWorkspaceAction(
  _prev: WorkspaceActionState,
  formData: FormData,
): Promise<WorkspaceActionState> {
  let viewer;
  try {
    viewer = await requireViewer();
  } catch {
    return { error: "Sign in required." };
  }

  const templateKey = String(formData.get("templateKey") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();

  try {
    const proposal = await proposeWorkspaceSetup({
      templateKey: templateKey || null,
      description: description || null,
    });
    const org = await ensureWorkspace(viewer);
    let active = await resolveActiveWorkspace({
      organizationId: org.id,
      actorSub: viewer.sub,
    });
    if (!active.id) {
      active = await createWorkspaceProfile({
        organizationId: org.id,
        actorSub: viewer.sub,
        name: "Workspace",
      });
    }
    await writeActiveWorkspaceId(active.id);
    await saveWorkspaceProposal({
      workspaceId: active.id,
      organizationId: org.id,
      actorSub: viewer.sub,
      proposal,
    });
    return { proposal };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not draft setup.";
    return { error: message };
  }
}

/** Step 2: confirm edited proposal → materialize packs + ready status. */
export async function confirmWorkspaceSetupAction(
  _prev: WorkspaceActionState,
  formData: FormData,
): Promise<WorkspaceActionState> {
  let viewer;
  try {
    viewer = await requireViewer();
  } catch {
    return { error: "Sign in required." };
  }

  const description = String(formData.get("description") ?? "").trim();
  const templateKeyRaw = String(formData.get("templateKey") ?? "").trim();
  const rationale = String(formData.get("rationale") ?? "").trim();
  const packIds = parsePackIds(formData);
  const objectives = parseObjectives(formData);

  if (!description && packIds.length === 0) {
    return {
      error: "Add a description or select at least one capability pack.",
    };
  }

  const proposal: WorkspaceSetupProposal = {
    description: description.slice(0, 4000),
    objectives,
    packIds,
    templateKey: templateKeyRaw || null,
    rationale: rationale.slice(0, 1000),
  };

  const org = await ensureWorkspace(viewer);
  let active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });
  if (!active.id) {
    active = await createWorkspaceProfile({
      organizationId: org.id,
      actorSub: viewer.sub,
      name: "Workspace",
    });
  }

  try {
    await writeActiveWorkspaceId(active.id);
    await materializeWorkspaceSetup({
      workspaceId: active.id,
      organizationId: org.id,
      actorSub: viewer.sub,
      proposal,
    });
    redirect("/app/workspace");
  } catch (error) {
    if (isRedirectError(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Could not set up workspace.";
    return { error: message, proposal };
  }
}

/** From the hub: activate one more pack without re-running full setup. */
export async function addWorkspacePackAction(
  _prev: WorkspaceActionState,
  formData: FormData,
): Promise<WorkspaceActionState> {
  let viewer;
  try {
    viewer = await requireViewer();
  } catch {
    return { error: "Sign in required." };
  }

  const packId = String(formData.get("packId") ?? "").trim();
  if (!getPack(packId)) return { error: "Unknown capability pack." };

  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });
  if (!active.id) return { error: "Create a workspace first." };
  const { activatePack } = await import("@/lib/packs/activate");
  const templateKey = active.templateKey;
  const { getWorkspaceTemplate } = await import("@/lib/workspace/templates");
  const includeListingSeeds = templateKey
    ? Boolean(getWorkspaceTemplate(templateKey)?.includeListingSeeds)
    : false;

  try {
    const result = await activatePack({
      organizationId: org.id,
      workspaceId: active.id,
      packId,
      actorSub: viewer.sub,
      includeListingSeeds,
    });
    redirect(result.sessionHref);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Could not activate pack.";
    return { error: message };
  }
}

/** Create another workspace in the org and switch to it for setup. */
export async function createWorkspaceAction(
  _prev: WorkspaceActionState,
  formData: FormData,
): Promise<WorkspaceActionState> {
  let viewer;
  try {
    viewer = await requireViewer();
  } catch {
    return { error: "Sign in required." };
  }

  const name = String(formData.get("name") ?? "").trim().slice(0, 80);
  const org = await ensureWorkspace(viewer);

  try {
    const created = await createWorkspaceProfile({
      organizationId: org.id,
      actorSub: viewer.sub,
      name: name || "New project",
    });
    await writeActiveWorkspaceId(created.id);
    redirect("/app/workspace/setup");
  } catch (error) {
    if (isRedirectError(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Could not create workspace.";
    return { error: message };
  }
}

/** Attach an org connector to the active project. */
export async function enableProjectConnectorAction(
  _prev: WorkspaceActionState,
  formData: FormData,
): Promise<WorkspaceActionState> {
  let viewer;
  try {
    viewer = await requireViewer();
  } catch {
    return { error: "Sign in required." };
  }

  const connectorKey = String(formData.get("connectorKey") ?? "").trim();
  if (!connectorKey) return { error: "Pick a connector." };

  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });
  if (!active.id) return { error: "Create a project first." };

  try {
    const row = await enableWorkspaceConnector({
      workspaceId: active.id,
      organizationId: org.id,
      connectorKey,
      actorSub: viewer.sub,
    });
    if (!row) return { error: "Unknown connector." };
    revalidatePath("/app/workspace");
    return {};
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not add connector.";
    return { error: message };
  }
}

/** Remove a connector from the active project (org OAuth stays). */
export async function disableProjectConnectorAction(
  _prev: WorkspaceActionState,
  formData: FormData,
): Promise<WorkspaceActionState> {
  let viewer;
  try {
    viewer = await requireViewer();
  } catch {
    return { error: "Sign in required." };
  }

  const connectorKey = String(formData.get("connectorKey") ?? "").trim();
  if (!connectorKey) return { error: "Pick a connector." };

  const org = await ensureWorkspace(viewer);
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });
  if (!active.id) return { error: "Create a project first." };

  try {
    await disableWorkspaceConnector({
      workspaceId: active.id,
      connectorKey,
    });
    revalidatePath("/app/workspace");
    return {};
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not remove connector.";
    return { error: message };
  }
}

/** Switch the active workspace cookie and reload the hub. */
export async function switchWorkspaceAction(
  _prev: WorkspaceActionState,
  formData: FormData,
): Promise<WorkspaceActionState> {
  let viewer;
  try {
    viewer = await requireViewer();
  } catch {
    return { error: "Sign in required." };
  }

  const workspaceId = String(formData.get("workspaceId") ?? "").trim();
  if (!workspaceId) return { error: "Pick a workspace." };

  const org = await ensureWorkspace(viewer);
  const profile = await getWorkspaceProfileById(workspaceId);
  if (!profile || profile.organizationId !== org.id) {
    return { error: "Workspace not found." };
  }

  try {
    await writeActiveWorkspaceId(profile.id);
    redirect(
      profile.setupStatus === "ready" ? "/app/workspace" : "/app/workspace/setup",
    );
  } catch (error) {
    if (isRedirectError(error)) throw error;
    const message =
      error instanceof Error ? error.message : "Could not switch workspace.";
    return { error: message };
  }
}

/** Expose pack catalog to client forms without importing server modules. */
export async function listPackOptionsAction(): Promise<
  { id: string; outcome: string; summary: string }[]
> {
  await requireViewer();
  return listPacks().map((p) => ({
    id: p.id,
    outcome: p.outcome,
    summary: p.summary,
  }));
}

/** Lightweight list for the switcher UI. */
export async function listWorkspaceOptionsAction(): Promise<
  { id: string; name: string; setupStatus: string }[]
> {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  const rows = await listWorkspaceProfiles(org.id);
  return rows.map((w) => ({
    id: w.id,
    name: w.name,
    setupStatus: w.setupStatus,
  }));
}
