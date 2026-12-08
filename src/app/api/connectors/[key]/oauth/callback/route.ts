import { handleConnectorOAuthCallback } from "@/lib/connectors/oauth-callback";

/**
 * Old per-connector callback URL (/api/connectors/<key>/oauth/callback).
 * New connects use the shared /api/connectors/oauth/callback; this stays so
 * a connect started at the old URL (or pinned there with
 * `<KEY>_OAUTH_REDIRECT_URI`) still completes.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const { key } = await params;
  return handleConnectorOAuthCallback(request, { routeKey: key });
}
