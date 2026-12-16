import type { DiscordBotConfig } from "@/lib/discord/config";
import { editDeferredInteraction } from "@/lib/discord/follow-up";
import { runDiscordForgeTurn } from "@/lib/discord/forge-bridge";

/** Discord Interaction types we handle. */
export const INTERACTION_PING = 1;
export const INTERACTION_APPLICATION_COMMAND = 2;

export const RESPONSE_PONG = 1;
export const RESPONSE_DEFERRED_CHANNEL_MESSAGE = 5;

type DiscordUser = {
  id?: string;
  username?: string;
  global_name?: string | null;
};

type DiscordOption = {
  name?: string;
  type?: number;
  value?: string | number | boolean;
  options?: DiscordOption[];
};

export type DiscordInteraction = {
  type?: number;
  token?: string;
  guild_id?: string;
  channel_id?: string;
  member?: { user?: DiscordUser; nick?: string | null };
  user?: DiscordUser;
  data?: {
    name?: string;
    options?: DiscordOption[];
  };
};

function optionString(
  options: DiscordOption[] | undefined,
  name: string,
): string {
  const hit = options?.find((o) => o.name === name);
  return typeof hit?.value === "string" ? hit.value.trim() : "";
}

function discordUserLabel(interaction: DiscordInteraction): {
  id: string;
  label: string;
} {
  const user = interaction.member?.user ?? interaction.user;
  const id = user?.id?.trim() ?? "";
  const label =
    interaction.member?.nick?.trim() ||
    user?.global_name?.trim() ||
    user?.username?.trim() ||
    "Discord user";
  return { id, label };
}

export type InteractionHandleResult =
  | { kind: "json"; body: Record<string, unknown> }
  | { kind: "error"; status: number; body: Record<string, unknown> };

export type DiscordInteractionDeps = {
  /** Override how deferred Forge work is scheduled (tests pass a no-op). */
  schedule?: (work: () => Promise<void>) => void;
};

const defaultSchedule = (work: () => Promise<void>) => {
  void work();
};

/**
 * Handle a verified Discord interaction body. For `/consol`, returns a
 * deferred ack and kicks off Forge work in the background.
 */
export function handleDiscordInteraction(
  interaction: DiscordInteraction,
  config: DiscordBotConfig,
  deps: DiscordInteractionDeps = {},
): InteractionHandleResult {
  const schedule = deps.schedule ?? defaultSchedule;
  if (interaction.type === INTERACTION_PING) {
    return { kind: "json", body: { type: RESPONSE_PONG } };
  }

  if (interaction.type !== INTERACTION_APPLICATION_COMMAND) {
    return {
      kind: "json",
      body: {
        type: 4,
        data: { content: "Consol only handles slash commands right now." },
      },
    };
  }

  const command = interaction.data?.name?.trim().toLowerCase() ?? "";
  if (command !== "consol") {
    return {
      kind: "json",
      body: {
        type: 4,
        data: { content: `Unknown command \`${command}\`.` },
      },
    };
  }

  const sub = interaction.data?.options?.[0];
  const subName = sub?.name?.trim().toLowerCase() ?? "ask";
  const nested = sub?.options ?? interaction.data?.options;
  const message =
    optionString(nested, "message") ||
    optionString(interaction.data?.options, "message");
  const reset = subName === "reset" || subName === "new";

  if (!reset && !message) {
    return {
      kind: "json",
      body: {
        type: 4,
        data: {
          content:
            "Tell Consol what to do: `/consol ask message: …` or start fresh with `/consol reset`.",
        },
      },
    };
  }

  const { id: discordUserId, label } = discordUserLabel(interaction);
  if (!discordUserId || !interaction.token || !interaction.channel_id) {
    return {
      kind: "error",
      status: 400,
      body: { error: "malformed interaction" },
    };
  }

  const prompt = reset
    ? message || "Hello — starting a new Consol session from Discord."
    : message;

  schedule(async () => {
    try {
      const result = await runDiscordForgeTurn({
        config,
        message: prompt,
        guildId: interaction.guild_id ?? "",
        channelId: interaction.channel_id!,
        discordUserId,
        discordUserLabel: label,
        reset,
      });
      await editDeferredInteraction({
        applicationId: config.applicationId,
        interactionToken: interaction.token!,
        content: result.reply,
      });
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : "Something went wrong";
      console.error("[discord] forge turn failed:", error);
      await editDeferredInteraction({
        applicationId: config.applicationId,
        interactionToken: interaction.token!,
        content: `Consol couldn't finish that: ${detail}`,
      });
    }
  });

  return {
    kind: "json",
    body: { type: RESPONSE_DEFERRED_CHANNEL_MESSAGE },
  };
}
