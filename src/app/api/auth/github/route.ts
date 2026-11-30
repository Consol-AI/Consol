import { NextResponse, type NextRequest } from "next/server";
import { isSecureRequest, loginErrorRedirect } from "@/lib/google-auth/http";
import { sessionSecret } from "@/lib/google-auth/session";
import {
  buildGithubLoginAuthorizeUrl,
  createGithubTxn,
  getGithubLoginConfig,
  GITHUB_TXN_COOKIE,
  GITHUB_TXN_COOKIE_PATH,
  GITHUB_TXN_TTL_SECONDS,
  githubLoginConfigured,
  githubLoginRedirectUri,
  sealGithubTxn,
} from "@/lib/github-auth/oauth";

/** Starts "Continue with GitHub": sets the state/PKCE cookie and redirects to GitHub. */
export async function GET(request: NextRequest) {
  const returnTo = request.nextUrl.searchParams.get("returnTo");
  const secret = sessionSecret();
  if (!githubLoginConfigured() || !secret) {
    return loginErrorRedirect(request, "github_not_configured");
  }

  const config = getGithubLoginConfig();
  const txn = createGithubTxn(returnTo ?? "");
  const authorizeUrl = buildGithubLoginAuthorizeUrl({
    clientId: config.clientId,
    redirectUri: githubLoginRedirectUri(request.nextUrl.origin),
    txn,
  });

  const response = NextResponse.redirect(authorizeUrl, 302);
  response.cookies.set(GITHUB_TXN_COOKIE, await sealGithubTxn(txn, secret), {
    httpOnly: true,
    secure: isSecureRequest(request),
    sameSite: "lax",
    path: GITHUB_TXN_COOKIE_PATH,
    maxAge: GITHUB_TXN_TTL_SECONDS,
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
