import { createPublicKey, verify } from "node:crypto";

/**
 * Verify a Discord Interactions request (Ed25519 over timestamp + body).
 * https://discord.com/developers/docs/interactions/receiving-and-responding
 */
export function verifyDiscordRequest(input: {
  publicKeyHex: string;
  signatureHex: string;
  timestamp: string;
  rawBody: string;
}): boolean {
  const key = input.publicKeyHex.trim();
  const signature = input.signatureHex.trim();
  const timestamp = input.timestamp.trim();
  if (!key || !signature || !timestamp) return false;
  if (!/^[0-9a-fA-F]+$/.test(key) || key.length !== 64) return false;
  if (!/^[0-9a-fA-F]+$/.test(signature) || signature.length !== 128) return false;

  try {
    const publicKey = createPublicKey({
      key: Buffer.concat([
        // SPKI prefix for a raw 32-byte Ed25519 public key.
        Buffer.from("302a300506032b6570032100", "hex"),
        Buffer.from(key, "hex"),
      ]),
      format: "der",
      type: "spki",
    });
    return verify(
      null,
      Buffer.from(timestamp + input.rawBody),
      publicKey,
      Buffer.from(signature, "hex"),
    );
  } catch {
    return false;
  }
}
