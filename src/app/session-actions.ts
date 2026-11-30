"use server";

import { revalidatePath } from "next/cache";
import { requireViewer } from "@/lib/auth";
import {
  archiveChatSession,
  assertSessionAccess,
  renameChatSession,
} from "@/lib/sessions";

export type SessionActionResult = { ok: true } | { ok: false; error: string };

async function ownedSession(sessionId: string) {
  const viewer = await requireViewer();
  const access = await assertSessionAccess(sessionId, viewer.sub);
  return access.ok ? access.session : null;
}

export async function renameSessionAction(
  sessionId: string,
  title: string,
): Promise<SessionActionResult> {
  const session = await ownedSession(sessionId);
  if (!session) return { ok: false, error: "Session not found" };
  if (!title.trim()) return { ok: false, error: "Title can't be empty" };
  await renameChatSession(session.id, title);
  revalidatePath("/app", "layout");
  return { ok: true };
}

/** Archive (or restore) a session. Its messages stay in the database. */
export async function archiveSessionAction(
  sessionId: string,
  archived = true,
): Promise<SessionActionResult> {
  const session = await ownedSession(sessionId);
  if (!session) return { ok: false, error: "Session not found" };
  await archiveChatSession(session.id, archived);
  revalidatePath("/app", "layout");
  return { ok: true };
}
