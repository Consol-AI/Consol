import { readDiscordBotConfig } from "@/lib/discord/config";
import { handleDiscordInteraction } from "@/lib/discord/interactions";
import { verifyDiscordRequest } from "@/lib/discord/verify";

export const runtime = "nodejs";

/**
 * Discord Interactions endpoint.
 *
 * Set this URL in the Discord Developer Portal → General Information →
 * Interactions Endpoint URL:
 *   https://<your-host>/api/discord/interactions
 *
 * Auth is Ed25519 signature verification (not a Consol login session).
 */
export async function POST(request: Request) {
  const config = readDiscordBotConfig();
  if (!config) {
    return Response.json(
      { error: "discord bot is not configured" },
      { status: 503 },
    );
  }

  const signature = request.headers.get("x-signature-ed25519") ?? "";
  const timestamp = request.headers.get("x-signature-timestamp") ?? "";
  const rawBody = await request.text();

  if (
    !verifyDiscordRequest({
      publicKeyHex: config.publicKey,
      signatureHex: signature,
      timestamp,
      rawBody,
    })
  ) {
    return Response.json({ error: "invalid signature" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "invalid json" }, { status: 400 });
  }

  const result = handleDiscordInteraction(
    body as Parameters<typeof handleDiscordInteraction>[0],
    config,
  );
  if (result.kind === "error") {
    return Response.json(result.body, { status: result.status });
  }
  return Response.json(result.body);
}
