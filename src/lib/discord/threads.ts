import { createId } from "@/lib/id";
import { sql } from "@/lib/db";
import {
  createChatSession,
  getChatSession,
} from "@/lib/sessions";

export type DiscordThreadKey = {
  organizationId: string;
  guildId: string;
  channelId: string;
  discordUserId: string;
};

/** Resolve or create the Forge session for a Discord user in a channel. */
export async function resolveDiscordSession(
  key: DiscordThreadKey,
  actorSub: string,
  opts?: { reset?: boolean },
): Promise<string> {
  if (!opts?.reset) {
    const existing = await sql<{ session_id: string }>(
      `select session_id from discord_thread_sessions
       where organization_id = $1
         and guild_id = $2
         and channel_id = $3
         and discord_user_id = $4
       limit 1`,
      [key.organizationId, key.guildId, key.channelId, key.discordUserId],
    );
    if (existing[0]) {
      const session = await getChatSession(existing[0].session_id);
      if (session && !session.archived_at) return session.id;
    }
  }

  const session = await createChatSession({
    organizationId: key.organizationId,
    createdBy: actorSub,
    title: "Discord",
  });

  await sql(
    `insert into discord_thread_sessions
       (id, organization_id, guild_id, channel_id, discord_user_id, session_id)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (organization_id, guild_id, channel_id, discord_user_id)
     do update set session_id = excluded.session_id, updated_at = now()`,
    [
      createId("dds"),
      key.organizationId,
      key.guildId,
      key.channelId,
      key.discordUserId,
      session.id,
    ],
  );

  return session.id;
}
