import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { describe, it } from "node:test";
import { verifyDiscordRequest } from "@/lib/discord/verify";

function ed25519Pair() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" });
  // Last 32 bytes of SPKI are the raw public key.
  const publicKeyHex = Buffer.from(spki).subarray(-32).toString("hex");
  return { privateKey, publicKeyHex };
}

describe("verifyDiscordRequest", () => {
  it("accepts a valid Ed25519 signature over timestamp + body", () => {
    const { privateKey, publicKeyHex } = ed25519Pair();
    const timestamp = "1700000000";
    const rawBody = '{"type":1}';
    const signatureHex = sign(
      null,
      Buffer.from(timestamp + rawBody),
      privateKey,
    ).toString("hex");

    assert.equal(
      verifyDiscordRequest({
        publicKeyHex,
        signatureHex,
        timestamp,
        rawBody,
      }),
      true,
    );
  });

  it("rejects a tampered body", () => {
    const { privateKey, publicKeyHex } = ed25519Pair();
    const timestamp = "1700000000";
    const rawBody = '{"type":1}';
    const signatureHex = sign(
      null,
      Buffer.from(timestamp + rawBody),
      privateKey,
    ).toString("hex");

    assert.equal(
      verifyDiscordRequest({
        publicKeyHex,
        signatureHex,
        timestamp,
        rawBody: '{"type":2}',
      }),
      false,
    );
  });

  it("rejects malformed keys and signatures", () => {
    assert.equal(
      verifyDiscordRequest({
        publicKeyHex: "abc",
        signatureHex: "00".repeat(64),
        timestamp: "1",
        rawBody: "{}",
      }),
      false,
    );
    assert.equal(
      verifyDiscordRequest({
        publicKeyHex: "00".repeat(32),
        signatureHex: "zz",
        timestamp: "1",
        rawBody: "{}",
      }),
      false,
    );
  });
});
