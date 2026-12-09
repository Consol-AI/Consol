#!/usr/bin/env node
/**
 * Register Consol slash commands with Discord and print an invite URL.
 *
 * Requires DISCORD_BOT_TOKEN + DISCORD_APPLICATION_ID in the environment.
 * Optional: DISCORD_GUILD_ID to register guild-scoped commands (instant).
 */
const token = process.env.DISCORD_BOT_TOKEN?.trim();
const appId = process.env.DISCORD_APPLICATION_ID?.trim();
const guildId = process.env.DISCORD_GUILD_ID?.trim();

if (!token || !appId) {
  console.error(
    "Set DISCORD_BOT_TOKEN and DISCORD_APPLICATION_ID before running discord:register.",
  );
  process.exit(1);
}

const commands = [
  {
    name: "consol",
    description: "Talk to Consol Forge from Discord",
    options: [
      {
        type: 1,
        name: "ask",
        description: "Send a message to Forge",
        options: [
          {
            type: 3,
            name: "message",
            description: "What you want Consol to do or answer",
            required: true,
          },
        ],
      },
      {
        type: 1,
        name: "reset",
        description: "Start a new Forge session for this channel",
        options: [
          {
            type: 3,
            name: "message",
            description: "Optional first message after reset",
            required: false,
          },
        ],
      },
    ],
  },
];

const url = guildId
  ? `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`
  : `https://discord.com/api/v10/applications/${appId}/commands`;

const res = await fetch(url, {
  method: "PUT",
  headers: {
    authorization: `Bot ${token}`,
    "content-type": "application/json",
  },
  body: JSON.stringify(commands),
});

if (!res.ok) {
  console.error("Failed to register commands:", res.status, await res.text());
  process.exit(1);
}

const registered = await res.json();
console.log(
  `Registered ${Array.isArray(registered) ? registered.length : 1} command(s)${
    guildId ? ` on guild ${guildId}` : " globally (may take up to an hour)"
  }.`,
);

const invite = `https://discord.com/oauth2/authorize?client_id=${appId}&scope=bot%20applications.commands&permissions=2048`;
console.log("Invite the bot:\n", invite);
