"use server";

import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/auth";
import { ensureWorkspace } from "@/lib/factory";
import { activatePack } from "@/lib/packs";
import { getPack } from "@/lib/packs/registry";

export type ActivatePackState = {
  error?: string;
};

export async function activatePackAction(
  _prev: ActivatePackState,
  formData: FormData,
): Promise<ActivatePackState> {
  let viewer;
  try {
    viewer = await requireViewer();
  } catch {
    return { error: "Sign in required." };
  }

  const packId = String(formData.get("packId") ?? "").trim();
  if (!packId || !getPack(packId)) {
    return { error: "Unknown capability pack." };
  }

  const org = await ensureWorkspace(viewer);
  const { resolveActiveWorkspace, writeActiveWorkspaceId } = await import(
    "@/lib/workspace"
  );
  const active = await resolveActiveWorkspace({
    organizationId: org.id,
    actorSub: viewer.sub,
  });
  if (!active.id) {
    return { error: "Set up a workspace before activating packs." };
  }

  try {
    await writeActiveWorkspaceId(active.id);
    const result = await activatePack({
      organizationId: org.id,
      workspaceId: active.id,
      packId,
      actorSub: viewer.sub,
    });
    redirect(result.sessionHref);
  } catch (error) {
    // Next.js redirect throws; rethrow so navigation still happens.
    if (
      error &&
      typeof error === "object" &&
      "digest" in error &&
      String((error as { digest?: string }).digest).startsWith("NEXT_REDIRECT")
    ) {
      throw error;
    }
    const message =
      error instanceof Error ? error.message : "Could not activate pack.";
    return { error: message };
  }
}
