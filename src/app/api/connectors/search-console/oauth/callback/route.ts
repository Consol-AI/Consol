// Delete this folder once nothing uses the old Search Console callback URL:
// new connects go to the shared /api/connectors/oauth/callback. Until then
// this static segment shadows the generic [key] route, so it uses the same
// handler.
import { handleConnectorOAuthCallback } from "@/lib/connectors/oauth-callback";

export function GET(request: Request) {
  return handleConnectorOAuthCallback(request, { routeKey: "search-console" });
}
