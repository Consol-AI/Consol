import { NextResponse } from "next/server";
import { requireViewer } from "@/lib/auth";
import {
  buildConnectorAuthorizeUrl,
  connectorRedirectUri,
  oauthClientFor,
  oauthSpec,
} from "@/lib/connectors/oauth";
import { getConnector } from "@/lib/connectors/registry";
import { assertOrgAccess, ensureWorkspace } from "@/lib/factory";
import { publicRequestOrigin } from "@/lib/google-auth/http";
import { createOauthState } from "@/lib/integrations/oauth-state";

/**
 * Generic OAuth start for framework connectors. Static routes (e.g.
 * /api/connectors/github/oauth/start) take priority over this one.
 *
 * `?mode=readwrite` requests write scopes and requires `confirm=1`, set only
 * by the write-access confirmation screen.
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

  try {
    const viewer = await requireViewer();
    const client = oauthClientFor(auth);
    if (!client) return back("oauth_not_configured");

    const org = await ensureWorkspace(viewer);
    const url = new URL(request.url);
    const orgId = url.searchParams.get("org")?.trim() || org.id;
    if (!(await assertOrgAccess(orgId, viewer.sub))) return back("forbidden");

    const mode = url.searchParams.get("mode") === "readwrite" ? "readwrite" : "read";
    if (mode === "readwrite" && url.searchParams.get("confirm") !== "1") {
      return back("write_not_confirmed");
    }

    const returnTo = url.searchParams.get("returnTo")?.trim();
    const state = createOauthState({
      orgId,
      userSub: viewer.sub,
      provider: adapter.key,
      mode,
      returnTo: returnTo?.startsWith("/app/") ? returnTo : `/app/connectors/${adapter.key}`,
    });
    return NextResponse.redirect(
      buildConnectorAuthorizeUrl({
        auth,
        clientId: client.clientId,
        redirectUri: connectorRedirectUri(adapter.key, origin),
        state,
        mode,
      }),
    );
  } catch {
    return back("oauth_start_failed");
  }
}
