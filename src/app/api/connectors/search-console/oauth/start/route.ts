import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { publicRequestOrigin } from "@/lib/google-auth/http";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { createOauthState } from "@/lib/integrations/oauth-state";
import {
  buildSearchConsoleAuthorizeUrl,
  defaultSearchConsoleRedirectUri,
  getSearchConsoleOAuthConfig,
  searchConsoleOAuthConfigured,
} from "@/lib/integrations/search-console/oauth";

export async function GET(request: Request) {
  const origin = publicRequestOrigin(request);
  try {
    const viewer = await requireViewer();
    if (!searchConsoleOAuthConfigured()) {
      return NextResponse.redirect(
        new URL(
          "/app/connectors/search-console?error=oauth_not_configured",
          origin,
        ),
      );
    }

    const org = await ensureWorkspace(viewer);
    const url = new URL(request.url);
    const orgId = url.searchParams.get("org")?.trim() || org.id;
    if (!(await assertOrgAccess(orgId, viewer.sub))) {
      return NextResponse.redirect(
        new URL("/app/connectors/search-console?error=forbidden", origin),
      );
    }

    const returnTo =
      url.searchParams.get("returnTo")?.trim() ||
      "/app/connectors/search-console";
    const { clientId } = getSearchConsoleOAuthConfig();
    const redirectUri = defaultSearchConsoleRedirectUri(origin);
    const state = createOauthState({
      orgId,
      userSub: viewer.sub,
      returnTo,
    });

    const authorizeUrl = buildSearchConsoleAuthorizeUrl({
      clientId,
      redirectUri,
      state,
    });
    return NextResponse.redirect(authorizeUrl);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "oauth_start_failed";
    return NextResponse.redirect(
      new URL(
        `/app/connectors/search-console?error=${encodeURIComponent(message)}`,
        origin,
      ),
    );
  }
}
