import { sql } from "@/lib/db";
import { assertOrgAccess } from "@/lib/factory";
import { createId } from "@/lib/id";
import { deriveTitle, TITLE_MAX, UNTITLED_SESSION } from "@/lib/sessions/turns";

export { deriveTitle, toChatTurns, UNTITLED_SESSION } from "@/lib/sessions/turns";

/** A Home chat thread. Shown as a "Session" in the UI. */
export type ChatSession = {
  id: string;
  organization_id: string;
  /** Creator's sub; null means shared with the org (e.g. the legacy thread). */
  created_by: string | null;
  title: string;
  archived_at: string | null;
  last_message_at: string;
  created_at: string;
};

type ChatSessionRow = Omit<
  ChatSession,
  "archived_at" | "last_message_at" | "created_at"
> & {
  archived_at: string | Date | null;
  last_message_at: string | Date;
  created_at: string | Date;
};

function iso(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toSession(row: ChatSessionRow): ChatSession {
  return {
    ...row,
    archived_at: row.archived_at === null ? null : iso(row.archived_at),
    last_message_at: iso(row.last_message_at),
    created_at: iso(row.created_at),
  };
}

function cleanTitle(title: string): string {
  return deriveTitle(title, TITLE_MAX * 2);
}

export async function createChatSession(input: {
  organizationId: string;
  createdBy: string | null;
  title: string;
}): Promise<ChatSession> {
  const id = createId("ses");
  await sql(
    `insert into chat_sessions (id, organization_id, created_by, title)
     values ($1, $2, $3, $4)`,
    [id, input.organizationId, input.createdBy, cleanTitle(input.title)],
  );
  return (await getChatSession(id))!;
}

export async function getChatSession(id: string): Promise<ChatSession | null> {
  const rows = await sql<ChatSessionRow>(
    `select * from chat_sessions where id = $1`,
    [id],
  );
  return rows[0] ? toSession(rows[0]) : null;
}

/** The viewer's own sessions plus shared ones, most recently active first. */
export async function listChatSessions(input: {
  organizationId: string;
  viewerSub: string;
  limit?: number;
  archived?: boolean;
}): Promise<ChatSession[]> {
  const rows = await sql<ChatSessionRow>(
    `select * from chat_sessions
     where organization_id = $1
       and (created_by = $2 or created_by is null)
       and (archived_at is not null) = $3
     order by last_message_at desc, created_at desc
     limit $4`,
    [
      input.organizationId,
      input.viewerSub,
      Boolean(input.archived),
      input.limit ?? 200,
    ],
  );
  return rows.map(toSession);
}

export async function renameChatSession(
  id: string,
  title: string,
): Promise<void> {
  const next = title.trim() ? cleanTitle(title) : UNTITLED_SESSION;
  await sql(`update chat_sessions set title = $2 where id = $1`, [id, next]);
}

export async function archiveChatSession(
  id: string,
  archived = true,
): Promise<void> {
  await sql(
    `update chat_sessions
     set archived_at = case when $2 then coalesce(archived_at, now()) else null end
     where id = $1`,
    [id, archived],
  );
}

export async function touchChatSession(id: string): Promise<void> {
  await sql(`update chat_sessions set last_message_at = now() where id = $1`, [
    id,
  ]);
}

export type SessionAccess =
  | { ok: true; session: ChatSession }
  | { ok: false; status: 403 | 404; error: string };

/**
 * The viewer must belong to the session's org, and the session must be theirs
 * or shared. Someone else's private session reads as missing (404), so ids
 * can't be probed; another org's session is forbidden (403).
 */
export async function assertSessionAccess(
  sessionId: string,
  viewerSub: string,
): Promise<SessionAccess> {
  const session = await getChatSession(sessionId);
  if (!session) return { ok: false, status: 404, error: "session not found" };
  if (!(await assertOrgAccess(session.organization_id, viewerSub))) {
    return { ok: false, status: 403, error: "forbidden" };
  }
  if (session.created_by !== null && session.created_by !== viewerSub) {
    return { ok: false, status: 404, error: "session not found" };
  }
  return { ok: true, session };
}
