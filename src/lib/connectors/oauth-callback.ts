/**
 * OAuth callback for every framework connector. Served at the shared
 * `/api/connectors/oauth/callback` (connector read from the signed state) and
 * at the old per-connector `/api/connectors/<key>/oauth/callback` URLs, so a
 * connect started before the switch still completes.
 *
 * Errors shown to the user are fixed codes — never provider text or token
 * material.
 */
import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import { isConnectorError } from "@/lib/connectors/errors";
import { completeOAuthConnect } from "@/lib/connectors/lifecycle";
import {
  connectorRedirectUri,
  exchangeConnectorCode,
  legacyConnectorRedirectUri,
  oauthClientFor,
  oauthSpec,
  revokeConnectorToken,
} from "@/lib/connectors/oauth";
import { getConnector } from "@/lib/connectors/registry";
import { checkGrantedScopes, normalizeAccessMode } from "@/lib/connectors/scopes";
import { assertOrgAccess } from "@/lib/factory";
import { publicRequestOrigin } from "@/lib/google-auth/http";
import { type OauthStatePayload, parseOauthState } from "@/lib/integrations/oauth-state";

export async function handleConnectorOAuthCallback(
  request: Request,
  /** Set by the old per-connector routes: the connector named in their URL. */
  input: { routeKey?: string } = {},
): Promise<NextResponse> {
  const origin = publicRequestOrigin(request);
  const url = new URL(request.url);
  const toCatalog = (error: string) =>
    NextResponse.redirect(new URL(`/app/connectors?error=${encodeURIComponent(error)}`, origin));

  const stateRaw = url.searchParams.get("state")?.trim() ?? "";
  let state: OauthStatePayload | null = null;
  if (stateRaw) {
    try {
      state = parseOauthState(stateRaw);
    } catch {
      state = null;
    }
  }

  // The shared route only knows the connector from a verified state.
  const key = input.routeKey ?? state?.provider ?? "";
  if (!key) return toCatalog("invalid_state");
  const adapter = getConnector(key);
  const auth = adapter ? oauthSpec(adapter) : null;
  if (!adapter || !auth) return toCatalog("unknown_connector");

  const back = (error: string) =>
    NextResponse.redirect(
      new URL(`/app/connectors/${encodeURIComponent(adapter.key)}?error=${encodeURIComponent(error)}`, origin),
    );

  if (url.searchParams.get("error")) return back("access_denied");

  try {
    const viewer = await requireViewer();
    const code = url.searchParams.get("code")?.trim() ?? "";
    if (!code || !stateRaw) return back("missing_code");
    if (!state) return back("state_mismatch");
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
      // Must equal the redirect_uri of the authorize request that led here.
      redirectUri: input.routeKey
        ? legacyConnectorRedirectUri(adapter.key, origin)
        : connectorRedirectUri(adapter.key, origin),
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
