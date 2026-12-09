import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DiscordBotConfig } from "@/lib/discord/config";
import {
  handleDiscordInteraction,
  RESPONSE_DEFERRED_CHANNEL_MESSAGE,
  RESPONSE_PONG,
} from "@/lib/discord/interactions";

const CONFIG: DiscordBotConfig = {
  publicKey: "00".repeat(32),
  applicationId: "app1",
  botToken: null,
  organizationId: "org1",
  actorSub: "user:1",
  actorName: "Discord",
  publicUrl: null,
};

describe("handleDiscordInteraction", () => {
  it("pongs Discord ping checks", () => {
    const result = handleDiscordInteraction({ type: 1 }, CONFIG);
    assert.deepEqual(result, { kind: "json", body: { type: RESPONSE_PONG } });
  });

  it("defers /consol ask without running forge inline", () => {
    let scheduled = 0;
    const result = handleDiscordInteraction(
      {
        type: 2,
        token: "tok",
        channel_id: "ch1",
        guild_id: "g1",
        member: { user: { id: "u1", username: "ada" } },
        data: {
          name: "consol",
          options: [
            {
              name: "ask",
              options: [{ name: "message", value: "what needs me?" }],
            },
          ],
        },
      },
      CONFIG,
      { schedule: () => {
        scheduled += 1;
      } },
    );
    assert.equal(scheduled, 1);
    assert.equal(result.kind, "json");
    if (result.kind === "json") {
      assert.deepEqual(result.body, { type: RESPONSE_DEFERRED_CHANNEL_MESSAGE });
    }
  });

  it("explains missing message on ask", () => {
    const result = handleDiscordInteraction(
      {
        type: 2,
        token: "tok",
        channel_id: "ch1",
        member: { user: { id: "u1", username: "ada" } },
        data: { name: "consol", options: [{ name: "ask", options: [] }] },
      },
      CONFIG,
    );
    assert.equal(result.kind, "json");
    if (result.kind === "json") {
      assert.equal(result.body.type, 4);
      assert.match(String((result.body.data as { content: string }).content), /Tell Consol/);
    }
  });
});
