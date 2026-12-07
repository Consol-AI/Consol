import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { isConnectorError } from "@/lib/connectors/errors";
import { completeOAuthConnect } from "@/lib/connectors/lifecycle";
import {
  connectorRedirectUri,
  exchangeConnectorCode,
  oauthClientFor,
  oauthSpec,
  revokeConnectorToken,
} from "@/lib/connectors/oauth";
import { getConnector } from "@/lib/connectors/registry";
import { checkGrantedScopes, normalizeAccessMode } from "@/lib/connectors/scopes";
import { assertOrgAccess } from "@/lib/factory";
import { publicRequestOrigin } from "@/lib/google-auth/http";
import { parseOauthState } from "@/lib/integrations/oauth-state";

/**
 * Generic OAuth callback: same URL shape as the dedicated routes
 * (/api/connectors/<key>/oauth/callback). Errors shown to the user are fixed
 * codes — never provider text or token material.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ key: string }> },
) {
  const origin = publicRequestOrigin(request);
  const { key } = await params;
  const back = (error: string) =>
    NextResponse.redirect(
      new URL(`/app/connectors/${encodeURIComponent(key)}?error=${encodeURIComponent(error)}`, origin),
    );

  const adapter = getConnector(key);
  const auth = adapter ? oauthSpec(adapter) : null;
  if (!adapter || !auth) {
    return NextResponse.redirect(new URL("/app/connectors?error=unknown_connector", origin));
  }

  const url = new URL(request.url);
  if (url.searchParams.get("error")) return back("access_denied");

  try {
    const viewer = await requireViewer();
    const code = url.searchParams.get("code")?.trim() ?? "";
    const stateRaw = url.searchParams.get("state")?.trim() ?? "";
    if (!code || !stateRaw) return back("missing_code");

    const state = parseOauthState(stateRaw);
    if (state.userSub !== viewer.sub) return back("state_mismatch");
    // State is bound to the connector it was issued for.
    if (state.provider !== adapter.key) return back("state_mismatch");
    if (!(await assertOrgAccess(state.orgId, viewer.sub))) return back("forbidden");

    const client = oauthClientFor(auth);
    if (!client) return back("oauth_not_configured");
    const mode = normalizeAccessMode(state.mode);

    const token = await exchangeConnectorCode({
      auth,
      client,
      code,
      redirectUri: connectorRedirectUri(adapter.key, origin),
    });

    const granted = checkGrantedScopes({ auth, mode, granted: token.scope });
    if (!granted.ok) {
      // Provider granted write access we didn't ask for: refuse to store it.
      await revokeConnectorToken({ auth, token: token.access_token });
      return back("unexpected_write_scopes");
    }

    const account = await auth.describeAccount({
      accessToken: token.access_token,
      token,
      fetch,
    });
    await completeOAuthConnect({
      adapter,
      organizationId: state.orgId,
      actorSub: viewer.sub,
      token,
      scope: granted.scope,
      account,
      accessMode: mode,
    });

    const dest = new URL(
      state.returnTo?.startsWith("/app/") ? state.returnTo : `/app/connectors/${adapter.key}`,
      origin,
    );
    dest.searchParams.set("connected", "1");
    if (granted.extra.length) dest.searchParams.set("warning", "extra_scopes_ignored");
    return NextResponse.redirect(dest);
  } catch (error) {
    return back(isConnectorError(error) ? error.code : "oauth_callback_failed");
  }
}
