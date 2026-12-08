import { handleConnectorOAuthCallback } from "@/lib/connectors/oauth-callback";

/**
 * Shared OAuth callback for every framework connector: register this one URL
 * per environment at each provider. The connector comes from the signed state.
 */
export function GET(request: Request) {
  return handleConnectorOAuthCallback(request);
}
