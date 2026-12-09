/**
 * Discord bot settings from env. The bot stays off until the public key,
 * application id, and workspace actor are all set.
 */
export type DiscordBotConfig = {
  publicKey: string;
  applicationId: string;
  botToken: string | null;
  organizationId: string;
  actorSub: string;
  actorName: string;
  publicUrl: string | null;
};

/** String env bag — tests pass plain objects without Node's ProcessEnv. */
export type DiscordEnv = Record<string, string | undefined>;

export function readDiscordBotConfig(
  env: DiscordEnv = process.env,
): DiscordBotConfig | null {
  const publicKey = env.DISCORD_PUBLIC_KEY?.trim() ?? "";
  const applicationId = env.DISCORD_APPLICATION_ID?.trim() ?? "";
  const organizationId = env.CONSOL_DISCORD_ORG_ID?.trim() ?? "";
  const actorSub = env.CONSOL_DISCORD_ACTOR_SUB?.trim() ?? "";
  if (!publicKey || !applicationId || !organizationId || !actorSub) {
    return null;
  }
  return {
    publicKey,
    applicationId,
    botToken: env.DISCORD_BOT_TOKEN?.trim() || null,
    organizationId,
    actorSub,
    actorName: env.CONSOL_DISCORD_ACTOR_NAME?.trim() || "Discord",
    publicUrl: env.CONSOL_PUBLIC_URL?.trim()?.replace(/\/$/, "") || null,
  };
}

export function discordBotConfigured(env: DiscordEnv = process.env): boolean {
  return readDiscordBotConfig(env) !== null;
}
