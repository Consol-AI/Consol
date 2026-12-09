import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  discordBotConfigured,
  readDiscordBotConfig,
} from "@/lib/discord/config";

describe("readDiscordBotConfig", () => {
  it("returns null until required fields are set", () => {
    assert.equal(readDiscordBotConfig({}), null);
    assert.equal(
      readDiscordBotConfig({
        DISCORD_PUBLIC_KEY: "pk",
        DISCORD_APPLICATION_ID: "1",
      }),
      null,
    );
  });

  it("reads a complete config", () => {
    const config = readDiscordBotConfig({
      DISCORD_PUBLIC_KEY: "abc",
      DISCORD_APPLICATION_ID: "99",
      DISCORD_BOT_TOKEN: "tok",
      CONSOL_DISCORD_ORG_ID: "org_1",
      CONSOL_DISCORD_ACTOR_SUB: "google:1",
      CONSOL_DISCORD_ACTOR_NAME: "Bot",
      CONSOL_PUBLIC_URL: "https://consol.example.com/",
    });
    assert.deepEqual(config, {
      publicKey: "abc",
      applicationId: "99",
      botToken: "tok",
      organizationId: "org_1",
      actorSub: "google:1",
      actorName: "Bot",
      publicUrl: "https://consol.example.com",
    });
    assert.equal(
      discordBotConfigured({
        DISCORD_PUBLIC_KEY: "abc",
        DISCORD_APPLICATION_ID: "99",
        CONSOL_DISCORD_ORG_ID: "org_1",
        CONSOL_DISCORD_ACTOR_SUB: "google:1",
      }),
      true,
    );
  });
});
