"use server";

import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { createId } from "@/lib/id";
import { getPack, listPacks } from "@/lib/packs/registry";
import {
  materializeWorkspaceSetup,
  proposeWorkspaceSetup,
  saveWorkspaceProposal,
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
    await saveWorkspaceProposal({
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

  try {
    await materializeWorkspaceSetup({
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
  const { activatePack } = await import("@/lib/packs/activate");
  const { getWorkspaceProfile } = await import("@/lib/workspace/profile");
  const profile = await getWorkspaceProfile(org.id);
  const templateKey = profile.templateKey;
  const { getWorkspaceTemplate } = await import("@/lib/workspace/templates");
  const includeListingSeeds = templateKey
    ? Boolean(getWorkspaceTemplate(templateKey)?.includeListingSeeds)
    : false;

  try {
    const result = await activatePack({
      organizationId: org.id,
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
