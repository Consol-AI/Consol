import { NextResponse, type NextRequest } from "next/server";
import { isSecureRequest, loginErrorRedirect } from "@/lib/google-auth/http";
import {
  buildGoogleAuthorizeUrl,
  createGoogleTxn,
  getGoogleOAuthConfig,
  GOOGLE_TXN_COOKIE,
  GOOGLE_TXN_TTL_SECONDS,
  googleOAuthConfigured,
  googleRedirectUri,
  sealGoogleTxn,
} from "@/lib/google-auth/oidc";
import { sessionSecret } from "@/lib/google-auth/session";

/** Starts "Continue with Google": sets the state/nonce/PKCE cookie and redirects to Google. */
export async function GET(request: NextRequest) {
  const returnTo = request.nextUrl.searchParams.get("returnTo");
  const secret = sessionSecret();
  if (!googleOAuthConfigured() || !secret) {
    return loginErrorRedirect(request, "not_configured");
  }

  const config = getGoogleOAuthConfig();
  const txn = createGoogleTxn(returnTo ?? "");
  const authorizeUrl = buildGoogleAuthorizeUrl({
    clientId: config.clientId,
    redirectUri: googleRedirectUri(request.nextUrl.origin),
    txn,
    hostedDomain: config.allowedHostedDomain,
  });

  const response = NextResponse.redirect(authorizeUrl, 302);
  response.cookies.set(GOOGLE_TXN_COOKIE, await sealGoogleTxn(txn, secret), {
    httpOnly: true,
    secure: isSecureRequest(request),
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: GOOGLE_TXN_TTL_SECONDS,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
