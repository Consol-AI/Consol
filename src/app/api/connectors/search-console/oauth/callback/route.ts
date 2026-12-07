import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { publicRequestOrigin } from "@/lib/google-auth/http";
import { assertOrgAccess } from "@/lib/factory";
import { upsertOrganizationConnection } from "@/lib/integrations/connections";
import { parseOauthState } from "@/lib/integrations/oauth-state";
import {
  defaultSearchConsoleRedirectUri,
  exchangeSearchConsoleCode,
  fetchSearchConsoleUser,
  getSearchConsoleOAuthConfig,
  SEARCH_CONSOLE_PROVIDER,
  tokenExpiresAt,
} from "@/lib/integrations/search-console/oauth";

export async function GET(request: Request) {
  const origin = publicRequestOrigin(request);
  const url = new URL(request.url);
  const errorParam = url.searchParams.get("error");
  if (errorParam) {
    const desc =
      url.searchParams.get("error_description") || errorParam || "denied";
    return NextResponse.redirect(
      new URL(
        `/app/connectors/search-console?error=${encodeURIComponent(desc)}`,
        origin,
      ),
    );
  }

  try {
    const viewer = await requireViewer();
    const code = url.searchParams.get("code")?.trim() ?? "";
    const state = url.searchParams.get("state")?.trim() ?? "";
    if (!code || !state) {
      throw new Error("Missing OAuth code or state");
    }

    const payload = parseOauthState(state);
    if (payload.userSub !== viewer.sub) {
      throw new Error("OAuth state user mismatch");
    }
    if (!(await assertOrgAccess(payload.orgId, viewer.sub))) {
      throw new Error("Forbidden");
    }

    const { clientId, clientSecret } = getSearchConsoleOAuthConfig();
    const redirectUri = defaultSearchConsoleRedirectUri(origin);
    const token = await exchangeSearchConsoleCode({
      clientId,
      clientSecret,
      code,
      redirectUri,
    });
    const user = await fetchSearchConsoleUser(
      token.access_token,
      fetch,
      token.id_token,
    );

    await upsertOrganizationConnection({
      organizationId: payload.orgId,
      provider: SEARCH_CONSOLE_PROVIDER,
      accountId: user.sub,
      accountLogin: user.email,
      accountAvatarUrl: user.picture,
      scope: token.scope ?? "",
      accessToken: token.access_token,
      tokenType: token.token_type ?? "bearer",
      refreshToken: token.refresh_token,
      expiresAt: tokenExpiresAt(token.expires_in),
      createdBy: viewer.sub,
    });

    const returnTo = payload.returnTo?.startsWith("/app/")
      ? payload.returnTo
      : "/app/connectors/search-console";
    const dest = new URL(returnTo, origin);
    dest.searchParams.set("connected", "1");
    return NextResponse.redirect(dest);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "oauth_callback_failed";
    return NextResponse.redirect(
      new URL(
        `/app/connectors/search-console?error=${encodeURIComponent(message)}`,
        origin,
      ),
    );
  }
}
