"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import {
  clearTargetObjectiveProposal,
  createTarget,
  getTarget,
  markTargetObjectivesApplied,
  mergeObjectivesForTarget,
  proposeObjectivesTowardTarget,
  saveTargetObjectiveProposal,
  syncTargetStatusFromProgress,
  TargetError,
  updateTarget,
  withProgress,
  type TargetComparator,
  type TargetStatus,
} from "@/lib/targets";
import {
  getWorkspaceProfileById,
  resolveActiveWorkspace,
  updateWorkspaceObjectives,
} from "@/lib/workspace";

export type TargetFormState = { error: string | null };

async function viewerOrg() {
  const viewer = await requireViewer();
  const org = await ensureWorkspace(viewer);
  if (!(await assertOrgAccess(org.id, viewer.sub))) {
    throw new Error("Forbidden");
  }
  return { viewer, org };
}

function parseComparator(raw: string): TargetComparator {
  if (raw === "lte" || raw === "eq" || raw === "gte") return raw;
  return "gte";
}

function parseStatus(raw: string): TargetStatus | undefined {
  if (
    raw === "active" ||
    raw === "achieved" ||
    raw === "paused" ||
    raw === "archived"
  ) {
    return raw;
  }
  return undefined;
}

function revalidateTargetPaths(targetId?: string) {
  revalidatePath("/app/targets");
  revalidatePath("/app/workspace");
  revalidatePath("/app");
  if (targetId) revalidatePath(`/app/targets/${targetId}`);
}

export async function createTargetAction(
  _prev: TargetFormState,
  formData: FormData,
): Promise<TargetFormState> {
  const { viewer, org } = await viewerOrg();
  const workspace = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });

  const title = String(formData.get("title") ?? "");
  const description = String(formData.get("description") ?? "");
  const metricId = String(formData.get("metricId") ?? "").trim();
  const comparator = parseComparator(String(formData.get("comparator") ?? "gte"));
  const targetValueRaw = String(formData.get("targetValue") ?? "").trim();
  const deadline = String(formData.get("deadline") ?? "").trim() || null;
  const targetValue = Number(targetValueRaw);

  try {
    const target = await createTarget({
      workspaceId: workspace.id,
      organizationId: org.id,
      title,
      description,
      metricId,
      comparator,
      targetValue,
      deadline,
      actorSub: viewer.sub,
    });
    revalidateTargetPaths(target.id);
    redirect(`/app/targets/${target.id}`);
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "digest" in error &&
      String((error as { digest?: string }).digest).startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
    const message =
      error instanceof TargetError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Could not create target.";
    return { error: message };
  }
}

export async function updateTargetAction(
  _prev: TargetFormState,
  formData: FormData,
): Promise<TargetFormState> {
  const { viewer, org } = await viewerOrg();
  const targetId = String(formData.get("targetId") ?? "").trim();
  if (!targetId) return { error: "Missing target." };

  const status = parseStatus(String(formData.get("status") ?? ""));
  const title = String(formData.get("title") ?? "");
  const description = String(formData.get("description") ?? "");
  const metricId = String(formData.get("metricId") ?? "").trim();
  const comparator = parseComparator(String(formData.get("comparator") ?? "gte"));
  const targetValueRaw = String(formData.get("targetValue") ?? "").trim();
  const deadline = String(formData.get("deadline") ?? "").trim() || null;

  try {
    await updateTarget(org.id, targetId, {
      title,
      description,
      metricId: metricId || undefined,
      comparator,
      targetValue: Number(targetValueRaw),
      deadline,
      status,
      actorSub: viewer.sub,
    });
    const current = await getTarget(org.id, targetId);
    if (current) {
      await syncTargetStatusFromProgress(current, viewer.sub);
    }
    revalidateTargetPaths(targetId);
    return { error: null };
  } catch (error) {
    const message =
      error instanceof TargetError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Could not update target.";
    return { error: message };
  }
}

export async function proposeTargetObjectivesAction(
  _prev: TargetFormState,
  formData: FormData,
): Promise<TargetFormState> {
  const { viewer, org } = await viewerOrg();
  const targetId = String(formData.get("targetId") ?? "").trim();
  if (!targetId) return { error: "Missing target." };

  try {
    const target = await getTarget(org.id, targetId);
    if (!target) return { error: "Target not found." };
    const profile = await getWorkspaceProfileById(target.workspaceId);
    if (!profile || profile.organizationId !== org.id) {
      return { error: "Workspace not found." };
    }
    const proposal = await proposeObjectivesTowardTarget({
      target,
      existingObjectives: profile.objectives,
    });
    await saveTargetObjectiveProposal({
      organizationId: org.id,
      targetId,
      objectives: proposal.objectives,
      rationale: proposal.rationale,
      actorSub: viewer.sub,
    });
    revalidateTargetPaths(targetId);
    return { error: null };
  } catch (error) {
    const message =
      error instanceof TargetError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Could not propose objectives.";
    return { error: message };
  }
}

export async function confirmTargetObjectivesAction(
  _prev: TargetFormState,
  formData: FormData,
): Promise<TargetFormState> {
  const { viewer, org } = await viewerOrg();
  const targetId = String(formData.get("targetId") ?? "").trim();
  if (!targetId) return { error: "Missing target." };

  try {
    const target = await getTarget(org.id, targetId);
    if (!target) return { error: "Target not found." };
    if (!target.proposedObjectives?.length) {
      return { error: "Nothing to confirm — propose objectives first." };
    }
    const profile = await getWorkspaceProfileById(target.workspaceId);
    if (!profile || profile.organizationId !== org.id) {
      return { error: "Workspace not found." };
    }
    const merged = mergeObjectivesForTarget({
      existing: profile.objectives,
      linkedObjectiveIds: target.linkedObjectiveIds,
      proposed: target.proposedObjectives,
    });
    await updateWorkspaceObjectives({
      workspaceId: target.workspaceId,
      organizationId: org.id,
      actorSub: viewer.sub,
      objectives: merged,
    });
    await markTargetObjectivesApplied({
      organizationId: org.id,
      targetId,
      objectiveIds: target.proposedObjectives.map((o) => o.id),
      actorSub: viewer.sub,
    });
    revalidateTargetPaths(targetId);
    return { error: null };
  } catch (error) {
    const message =
      error instanceof TargetError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Could not apply objectives.";
    return { error: message };
  }
}

export async function dismissTargetObjectivesAction(
  _prev: TargetFormState,
  formData: FormData,
): Promise<TargetFormState> {
  const { viewer, org } = await viewerOrg();
  const targetId = String(formData.get("targetId") ?? "").trim();
  if (!targetId) return { error: "Missing target." };
  try {
    await clearTargetObjectiveProposal({
      organizationId: org.id,
      targetId,
      actorSub: viewer.sub,
    });
    revalidateTargetPaths(targetId);
    return { error: null };
  } catch (error) {
    const message =
      error instanceof TargetError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Could not dismiss proposal.";
    return { error: message };
  }
}

export async function refreshTargetProgressAction(
  _prev: TargetFormState,
  formData: FormData,
): Promise<TargetFormState> {
  const { viewer, org } = await viewerOrg();
  const targetId = String(formData.get("targetId") ?? "").trim();
  if (!targetId) return { error: "Missing target." };
  try {
    const target = await getTarget(org.id, targetId);
    if (!target) return { error: "Target not found." };
    await withProgress(target);
    await syncTargetStatusFromProgress(target, viewer.sub);
    revalidateTargetPaths(targetId);
    return { error: null };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not refresh progress.";
    return { error: message };
  }
}
