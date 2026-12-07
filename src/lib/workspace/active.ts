import { cache } from "react";
import { cookies } from "next/headers";
import {
  emptyWorkspaceProfile,
  getWorkspaceProfileById,
  listWorkspaceProfiles,
} from "@/lib/workspace/profile";
import type { WorkspaceProfile } from "@/lib/workspace/types";

/** Cookie holding the viewer's active workspace_profiles.id. */
export const ACTIVE_WORKSPACE_COOKIE = "consol_workspace";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year

export function activeWorkspaceCookieOptions(secure: boolean) {
  return {
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  };
}

export async function readActiveWorkspaceId(): Promise<string | null> {
  const jar = await cookies();
  const value = jar.get(ACTIVE_WORKSPACE_COOKIE)?.value?.trim();
  return value || null;
}

/** Only call from Server Actions / Route Handlers. */
export async function writeActiveWorkspaceId(workspaceId: string): Promise<void> {
  const jar = await cookies();
  const secure = process.env.NODE_ENV === "production";
  jar.set(
    ACTIVE_WORKSPACE_COOKIE,
    workspaceId,
    activeWorkspaceCookieOptions(secure),
  );
}

/**
 * Resolve the active workspace for an org (read-only — no cookie writes).
 * Cookie if valid for this org, else earliest workspace, else an empty
 * virtual profile (id "") until a Server Action creates the first row.
 */
async function resolveActiveWorkspaceUncached(
  organizationId: string,
): Promise<WorkspaceProfile> {
  const workspaces = await listWorkspaceProfiles(organizationId);
  const cookieId = await readActiveWorkspaceId();

  if (cookieId) {
    const fromCookie = workspaces.find((w) => w.id === cookieId);
    if (fromCookie) return fromCookie;
    const orphan = await getWorkspaceProfileById(cookieId);
    if (orphan && orphan.organizationId === organizationId) return orphan;
  }

  if (workspaces[0]) return workspaces[0];
  return emptyWorkspaceProfile(organizationId);
}

const resolveActiveWorkspaceCached = cache(
  async (organizationId: string) =>
    resolveActiveWorkspaceUncached(organizationId),
);

/** Per-request memo so layout + pages share one active-workspace lookup. */
export async function resolveActiveWorkspace(input: {
  organizationId: string;
  /** Kept for call-site symmetry; creation happens in Server Actions. */
  actorSub?: string;
}): Promise<WorkspaceProfile> {
  return resolveActiveWorkspaceCached(input.organizationId);
}
